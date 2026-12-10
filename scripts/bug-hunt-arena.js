#!/usr/bin/env node
// Bug Hunt arena: a planter keeps planting new bugs, a hunter keeps hunting them.
//
//   node scripts/bug-hunt-arena.js --rounds 12 --per-round 3                  # adaptive planter vs scripted hunter, $0
//   node scripts/bug-hunt-arena.js --rounds 12 --compare                      # adaptive vs random planter, same seed
//   node scripts/bug-hunt-arena.js --rounds 6 --hunter haiku --max-usd 1      # a real model as the hunter
//   node scripts/bug-hunt-arena.js --policy claude --planter-model haiku       # a real model as the planter
//   node scripts/bug-hunt-arena.js --simulate --rounds 30                     # planter learning check, simulated hunter, $0
//   node scripts/bug-hunt-arena.js --bench bug-hunt-runs/arena-.../escaped.json --hunter haiku   # re-run the escaped set
//
// Options: --seed 1  --max-steps 40  --max-usd-per-run 0.25  --max-usd 1  --out bug-hunt-runs
require('dotenv').config();
const fs = require('fs');
const path = require('path');
const { runArena, evaluateBench } = require('../lib/bug-hunt/arena/arena');

function args(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i++) {
    if (argv[i].startsWith('--')) out[argv[i].slice(2)] = argv[i + 1] === undefined || argv[i + 1].startsWith('--') ? true : argv[++i];
  }
  return out;
}

async function main() {
  const a = args(process.argv.slice(2));
  const hunter = a.hunter ?? 'scripted';
  const policy = a.policy ?? 'adaptive';
  const rounds = Number(a.rounds ?? 10);
  const maxUsdPerRun = Number(a['max-usd-per-run'] ?? 0.25);
  const maxUsd = Number(a['max-usd'] ?? 1);
  const paid = hunter !== 'scripted' || policy === 'claude';
  if (paid) {
    const worst = (hunter !== 'scripted' ? rounds * maxUsdPerRun : 0) + (policy === 'claude' ? rounds * 0.01 : 0);
    console.log(`Worst case: $${worst.toFixed(2)} (${rounds} rounds x $${maxUsdPerRun} hunter cap${policy === 'claude' ? ' + ~$0.01 planter per round' : ''}). The arena stops at $${maxUsd}.`);
    if (!process.env.ANTHROPIC_API_KEY) throw new Error('This arena calls Claude and needs ANTHROPIC_API_KEY. Use --hunter scripted --policy adaptive for an offline run.');
  }
  const common = { hunter, maxSteps: Number(a['max-steps'] ?? 40), maxUsdPerRun, outRoot: a.out ?? 'bug-hunt-runs', log: (l) => console.log(l) };

  if (a.simulate) {
    // Planter learning check with a simulated hunter (no bank, no model): auth bugs are caught
    // 90% of the time, money 50%, validation 10%.
    const { OPERATORS } = require('../lib/bug-hunt/arena/operators');
    const { simulatePlanter } = require('../lib/bug-hunt/arena/arena');
    const catchProb = Object.fromEntries(OPERATORS.map((o) => [o.op, { auth: 0.9, money: 0.5, validation: 0.1 }[o.category]]));
    const r = await simulatePlanter({ catchProb, rounds, seeds: Number(a.seeds ?? 20) });
    console.log(`SIMULATED hunter (fixed catch rates, not a model), ${rounds} rounds x 3 bugs x ${a.seeds ?? 20} seeds:`);
    for (const [p, w] of Object.entries(r)) console.log(`  ${p}: escape rate ${(w.p * 100).toFixed(1)}% (95% CI ${(w.lo * 100).toFixed(1)}-${(w.hi * 100).toFixed(1)}%, ${w.k}/${w.n})`);
    return;
  }
  if (a.bench) {
    const bench = JSON.parse(fs.readFileSync(a.bench, 'utf8'));
    const r = await evaluateBench({ bench, ...common });
    console.log(`\n${hunter} on ${r.bugs} escaped bugs: found ${r.found} (recall ${r.recall.p}, 95% CI ${r.recall.lo}-${r.recall.hi}), $${r.costUsd}`);
    return;
  }
  const policies = a.compare ? ['adaptive', 'random'] : [policy];
  for (const p of policies) {
    const out = await runArena({ ...common, rounds, perRound: Number(a['per-round'] ?? 3), policy: p, planterModel: a['planter-model'] ?? 'haiku', seed: Number(a.seed ?? 1), maxUsd });
    console.log(`\n${fs.readFileSync(path.join(out.dir, 'arena.md'), 'utf8')}`);
    console.log(`Saved to ${path.relative(process.cwd(), out.dir)}`);
  }
}

main().catch((err) => {
  console.error(err.message);
  process.exit(1);
});
