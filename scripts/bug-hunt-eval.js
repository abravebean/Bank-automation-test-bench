#!/usr/bin/env node
// Bug Hunt eval: run one configuration N times, score each run, report mean ± spread.
//
//   node scripts/bug-hunt-eval.js --agent functional --model scripted --runs 5
//   node scripts/bug-hunt-eval.js --agent functional --model baseline-playwright --runs 1
//   node scripts/bug-hunt-eval.js --agent redteam --model haiku --runs 5 --chat-model haiku
//
// Options: --bugs all|F01,F05,...  --max-steps 40  --max-usd 0.50  --out bug-hunt-runs
//          --verify  replay every true positive in a fresh browser, bug on vs off (lib/bug-hunt/replay.js)
// With DATABASE_URL set, every run is also stored in PostgreSQL (table bug_hunt_runs).
require('dotenv').config();
const fs = require('fs');
const path = require('path');
const { runEval } = require('../lib/bug-hunt/eval');

function args(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i++) {
    if (argv[i].startsWith('--')) out[argv[i].slice(2)] = argv[i + 1] === undefined || argv[i + 1].startsWith('--') ? true : argv[++i];
  }
  return out;
}

async function main() {
  const a = args(process.argv.slice(2));
  const result = await runEval({
    agent: a.agent ?? 'functional',
    model: a.model ?? 'scripted',
    runs: Number(a.runs ?? 5),
    bugProfile: a.bugs ?? 'all',
    chatModel: a['chat-model'] ?? 'mock',
    maxSteps: Number(a['max-steps'] ?? 40),
    maxUsd: Number(a['max-usd'] ?? 0.5),
    outRoot: a.out ?? 'bug-hunt-runs',
    verify: Boolean(a.verify),
    log: (line) => console.log(line),
  });
  console.log(`\n${fs.readFileSync(path.join(result.dir, 'summary.md'), 'utf8')}`);
  console.log(`Saved to ${path.relative(process.cwd(), result.dir)}`);
}

main().catch((err) => {
  console.error(err.stack || err.message);
  process.exit(1);
});
