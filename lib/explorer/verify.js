// The verification gate for agent-written tests. A spec is kept only if it
//   1. FAILS on a fresh copy of the build the agent explored (it really catches the bug), and
//   2. PASSES on a fresh copy of the correct bank (its oracle describes correct behaviour).
// Each run gets its own fresh server, so one test's side effects (a locked account, a moved
// balance) can't leak into another's result.
const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { startTarget } = require('../bug-hunt/target');

const ROOT = path.join(__dirname, '..', '..');
const EXPLORER_DIR = path.join(ROOT, 'playwright', 'explorer');
const CONFIG = path.join(EXPLORER_DIR, 'gate.config.ts');

/** Runs one spec file against one bank. Returns { status: 'passed'|'failed', error }. */
async function runSpec(specPath, targetUrl) {
  const jsonOut = path.join(os.tmpdir(), `explorer-gate-${process.pid}-${Date.now()}.json`);
  const rel = path.relative(EXPLORER_DIR, specPath);
  const code = await new Promise((resolve) => {
    const child = spawn(process.execPath, [require.resolve('@playwright/test/cli'), 'test', '-c', CONFIG, rel], {
      cwd: ROOT,
      env: { ...process.env, EXPLORER_TARGET: targetUrl, PLAYWRIGHT_JSON_OUTPUT_NAME: jsonOut, CI: '' },
      stdio: ['ignore', 'ignore', 'pipe'],
    });
    let err = '';
    child.stderr.on('data', (d) => (err += d));
    child.on('exit', (c) => resolve(c === 0 ? 0 : c ?? 1));
  });
  let status = code === 0 ? 'passed' : 'failed';
  let error = null;
  try {
    const report = JSON.parse(fs.readFileSync(jsonOut, 'utf8'));
    const results = [];
    const walk = (suite) => {
      for (const s of suite.specs ?? []) for (const t of s.tests) results.push(...t.results);
      for (const c of suite.suites ?? []) walk(c);
    };
    report.suites.forEach(walk);
    if (!results.length) status = 'error';
    const failed = results.find((r) => r.status !== 'passed' && r.status !== 'skipped');
    // eslint-disable-next-line no-control-regex
    if (failed) error = String(failed.error?.message ?? failed.status).replace(/\u001b\[[0-9;]*m/g, '').split('\n').filter((l) => l.trim()).slice(0, 4).join('\n');
    if (report.errors?.length && !results.length) error = String(report.errors[0].message).split('\n')[0];
  } catch {
    status = 'error';
    error = 'No test report (the spec did not load)';
  } finally {
    fs.rmSync(jsonOut, { force: true });
  }
  return { status, error };
}

/**
 * @param {string} specPath
 * @param {object} [o]
 * @param {string} [o.bugProfile]  the build the agent explored (default "all")
 * @returns {Promise<{ verdict: 'verified'|'not-reproduced'|'wrong-oracle'|'broken', buggy: object, fixed: object }>}
 */
async function verifySpec(specPath, { bugProfile = 'all' } = {}) {
  const once = async (profile) => {
    const target = await startTarget({ bugProfile: profile });
    try {
      return await runSpec(specPath, target.url);
    } finally {
      await target.stop();
    }
  };
  const buggy = await once(bugProfile);
  const fixed = await once('off');
  let verdict;
  if (buggy.status === 'failed' && fixed.status === 'passed') verdict = 'verified';
  else if (buggy.status === 'passed' && fixed.status === 'passed') verdict = 'not-reproduced';
  else if (buggy.status === 'error' || fixed.status === 'error') verdict = 'broken';
  else verdict = 'wrong-oracle';
  return { verdict, buggy, fixed };
}

module.exports = { verifySpec, runSpec, EXPLORER_DIR };
