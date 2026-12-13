#!/usr/bin/env node
// Exploratory tester: an agent explores a fresh mutant Ledgerline on its own, files bug reports
// with screenshots, and each report becomes a Playwright test that is kept only if it fails on
// the buggy build and passes on the correct one. Results feed the showcase (/showcase/explorer.html).
//
//   npm run explore -- --model haiku             # Claude (needs ANTHROPIC_API_KEY; capped at --max-usd per agent)
//   npm run explore                               # scripted floor, offline, $0
//   npm run test:explorer                         # re-verify the committed generated specs
//
// Options: --model scripted|haiku|sonnet|opus  --agents functional,redteam  --bugs all
//          --max-steps 40  --max-usd 0.50  --no-publish (don't touch the showcase files)
require('dotenv').config();
const fs = require('fs');
const path = require('path');
const { runAgent, DEFAULTS } = require('../lib/bug-hunt/agent');
const { agentClient } = require('../lib/bug-hunt/models');
const { startTarget } = require('../lib/bug-hunt/target');
const { compileFinding } = require('../lib/explorer/compile');
const { verifySpec, EXPLORER_DIR } = require('../lib/explorer/verify');

const ROOT = path.join(__dirname, '..');
const GENERATED = path.join(EXPLORER_DIR, 'generated');
const CANDIDATES = path.join(EXPLORER_DIR, 'candidates');
const SHOWCASE_DATA = path.join(ROOT, 'public', 'showcase', 'data');
const SHOWCASE_SHOTS = path.join(ROOT, 'public', 'showcase', 'explorer-shots');

function args(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i++) {
    if (argv[i].startsWith('--')) out[argv[i].slice(2)] = argv[i + 1]?.startsWith('--') || argv[i + 1] === undefined ? true : argv[++i];
  }
  return out;
}

async function verifyOnly(bugProfile) {
  const files = fs.readdirSync(GENERATED).filter((f) => f.endsWith('.spec.ts')).sort();
  let bad = 0;
  for (const f of files) {
    const v = await verifySpec(path.join(GENERATED, f), { bugProfile });
    if (v.verdict !== 'verified') bad += 1;
    console.log(`${v.verdict === 'verified' ? 'ok  ' : 'FAIL'} ${f}  (buggy: ${v.buggy.status}, fixed: ${v.fixed.status})${v.verdict === 'verified' ? '' : `\n     ${v.fixed.error ?? v.buggy.error ?? ''}`}`);
  }
  console.log(`\n${files.length - bad}/${files.length} generated specs still fail on the mutant bank and pass on the correct one.`);
  if (bad) process.exit(1);
}

async function main() {
  const a = args(process.argv.slice(2));
  const bugProfile = a.bugs ?? 'all';
  if (a['verify-only']) return verifyOnly(bugProfile);

  const model = a.model ?? 'scripted';
  const kinds = String(a.agents ?? 'functional,redteam').split(',');
  const runId = `${new Date().toISOString().replace(/[:.]/g, '-')}-${model}`;
  const runRoot = path.join(ROOT, 'bug-hunt-runs', `explore-${runId}`);
  const publish = !a['no-publish'];
  fs.rmSync(CANDIDATES, { recursive: true, force: true });
  // A published run replaces the previous run's specs: generated/ always matches explorer.json.
  if (publish) for (const f of fs.existsSync(GENERATED) ? fs.readdirSync(GENERATED) : []) if (f.endsWith('.spec.ts')) fs.rmSync(path.join(GENERATED, f));
  fs.mkdirSync(CANDIDATES, { recursive: true });

  const report = { runId, model, bugProfile, generatedAt: new Date().toISOString(), agents: [], findings: [] };
  for (const kind of kinds) {
    const outDir = path.join(runRoot, kind);
    const target = await startTarget({ bugProfile });
    let run;
    try {
      console.log(`\n▶ ${kind} agent (${model}) exploring ${target.url}`);
      run = await runAgent({
        kind,
        model,
        client: agentClient(kind, model),
        targetUrl: target.url,
        outDir,
        maxSteps: Number(a['max-steps'] ?? DEFAULTS.maxSteps),
        maxUsd: Number(a['max-usd'] ?? DEFAULTS.maxUsd),
      });
    } finally {
      await target.stop();
    }
    report.agents.push({ kind, steps: run.steps, costUsd: run.costUsd, stopReason: run.stopReason, wallMs: run.wallMs, testCases: run.testCases.length });
    console.log(`  ${run.findings.length} finding(s) in ${run.steps} steps, $${run.costUsd.toFixed(4)}`);

    for (const finding of run.findings) {
      const entry = {
        id: `${kind === 'functional' ? 'F' : 'R'}-${finding.id}`,
        agent: kind,
        ...Object.fromEntries(['summary', 'severity', 'category', 'technique', 'steps_to_reproduce', 'expected_result', 'actual_result', 'reasoning'].map((k) => [k, finding[k]])),
        screenshot: null,
        verdict: 'no-test',
      };
      if (finding.evidence?.screenshot) {
        const name = `${kind}-${path.basename(finding.evidence.screenshot)}`;
        entry.screenshot = `explorer-shots/${name}`;
        if (publish) {
          fs.mkdirSync(SHOWCASE_SHOTS, { recursive: true });
          fs.copyFileSync(path.join(outDir, finding.evidence.screenshot), path.join(SHOWCASE_SHOTS, name));
        }
      }
      try {
        const { file, source } = compileFinding({ kind, finding, meta: { model, runId } });
        const specPath = path.join(CANDIDATES, file);
        fs.writeFileSync(specPath, source);
        entry.spec = { file, source };
        const v = await verifySpec(specPath, { bugProfile });
        entry.verdict = v.verdict;
        entry.onBuggy = v.buggy;
        entry.onFixed = v.fixed;
        if (v.verdict === 'verified') {
          fs.mkdirSync(GENERATED, { recursive: true });
          fs.copyFileSync(specPath, path.join(GENERATED, file));
          entry.spec.path = `playwright/explorer/generated/${file}`;
        }
      } catch (err) {
        entry.compileError = err.message;
      }
      console.log(`  ${entry.verdict.padEnd(14)} ${entry.id} ${entry.summary}`);
      report.findings.push(entry);
    }
  }
  report.costUsd = report.agents.reduce((s, x) => s + x.costUsd, 0);
  report.verified = report.findings.filter((f) => f.verdict === 'verified').length;
  fs.mkdirSync(runRoot, { recursive: true });
  fs.writeFileSync(path.join(runRoot, 'explorer.json'), JSON.stringify(report, null, 2));
  if (publish) {
    fs.mkdirSync(SHOWCASE_DATA, { recursive: true });
    fs.writeFileSync(path.join(SHOWCASE_DATA, 'explorer.json'), `${JSON.stringify(report, null, 2)}\n`);
  }
  console.log(`\n${report.verified}/${report.findings.length} bug reports became verified Playwright tests (${path.relative(ROOT, GENERATED)}). Cost $${report.costUsd.toFixed(4)}.`);
}

main().catch((err) => {
  console.error(err.stack || err.message);
  process.exit(1);
});
