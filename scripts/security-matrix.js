#!/usr/bin/env node
// Proves the security suite has teeth: runs playwright/security/ against a fresh correct bank
// (every test must pass) and against one mutant bank per seeded auth/authorization bug (at
// least one test must fail). Merges the latest ZAP baseline (security/zap/report.json) and
// writes public/showcase/data/security.json for /showcase/security.html.
//
//   npm run security:matrix
const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { startTarget } = require('../lib/bug-hunt/target');
const { summarizeZap } = require('../lib/security/zap');

const ROOT = path.join(__dirname, '..');
const CONFIG = path.join(ROOT, 'playwright', 'security', 'matrix.config.ts');
const MUTANTS = ['F01', 'F02', 'F03', 'F04', 'A02'];
const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'bugs', 'manifest.json'), 'utf8'));

async function runSuite(bugProfile) {
  const target = await startTarget({ bugProfile, testHooks: true });
  const out = path.join(os.tmpdir(), `security-matrix-${bugProfile}-${Date.now()}.json`);
  try {
    await new Promise((resolve) => {
      const child = spawn(process.execPath, [require.resolve('@playwright/test/cli'), 'test', '-c', CONFIG], {
        cwd: ROOT,
        env: { ...process.env, SECURITY_BASE_URL: new URL(target.url).origin, PLAYWRIGHT_JSON_OUTPUT_NAME: out, CI: '' },
        stdio: 'ignore',
      });
      child.on('exit', resolve);
    });
    const report = JSON.parse(fs.readFileSync(out, 'utf8'));
    const results = {};
    const walk = (suite, prefix) => {
      const name = suite.title && !suite.title.endsWith('.spec.ts') ? [...prefix, suite.title] : prefix;
      for (const s of suite.specs ?? []) results[[...name, s.title].join(' › ')] = s.tests[0]?.results[0]?.status ?? 'unknown';
      for (const c of suite.suites ?? []) walk(c, name);
    };
    report.suites.forEach((s) => walk(s, []));
    return results;
  } finally {
    fs.rmSync(out, { force: true });
    await target.stop();
  }
}

async function main() {
  const clean = await runSuite('off');
  const tests = Object.keys(clean);
  const cleanFailures = tests.filter((t) => clean[t] !== 'passed');
  console.log(`clean bank: ${tests.length - cleanFailures.length}/${tests.length} passed`);
  const mutants = [];
  for (const id of MUTANTS) {
    const results = await runSuite(id);
    const caughtBy = tests.filter((t) => results[t] === 'failed');
    const bug = manifest.bugs.find((b) => b.id === id);
    mutants.push({ id, title: bug.title, cwe: bug.cwe ?? null, severity: bug.severity, caught: caughtBy.length > 0, caughtBy, results });
    console.log(`${caughtBy.length ? 'caught ' : 'MISSED '} ${id} ${bug.title}  (${caughtBy.length} test(s) failed)`);
  }
  const zapFile = path.join(ROOT, 'security', 'zap', 'report.json');
  const zap = fs.existsSync(zapFile) ? summarizeZap(JSON.parse(fs.readFileSync(zapFile, 'utf8'))) : null;
  const data = { generatedAt: new Date().toISOString(), tests, clean, mutants, zap };
  fs.mkdirSync(path.join(ROOT, 'public', 'showcase', 'data'), { recursive: true });
  fs.writeFileSync(path.join(ROOT, 'public', 'showcase', 'data', 'security.json'), `${JSON.stringify(data, null, 2)}\n`);
  const missed = mutants.filter((m) => !m.caught).length;
  console.log(`\n${mutants.length - missed}/${mutants.length} seeded auth bugs caught; clean bank ${cleanFailures.length ? 'FAILED' : 'clean'}.`);
  if (missed || cleanFailures.length) process.exit(1);
}

main().catch((err) => {
  console.error(err.stack || err.message);
  process.exit(1);
});
