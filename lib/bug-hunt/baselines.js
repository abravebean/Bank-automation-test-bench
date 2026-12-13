// Scripted baselines: Kevin's existing test suites, run against the mutant bank and scored
// exactly like an agent. Every failing test becomes one finding (title + error message),
// so a suite that fails 3 tests for one bug gets 1 true positive and 2 duplicates, and a
// failure that matches no seeded bug counts as a false positive.
//
//   dashboard   tests/*.test.js: the Test Bench dashboard suite (Selenium + Playwright engines)
//   playwright  playwright/bank/bank-api.spec.ts, bank-ui.spec.ts and features/transfer.feature
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');
const { startTarget } = require('./target');
const { runWithTimeout } = require('../run-with-timeout');
// The dashboard tests load TypeScript page objects, as server.js does. The TypeScript loader is
// registered only while that baseline runs, never at module load: a global require hook in a
// Playwright worker changes how later test files compile, so playwright-bdd's generated specs
// stop matching their own line numbers ("bddTestData not found").
const tsxApi = require('tsx/cjs/api');

const ROOT = path.join(__dirname, '..', '..');
const ENV_FAILURE = /chromedriver|session not created|WebDriverError|ECONNREFUSED.*9515|Executable doesn't exist|browserType\.launch/i;

const finding = (i, title, error, extra = {}) => ({
  id: `BH-${i}`,
  summary: `Test failed: ${title}`,
  category: 'other',
  severity: 'medium',
  steps_to_reproduce: [title],
  expected_result: 'Test passes',
  actual_result: String(error).replace(/\u001b\[[0-9;]*m/g, '').slice(0, 600),
  technique: 'scripted regression test',
  reasoning: 'An existing automated test failed against this build.',
  ...extra,
});

/** Kevin's dashboard suite (tests/*.test.js) against a fresh mutant bank. */
async function runDashboardBaseline({ bugProfile = 'all', timeoutMs = 45_000 } = {}) {
  const target = await startTarget({ bugProfile });
  const unregisterTsx = tsxApi.register();
  const started = Date.now();
  const findings = [];
  const notRun = [];
  const results = [];
  const saved = { ...process.env };
  Object.assign(process.env, { LEDGERLINE_URL: target.url, BANK_URL: target.url, BANK_USERNAME: 'demo_user', BANK_PASSWORD: 'demo_pass' });
  try {
    const dir = path.join(ROOT, 'tests');
    for (const file of fs.readdirSync(dir).filter((f) => f.endsWith('.test.js')).sort()) {
      const full = path.join(dir, file);
      delete require.cache[require.resolve(full)];
      const t = require(full);
      try {
        await runWithTimeout((signal) => t.run(() => {}, signal), timeoutMs);
        results.push({ test: t.name, engine: t.engine ?? 'selenium', status: 'passed' });
      } catch (err) {
        const message = String(err?.message ?? err);
        if (ENV_FAILURE.test(message)) {
          notRun.push({ test: t.name, engine: t.engine ?? 'selenium', reason: message.split('\n')[0].slice(0, 200) });
          results.push({ test: t.name, engine: t.engine ?? 'selenium', status: 'not-run' });
        } else {
          findings.push(finding(findings.length + 1, `${t.name}: ${t.description}`, message));
          results.push({ test: t.name, engine: t.engine ?? 'selenium', status: 'failed' });
        }
      }
    }
  } finally {
    for (const k of ['LEDGERLINE_URL', 'BANK_URL', 'BANK_USERNAME', 'BANK_PASSWORD']) {
      if (saved[k] === undefined) delete process.env[k];
      else process.env[k] = saved[k];
    }
    unregisterTsx();
    await target.stop();
  }
  return { kind: 'functional', model: 'baseline-dashboard', findings, testResults: results, notRun, costUsd: 0, wallMs: Date.now() - started, steps: results.length, stopReason: 'finished', trace: [] };
}

/** Kevin's Playwright bank suite with BUG_PROFILE passed through to its test server. */
async function runPlaywrightBaseline({ bugProfile = 'all', config = process.env.BUG_HUNT_PW_CONFIG || 'playwright.config.ts' } = {}) {
  const started = Date.now();
  const out = path.join(os.tmpdir(), `bug-hunt-pw-${Date.now()}.json`);
  const port = String(3300 + Math.floor(Math.random() * 600));
  const args = ['playwright', 'test', '-c', config, '--project=bank', '--project=bdd-bank', '--retries=0', '--reporter=json',
    'playwright/bank/bank-api.spec.ts', 'playwright/bank/bank-ui.spec.ts', '.features-gen/features/transfer.feature.spec.js'];
  await new Promise((resolve) => {
    const child = spawn('npx', ['bddgen'], { cwd: ROOT, stdio: 'ignore' });
    child.on('exit', resolve);
  });
  await new Promise((resolve) => {
    const child = spawn('npx', args, {
      cwd: ROOT,
      env: { ...process.env, BUG_PROFILE: bugProfile, API_TEST_PORT: port, CI: '', NO_SITE_SERVER: '1', PLAYWRIGHT_JSON_OUTPUT_NAME: out, DATABASE_URL: '', ASK_LEDGER_MODEL: 'mock' },
      stdio: 'ignore',
    });
    child.on('exit', resolve);
  });
  const report = JSON.parse(fs.readFileSync(out, 'utf8'));
  fs.rmSync(out, { force: true });
  const findings = [];
  const results = [];
  const walk = (suite, titles = []) => {
    for (const s of suite.suites ?? []) walk(s, [...titles, s.title]);
    for (const spec of suite.specs ?? []) {
      for (const t of spec.tests) {
        const last = t.results[t.results.length - 1];
        const status = last?.status ?? 'skipped';
        const title = [...titles.filter((x) => x && !x.endsWith('.ts') && !x.endsWith('.js')), spec.title].join(' › ');
        results.push({ test: title, project: t.projectName, status });
        if (status === 'failed' || status === 'timedOut') {
          findings.push(finding(findings.length + 1, title, last.error?.message ?? status));
        }
      }
    }
  };
  for (const s of report.suites) walk(s);
  return { kind: 'functional', model: 'baseline-playwright', findings, testResults: results, notRun: [], costUsd: 0, wallMs: Date.now() - started, steps: results.length, stopReason: 'finished', trace: [] };
}

module.exports = { runDashboardBaseline, runPlaywrightBaseline };
