#!/usr/bin/env node
// Fails (exit 1) when pooled recall across the scored runs in a folder is below the threshold.
//   node scripts/bug-hunt-gate.js --dir bug-hunt-runs/nightly --min-recall 0.4
//   node scripts/bug-hunt-gate.js --dir bug-hunt-runs/full --min-recall 0.4 --verified   (only reproduced finds count)
const fs = require('fs');
const { scoredRunsIn, checkGate } = require('../lib/bug-hunt/gate');

const argv = process.argv.slice(2);
const opt = (name, d) => (argv.includes(`--${name}`) ? argv[argv.indexOf(`--${name}`) + 1] : d);
const dir = opt('dir', 'bug-hunt-runs');
const min = Number(opt('min-recall', process.env.BUG_HUNT_MIN_RECALL ?? 0.4));

const result = checkGate(scoredRunsIn(dir), min, { verified: argv.includes('--verified') });
const line = `Bug Hunt recall gate: ${result.pass ? 'PASS' : 'FAIL'}. ${result.reason}. ${result.runs} run(s), $${result.costUsd.toFixed(4)}.`;
console.log(line);
if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${line}\n`);
process.exit(result.pass ? 0 : 1);
