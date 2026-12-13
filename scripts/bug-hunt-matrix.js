#!/usr/bin/env node
// Bug Hunt showdown runner. Always prints the cost estimate first.
//
//   node scripts/bug-hunt-matrix.js --estimate-only              full matrix: estimate, run nothing
//   node scripts/bug-hunt-matrix.js --smoke                      haiku, 1 run, 3 bugs per agent (needs a key)
//   node scripts/bug-hunt-matrix.js --smoke --offline            same shape, scripted agent, $0
//   node scripts/bug-hunt-matrix.js --runs 3 --budget 10         the real showdown
//
// Options: --runs 5  --models haiku,sonnet,opus  --agents functional,redteam  --max-usd 0.50
//          --max-steps 40  --chat-model mock|haiku  --budget 10  --allow-over-budget
//          --no-baselines  --out bug-hunt-runs
require('dotenv').config();
const fs = require('fs');
const path = require('path');
const m = require('../lib/bug-hunt/matrix');

function args(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i++) {
    if (argv[i].startsWith('--')) out[argv[i].slice(2)] = argv[i + 1] === undefined || argv[i + 1].startsWith('--') ? true : argv[++i];
  }
  return out;
}

async function main() {
  const a = args(process.argv.slice(2));
  const list = (v, d) => (typeof v === 'string' ? v.split(',').map((s) => s.trim()).filter(Boolean) : d);
  const maxUsd = Number(a['max-usd'] ?? 0.5);
  const maxSteps = Number(a['max-steps'] ?? 40);
  const chatModel = a['chat-model'] ?? 'mock';
  const budgetUsd = Number(a.budget ?? 10);

  let configs = a.smoke
    ? m.planMatrix({ models: m.SMOKE.models, runs: m.SMOKE.runs, baselines: false, bugs: m.SMOKE.bugs })
    : m.planMatrix({ agents: list(a.agents, m.AGENTS), models: list(a.models, m.AI_MODELS), runs: Number(a.runs ?? 5), baselines: !a['no-baselines'] });

  console.log(`Cost estimate (${a.smoke ? 'smoke' : 'full matrix'}):\n`);
  console.log(m.estimateTable(m.estimateMatrix(configs, { maxSteps, maxUsd, chatModel }), { maxUsd, maxSteps }));
  if (!a.smoke) {
    const full = m.estimateMatrix(configs, { maxSteps, maxUsd, chatModel });
    if (full.worstUsd > budgetUsd) {
      const s = m.suggestions(configs, budgetUsd, { maxSteps, maxUsd, chatModel });
      console.log(`\nWorst case is over the $${budgetUsd} budget. To fit: ${s.runs ? `--runs ${s.runs}` : 'fewer models'}${s.maxUsd ? ` or --max-usd ${s.maxUsd.toFixed(2)} with the current run count` : ''}.`);
    } else console.log(`\nWorst case fits the $${budgetUsd} budget.`);
  }
  if (a['estimate-only']) return;

  if (a.offline) {
    // No key, no spend: same configurations with the scripted (not AI) agent in place of each model.
    configs = configs.map((c) => (m.AI_MODELS.includes(c.model) ? { ...c, model: 'scripted', substitutedFor: c.model } : c));
    console.log('\n--offline: real models swapped for the scripted agent; no API calls, $0.');
  }

  const out = a.out ?? 'bug-hunt-runs';
  const result = await m.runMatrix({
    configs, budgetUsd, allowOverBudget: Boolean(a['allow-over-budget']), maxSteps, maxUsd,
    chatModel: a.offline ? 'mock' : chatModel, outRoot: out, log: (l) => console.log(l),
  });
  result.results.forEach((r, i) => { r.substitutedFor = configs[i].substitutedFor; });

  const md = [
    `# Bug Hunt matrix${a.smoke ? ' (smoke)' : ''}${a.offline ? ', offline' : ''}`,
    '',
    `Run ${new Date().toISOString()}. Spent: $${result.spentUsd.toFixed(4)} (estimate was $${result.estimate.expectedUsd.toFixed(2)}, worst case $${result.estimate.worstUsd.toFixed(2)}).`,
    '',
    m.resultsTable(result.results),
    '',
  ].join('\n');
  fs.mkdirSync(out, { recursive: true });
  const file = path.join(out, `matrix-${new Date().toISOString().replace(/[:.]/g, '-')}.md`);
  fs.writeFileSync(file, md);
  console.log(`\n${md}\nSaved to ${file}`);
}

main().catch((err) => {
  console.error(err.code === 'OVER_BUDGET' || err.code === 'NO_KEY' ? `Refused: ${err.message}` : err.stack || err.message);
  process.exit(err.code === 'OVER_BUDGET' || err.code === 'NO_KEY' ? 2 : 1);
});
