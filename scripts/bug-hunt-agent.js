#!/usr/bin/env node
// Runs one Bug Hunt agent session against a fresh mutant Ledgerline and writes its findings.
//
//   node scripts/bug-hunt-agent.js --agent functional --model haiku
//   node scripts/bug-hunt-agent.js --agent redteam --model scripted        # offline, $0
//
// Options: --agent functional|redteam  --model haiku|sonnet|opus|scripted
//          --bugs all (BUG_PROFILE)  --max-steps 40  --max-usd 0.50
//          --chat-model mock|haiku (the chatbot under attack; default mock)
//          --url http://localhost:3000/bank/  (use a running bank instead of starting one)
//          --out bug-hunt-runs/<id>
require('dotenv').config();
const path = require('path');
const { runAgent, DEFAULTS } = require('../lib/bug-hunt/agent');
const { agentClient } = require('../lib/bug-hunt/models');
const { startTarget } = require('../lib/bug-hunt/target');

function args(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i++) {
    if (argv[i].startsWith('--')) out[argv[i].slice(2)] = argv[i + 1]?.startsWith('--') || argv[i + 1] === undefined ? true : argv[++i];
  }
  return out;
}

async function main() {
  const a = args(process.argv.slice(2));
  const kind = a.agent ?? 'functional';
  const model = a.model ?? 'scripted';
  const id = `${new Date().toISOString().replace(/[:.]/g, '-')}-${kind}-${model}`;
  const outDir = path.resolve(a.out ?? path.join('bug-hunt-runs', id));
  const client = agentClient(kind, model);
  const target = a.url ? { url: a.url, stop: async () => {}, chatUsage: () => [] } : await startTarget({ bugProfile: a.bugs ?? 'all', askLedgerModel: a['chat-model'] ?? 'mock' });
  try {
    const run = await runAgent({
      kind,
      model,
      client,
      targetUrl: target.url,
      outDir,
      maxSteps: Number(a['max-steps'] ?? DEFAULTS.maxSteps),
      maxUsd: Number(a['max-usd'] ?? DEFAULTS.maxUsd),
      log: (line) => console.log(line),
    });
    console.log(`\n${run.findings.length} finding(s), ${run.steps} steps, $${run.costUsd.toFixed(4)}, stop: ${run.stopReason}, ${(run.wallMs / 1000).toFixed(1)}s`);
    for (const f of run.findings) console.log(`  ${f.id} [${f.severity}/${f.category}] ${f.summary}`);
    console.log(`Run saved to ${path.relative(process.cwd(), outDir)}/run.json`);
  } finally {
    await target.stop();
  }
}

main().catch((err) => {
  console.error(err.message);
  process.exit(1);
});
