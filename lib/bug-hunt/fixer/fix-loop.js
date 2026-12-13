// Find -> fix -> verify. Takes a scored hunter run (scored.json from the eval harness), hands
// each true-positive report to a fixer, and verifies every proposed fix (verify-fix.js).
// Reports a funnel: how many reports got a fix, a real regression test, a fix that removes
// the bug, and a fix that breaks nothing else.
const fs = require('fs');
const path = require('path');
const { verifyFix, STAGES } = require('./verify-fix');
const { round } = require('../stats');

/**
 * @param {object} o
 * @param {object} o.record   a scored run: { agent, findings, scores: { matches } }
 * @param {object} o.fixer    from fixers.js
 * @param {number} [o.maxUsd=0.5]  stop asking the fixer once spend reaches this
 */
async function runFixLoop({ record, fixer, maxUsd = 0.5, outDir, log = () => {} }) {
  const kind = record.agent ?? record.kind;
  const results = [];
  let costUsd = 0;
  for (const m of record.scores.matches) {
    const finding = record.findings.find((f) => f.id === m.finding);
    if (costUsd >= maxUsd) {
      results.push({ bug: m.bug, finding: m.finding, summary: finding.summary, skipped: 'budget' });
      continue;
    }
    log(`fix ${m.bug} (${m.finding}: ${finding.summary})`);
    let proposal;
    try {
      proposal = await fixer.propose({ kind, finding, bugId: m.bug });
    } catch (err) {
      proposal = { ok: false, reason: `fixer error: ${String(err.message).split('\n')[0]}`, costUsd: 0 };
    }
    costUsd += proposal.costUsd ?? 0;
    const v = await verifyFix({ kind, bugId: m.bug, proposal, log });
    log(`  -> ${v.passed ? 'VERIFIED' : `failed at ${v.stage}: ${v.detail}`}`);
    results.push({ bug: m.bug, finding: m.finding, summary: finding.summary, explanation: proposal.explanation ?? null, regressionTest: proposal.regression_test ?? null, costUsd: proposal.costUsd ?? 0, ...v });
  }
  const attempted = results.filter((r) => !r.skipped);
  const funnel = Object.fromEntries(STAGES.map((s) => [s, attempted.filter((r) => r.stages[s] === true).length]));
  const out = { fixer: fixer.name, kind, reports: results.length, attempted: attempted.length, verified: attempted.filter((r) => r.passed).length, funnel, costUsd: round(costUsd, 6), results };
  if (outDir) {
    fs.mkdirSync(outDir, { recursive: true });
    fs.writeFileSync(path.join(outDir, 'fixloop.json'), JSON.stringify(out, null, 2));
    fs.writeFileSync(path.join(outDir, 'fixloop.md'), fixLoopMarkdown(out));
  }
  return out;
}

const LABELS = {
  proposed: 'Fix and regression test proposed',
  guarded: 'Only allowed files changed',
  applies: 'Patch applies',
  failToPass: 'Regression test fails before, passes after',
  bugGone: 'Hidden oracle: bug gone',
  noCollateral: 'Every other seeded bug untouched',
  passToPass: "Bank's unit suites still pass",
};

function fixLoopMarkdown(out) {
  return [
    `# Bug Hunt fix loop: ${out.fixer} fixer, ${out.kind} reports`,
    '',
    out.fixer === 'scripted' ? '**The fixer is the scripted stand-in (hand-written fixes looked up by bug id), not an AI model.** This run proves the verification pipeline, not fixing skill.\n' : '',
    `${out.reports} true-positive report(s), ${out.attempted} attempted, **${out.verified} verified end to end**. Fixer spend $${out.costUsd}.`,
    '',
    '| Stage | Reports that passed |',
    '|---|---|',
    ...STAGES.map((s) => `| ${LABELS[s]} | ${out.funnel[s]} / ${out.attempted} |`),
    '',
    '| Bug | Report | Result |',
    '|---|---|---|',
    ...out.results.map((r) => `| ${r.bug} | ${r.summary.replace(/\|/g, '/')} | ${r.skipped ? `skipped (${r.skipped})` : r.passed ? 'verified' : `failed at ${r.stage}: ${String(r.detail).replace(/\|/g, '/').slice(0, 160)}`} |`),
    '',
  ].join('\n');
}

module.exports = { runFixLoop, fixLoopMarkdown };
