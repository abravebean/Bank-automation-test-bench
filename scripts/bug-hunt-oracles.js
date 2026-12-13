#!/usr/bin/env node
// Prints which seeded bugs the hidden oracles (playwright/support/bug-oracles.ts) can observe on
// this checkout, for each BUG_PROFILE given. The fix loop runs this inside a patched copy of the
// repo: a good fix makes exactly its own bug disappear under BUG_PROFILE=all.
//
//   node scripts/bug-hunt-oracles.js all off   ->  {"all":{"F01":true,...},"off":{"F01":false,...}}
require('tsx/cjs');
const path = require('path');

const { ORACLES, startBank } = require(path.join(__dirname, '..', 'playwright', 'support', 'bug-oracles.ts'));

async function observe(profile) {
  const out = {};
  for (const [id, oracle] of Object.entries(ORACLES)) {
    const bank = await startBank(profile);
    try {
      out[id] = await oracle(bank);
    } catch (err) {
      out[id] = `error: ${String(err.message).split('\n')[0]}`;
    } finally {
      await bank.close();
    }
  }
  return out;
}

(async () => {
  const result = {};
  for (const profile of process.argv.slice(2).length ? process.argv.slice(2) : ['all', 'off']) result[profile] = await observe(profile);
  process.stdout.write(JSON.stringify(result));
})().catch((err) => {
  console.error(err.message);
  process.exit(1);
});
