#!/usr/bin/env node
// Find -> fix -> verify: every true positive in a scored hunter run gets a fix and a
// regression test from a fixer, and each fix is verified in a patched copy of the repo.
//
//   node scripts/bug-hunt-fixloop.js --run bug-hunt-runs/eval-.../run-1/scored.json --fixer scripted   # $0 stand-in
//   node scripts/bug-hunt-fixloop.js --run .../scored.json --fixer haiku --max-usd 0.25               # a real model
//
// Options: --out <dir> (default: next to the run)  --min-verified N (exit 1 below N)
require('dotenv').config();
const fs = require('fs');
const path = require('path');
const { runFixLoop } = require('../lib/bug-hunt/fixer/fix-loop');
const { scriptedFixer, claudeFixer } = require('../lib/bug-hunt/fixer/fixers');
const { agentClient } = require('../lib/bug-hunt/models');

function args(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i++) {
    if (argv[i].startsWith('--')) out[argv[i].slice(2)] = argv[i + 1] === undefined || argv[i + 1].startsWith('--') ? true : argv[++i];
  }
  return out;
}

async function main() {
  const a = args(process.argv.slice(2));
  if (!a.run) throw new Error('Pass --run <path to scored.json>');
  const record = JSON.parse(fs.readFileSync(a.run, 'utf8'));
  const name = a.fixer ?? 'scripted';
  const maxUsd = Number(a['max-usd'] ?? 0.25);
  const fixer = name === 'scripted' ? scriptedFixer() : claudeFixer({ client: agentClient('functional', name), model: name });
  if (name !== 'scripted') console.log(`Fixer ${name}: one call per report (bank source ~8k tokens in); stops asking at $${maxUsd}.`);
  const outDir = a.out ?? path.join(path.dirname(a.run), `fixloop-${name}`);
  const out = await runFixLoop({ record, fixer, maxUsd, outDir, log: (l) => console.log(l) });
  console.log(`\n${fs.readFileSync(path.join(outDir, 'fixloop.md'), 'utf8')}`);
  console.log(`Saved to ${path.relative(process.cwd(), outDir)}`);
  if (a['min-verified'] !== undefined && out.verified < Number(a['min-verified'])) {
    console.error(`Fewer than ${a['min-verified']} fixes verified`);
    process.exit(1);
  }
}

main().catch((err) => {
  console.error(err.message);
  process.exit(1);
});
