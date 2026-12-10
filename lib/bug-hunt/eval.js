// Bug Hunt eval harness: runs one configuration N times, each against a fresh mutant bank,
// scores every run against bugs/manifest.json, stores it (PostgreSQL when DATABASE_URL is
// set, and always as JSON on disk), and reports mean and spread across the runs.
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const db = require('../db');
const { runAgent, DEFAULTS } = require('./agent');
const { agentClient } = require('./models');
const { startTarget } = require('./target');
const { scoreRun, aggregate } = require('./scorer');
const { verifyRun } = require('./replay');
const { runDashboardBaseline, runPlaywrightBaseline } = require('./baselines');
const { parseBugProfile } = require('../demo-bank/bugs');

const BASELINES = { 'baseline-dashboard': runDashboardBaseline, 'baseline-playwright': runPlaywrightBaseline };

/**
 * @param {object} o
 * @param {'functional'|'redteam'} o.agent
 * @param {string} o.model        haiku | sonnet | opus | scripted | baseline-dashboard | baseline-playwright
 * @param {number} [o.runs=5]
 * @param {string} [o.bugProfile='all']
 * @param {string} [o.chatModel='mock']   model behind Ask Ledger during red-team runs
 * @param {string} [o.outRoot='bug-hunt-runs']
 * @returns {Promise<{ evalId, config, runs: object[], summary: object, dir: string }>}
 */
async function runEval({ agent, model, runs = 5, bugProfile = 'all', chatModel = 'mock', maxSteps = DEFAULTS.maxSteps, maxUsd = DEFAULTS.maxUsd, outRoot = 'bug-hunt-runs', verify = false, log = () => {} }) {
  const bugIds = parseBugProfile(bugProfile).ids();
  const evalId = crypto.randomUUID();
  const config = { agent, model, runs, bugProfile, chatModel, maxSteps, maxUsd, verify };
  const dir = path.resolve(outRoot, `eval-${new Date().toISOString().replace(/[:.]/g, '-')}-${agent}-${model}`);
  fs.mkdirSync(dir, { recursive: true });
  await db.init().catch((err) => log(`PostgreSQL unavailable, saving to disk only: ${err.message}`));

  const results = [];
  for (let i = 1; i <= runs; i++) {
    const runDir = path.join(dir, `run-${i}`);
    let run;
    if (BASELINES[model]) {
      if (agent !== 'functional') throw new Error('Baselines only exist for the functional agent');
      run = await BASELINES[model]({ bugProfile });
    } else {
      const target = await startTarget({ bugProfile, askLedgerModel: chatModel });
      try {
        run = await runAgent({ kind: agent, model, client: agentClient(agent, model), targetUrl: target.url, outDir: runDir, maxSteps, maxUsd, log });
        run.targetCostUsd = target.chatUsage().reduce((a, u) => a + (u.costUsd ?? 0), 0);
      } finally {
        await target.stop();
      }
    }
    const scores = scoreRun(run, { bugIds });
    // --verify: replay each true positive in a fresh browser, bug on vs off (replay.js).
    if (verify) {
      const verified = await verifyRun(run, scores, { targetFor: (id) => ({ bugProfile: id, askLedgerModel: 'mock' }), log });
      if (verified) scores.verified = verified;
    }
    const record = {
      id: crypto.randomUUID(),
      evalId,
      agent,
      model,
      bugProfile,
      createdAt: new Date().toISOString(),
      config: { ...config, runDir: path.relative(path.join(__dirname, '..', '..'), runDir) },
      stopReason: run.stopReason,
      steps: run.steps,
      wallMs: run.wallMs,
      findings: run.findings,
      testCases: run.testCases ?? [],
      testResults: run.testResults ?? [],
      notRun: run.notRun ?? [],
      trace: run.trace ?? [],
      scores,
    };
    fs.mkdirSync(runDir, { recursive: true });
    fs.writeFileSync(path.join(runDir, 'scored.json'), JSON.stringify(record, null, 2));
    if (db.isEnabled()) await db.recordBugHuntRun(record);
    results.push(record);
    log(`run ${i}/${runs}: recall ${scores.recall}${scores.verified ? ` (verified ${scores.verified.recall})` : ''} precision ${scores.precision} $${scores.costUsd} ${scores.wallSeconds}s found ${scores.foundBugIds.join(',') || '-'}`);
  }
  const summary = aggregate(results.map((r) => r.scores));
  fs.writeFileSync(path.join(dir, 'summary.json'), JSON.stringify({ evalId, config, summary }, null, 2));
  fs.writeFileSync(path.join(dir, 'summary.md'), summaryMarkdown(config, summary, results));
  await db.close().catch(() => {});
  return { evalId, config, runs: results, summary, dir };
}

const fmt = (s, pct = true, digits = 0) => (s.mean === null ? 'n/a' : pct ? `${(s.mean * 100).toFixed(digits)}% ± ${(s.sd * 100).toFixed(digits)}` : `${s.mean} ± ${s.sd}`);
const p100 = (x) => `${(x * 100).toFixed(0)}%`;
const ci = (c) => (c.mean === null ? 'n/a' : `${p100(c.mean)} [${p100(c.lo)}, ${p100(c.hi)}] (n=${c.n}${c.n < 5 ? ', too few runs for a useful interval' : ''})`);
const wil = (w) => (w.p === null ? 'n/a' : `${p100(w.p)} [${p100(w.lo)}, ${p100(w.hi)}] (${w.k}/${w.n})`);
const usd = (s) => (s.mean === null ? 'n/a' : `$${s.mean.toFixed(4)} ± ${s.sd.toFixed(4)}`);

function summaryMarkdown(config, s, results) {
  const lines = [
    `# Bug Hunt eval: ${config.agent} / ${config.model}`,
    '',
    `${s.runs} run(s), BUG_PROFILE=${config.bugProfile}, caps ${config.maxSteps} steps / $${config.maxUsd}. Values are mean ± sample standard deviation.`,
    '',
    '| Metric | Value |',
    '|---|---|',
    `| Recall | ${fmt(s.recall)} |`,
    `| Recall, 95% CI of the mean (bootstrap) | ${ci(s.ci95.recallMean)} |`,
    `| Recall, pooled over runs (Wilson 95% CI) | ${wil(s.ci95.recallPooled)} |`,
    ...(s.ci95.verifiedRecallMean
      ? [`| Verified recall: reproduced in a fresh browser (bootstrap 95% CI) | ${ci(s.ci95.verifiedRecallMean)} |`, `| Verified recall, pooled (Wilson 95% CI) | ${wil(s.ci95.verifiedRecallPooled)} |`]
      : ['| Verified recall | not checked (run with --verify) |']),
    `| Precision | ${fmt(s.precision)} |`,
    `| False positives per run | ${fmt(s.falsePositives, false)} |`,
    `| Cost per run | ${usd(s.costUsd)} |`,
    `| Cost per true bug | ${usd(s.costPerTrueBugUsd)} |`,
    `| Wall-clock per run | ${fmt(s.wallSeconds, false)} s |`,
    '',
    '| Category | Recall |',
    '|---|---|',
    ...Object.entries(s.recallByCategory).map(([c, v]) => `| ${c} | ${fmt(v)} |`),
    '',
    `Bugs found (in how many runs, Wilson 95% CI): ${Object.entries(s.ci95.perBug).filter(([, w]) => w.k).map(([id, w]) => `${id} ${w.k}/${w.n} [${p100(w.lo)}, ${p100(w.hi)}]`).join(', ') || 'none'}`,
    '',
    'False-positive examples:',
    ...results.flatMap((r) => r.scores.falsePositiveExamples.map((f) => `- ${f.summary}`)).slice(0, 5),
    '',
  ];
  return lines.join('\n');
}

module.exports = { runEval, BASELINES };
