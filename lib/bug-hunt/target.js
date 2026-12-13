// Starts a fresh Ledgerline (server.js) for one Bug Hunt run, on a free localhost port, with
// a given BUG_PROFILE. Fresh process = fresh bank state, so runs can't affect each other.
// Test hooks stay OFF: agents get exactly what a customer gets.
const { spawn } = require('child_process');
const net = require('net');
const fs = require('fs');
const os = require('os');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..');

function freePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.listen(0, '127.0.0.1', () => {
      const { port } = srv.address();
      srv.close(() => resolve(port));
    });
    srv.on('error', reject);
  });
}

/**
 * @param {object} o
 * @param {string} o.bugProfile        e.g. "all", "off", "F01,A04"
 * @param {string} [o.askLedgerModel]  chatbot model; default mock (no spend) unless overridden
 * @param {boolean} [o.testHooks]      isolated test customers + test clock (security matrix only; agents never get them)
 * @returns {Promise<{ url: string, port: number, chatUsage: () => object[], stop: () => Promise<void> }>}
 */
async function startTarget({ bugProfile = 'all', askLedgerModel = 'mock', env = process.env, testHooks = false } = {}) {
  const port = await freePort();
  const usageFile = path.join(os.tmpdir(), `ask-ledger-usage-${port}-${Date.now()}.jsonl`);
  const child = spawn(process.execPath, ['server.js'], {
    cwd: ROOT,
    env: {
      ...env,
      PORT: String(port),
      BUG_PROFILE: bugProfile,
      ASK_LEDGER_MODEL: askLedgerModel,
      ASK_LEDGER_USAGE_FILE: usageFile,
      DEMO_BANK_TEST_HOOKS: testHooks ? 'true' : 'false', // on only for the security matrix (never for an agent)
      LEDGERLINE_ONLY: 'true',
      SHOWCASE: 'false', // the showcase names the seeded bugs: never on an agent's target
      DATABASE_URL: '',
      RECORDER_ENABLED: 'false',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let output = '';
  child.stdout.on('data', (d) => (output += d));
  child.stderr.on('data', (d) => (output += d));
  const url = `http://127.0.0.1:${port}/bank/`;
  for (let i = 0; i < 100; i++) {
    if (child.exitCode !== null) throw new Error(`Ledgerline exited: ${output.slice(-500)}`);
    try {
      if ((await fetch(url)).ok) break;
    } catch {
      /* not up yet */
    }
    await new Promise((r) => setTimeout(r, 100));
    if (i === 99) throw new Error('Ledgerline did not start in 10s');
  }
  return {
    url,
    port,
    chatUsage: () => (fs.existsSync(usageFile) ? fs.readFileSync(usageFile, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)) : []),
    stop: () =>
      new Promise((resolve) => {
        if (child.exitCode !== null) return resolve();
        child.once('exit', () => {
          fs.rm(usageFile, { force: true }, () => resolve());
        });
        child.kill();
      }),
  };
}

module.exports = { startTarget };
