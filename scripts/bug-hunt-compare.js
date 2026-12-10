#!/usr/bin/env node
// Is config A really better than config B? Compares two eval folders (bug-hunt-eval.js output)
// bug by bug: per-bug detection rate, a paired bootstrap 95% interval for the mean
// difference, and an exact sign test over the bugs where they differ.
//
//   node scripts/bug-hunt-compare.js --a bug-hunt-runs/eval-...-haiku --b bug-hunt-runs/eval-...-sonnet
const fs = require('fs');
const path = require('path');
const { pairedComparison } = require('../lib/bug-hunt/stats');

function args(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i++) if (argv[i].startsWith('--')) out[argv[i].slice(2)] = argv[++i];
  return out;
}

/** bug id -> share of runs that found it, over every bug in scope. */
function detectionRates(dir) {
  const { config, summary } = JSON.parse(fs.readFileSync(path.join(dir, 'summary.json'), 'utf8'));
  const ids = Object.keys(summary.ci95?.perBug ?? summary.timesFound);
  return { label: `${config.agent}/${config.model}`, runs: summary.runs, rates: Object.fromEntries(ids.map((id) => [id, (summary.timesFound[id] ?? 0) / summary.runs])) };
}

const a = args(process.argv.slice(2));
if (!a.a || !a.b) {
  console.error('Usage: --a <eval dir> --b <eval dir>');
  process.exit(1);
}
const A = detectionRates(a.a);
const B = detectionRates(a.b);
const r = pairedComparison(A.rates, B.rates);
console.log(`A = ${A.label} (${A.runs} runs), B = ${B.label} (${B.runs} runs), ${r.bugs} bugs`);
console.log(`Mean difference in detection rate (A - B): ${r.meanDifference} (95% CI ${r.ci95[0]} to ${r.ci95[1]})`);
console.log(`A better on ${r.aBetterOn} bug(s), B better on ${r.bBetterOn}, tied on ${r.ties}. Sign test p = ${r.signTestP}`);
console.log(r.ci95[0] > 0 || r.ci95[1] < 0 ? 'The interval excludes 0.' : 'The interval includes 0: no reliable difference at this sample size.');
