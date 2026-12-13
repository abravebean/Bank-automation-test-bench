// Verifies a proposed fix the way CI would, in a throwaway copy of the repo. Stages, in order
// (the first failure stops the check and is reported):
//
//   proposed     the fixer returned edits and a regression spec that is well formed
//   guarded      every edit is in a file the fixer may change (never bugs.js, tests, harness)
//   applies      each `find` occurs exactly once; the diff applies cleanly with git apply
//   failToPass   the regression spec FAILS on the current code and PASSES on the patched code,
//                both with BUG_PROFILE=all (a test that passes either way proves nothing)
//   bugGone      the hidden oracle for the reported bug no longer sees it (BUG_PROFILE=all)
//   noCollateral every other seeded bug is still observable with all on, and none with all
//                off: the fix is targeted, not "turn the benchmark off"
//   passToPass   the bank's own unit suites still pass on the patched copy
//
// The fixer never sees the oracle, the manifest or the bug id (the scripted stand-in excepted).
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync, spawnSync } = require('child_process');
const net = require('net');
const { startTarget } = require('../target');
const { validateSpec, runSpec } = require('./repro-spec');
const { FIXABLE } = require('./fixers');

const ROOT = path.join(__dirname, '..', '..', '..');
const STAGES = ['proposed', 'guarded', 'applies', 'failToPass', 'bugGone', 'noCollateral', 'passToPass'];
const COPY_SKIP = new Set(['node_modules', '.git', 'bug-hunt-runs', 'test-results', 'playwright-report', 'compliance-report', 'blob-report', '.features-gen', 'docs', '.env']);
const PASS_TO_PASS = ['playwright/unit/demo-bank.spec.ts', 'playwright/unit/bank-router.spec.ts', 'playwright/unit/ask-ledger.spec.ts'];

/** Applies edits in memory. Returns { changed: { file: newText }, problems }. */
function applyEdits(edits, root = ROOT) {
  const changed = {};
  const problems = [];
  for (const [i, e] of (edits ?? []).entries()) {
    const file = String(e?.file ?? '');
    const abs = path.join(root, file);
    if (!fs.existsSync(abs)) {
      problems.push(`edit ${i}: ${file} does not exist`);
      continue;
    }
    const text = changed[file] ?? fs.readFileSync(abs, 'utf8');
    const find = String(e.find ?? '');
    const count = find ? text.split(find).length - 1 : 0;
    if (count !== 1) {
      problems.push(`edit ${i}: the find text occurs ${count} times in ${file} (must be exactly once)`);
      continue;
    }
    changed[file] = text.replace(find, () => String(e.replace ?? ''));
  }
  return { changed, problems };
}

/** Unified diff (a/ b/ paths) of the changed files, made with diff -u. */
function makeDiff(changed, root = ROOT) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'fix-diff-'));
  let out = '';
  for (const [file, text] of Object.entries(changed)) {
    const after = path.join(tmp, 'after');
    fs.writeFileSync(after, text);
    const r = spawnSync('diff', ['-u', '--label', `a/${file}`, '--label', `b/${file}`, path.join(root, file), after], { encoding: 'utf8' });
    out += r.stdout;
  }
  fs.rmSync(tmp, { recursive: true, force: true });
  return out;
}

/** Files a diff touches (both sides). */
function diffFiles(diff) {
  return [...new Set([...diff.matchAll(/^(?:---|\+\+\+) [ab]\/(\S+)/gm)].map((m) => m[1]))];
}

function guard(kind, files) {
  const allowed = FIXABLE[kind] ?? [];
  const bad = files.filter((f) => !allowed.includes(f));
  return bad.length ? `not allowed to change ${bad.join(', ')} (allowed: ${allowed.join(', ')})` : null;
}

/** A copy of the repo (no .git, node_modules linked) with the diff applied by git apply. */
function patchedCopy(diff, root = ROOT) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bug-hunt-fix-'));
  for (const entry of fs.readdirSync(root)) {
    if (COPY_SKIP.has(entry)) continue;
    fs.cpSync(path.join(root, entry), path.join(dir, entry), { recursive: true });
  }
  fs.symlinkSync(path.join(root, 'node_modules'), path.join(dir, 'node_modules'), 'dir');
  const patch = path.join(dir, '.fix.patch');
  fs.writeFileSync(patch, diff);
  execFileSync('git', ['apply', '--whitespace=nowarn', '.fix.patch'], { cwd: dir, stdio: 'pipe' });
  return dir;
}

function freePort() {
  return new Promise((resolve) => {
    const s = net.createServer().listen(0, '127.0.0.1', () => {
      const { port } = s.address();
      s.close(() => resolve(port));
    });
  });
}

async function specOn(spec, root) {
  const target = await startTarget({ bugProfile: 'all', root });
  try {
    return await runSpec(spec, target.url);
  } finally {
    await target.stop();
  }
}

/**
 * @param {object} o
 * @param {'functional'|'redteam'} o.kind
 * @param {string} o.bugId      the seeded bug the report matched (for the hidden oracle only)
 * @param {object} o.proposal   { ok, edits, regression_test, explanation } from a fixer
 * @param {boolean} [o.keep]    keep the patched copy (for debugging)
 * @returns {Promise<{ passed: boolean, stage: string|null, stages: object, detail: string, diff: string }>}
 */
async function verifyFix({ kind, bugId, proposal, root = ROOT, keep = false, log = () => {} }) {
  const stages = Object.fromEntries(STAGES.map((s) => [s, null]));
  const result = (failedAt, detail, diff = '') => {
    if (failedAt) stages[failedAt] = false;
    return { passed: !failedAt, stage: failedAt, stages, detail, diff };
  };

  if (!proposal?.ok) return result('proposed', proposal?.reason ?? 'no proposal');
  const specProblems = validateSpec(proposal.regression_test);
  if (!proposal.edits?.length || specProblems.length) return result('proposed', proposal.edits?.length ? `regression test invalid: ${specProblems.join('; ')}` : 'no edits');
  stages.proposed = true;

  const editFiles = [...new Set(proposal.edits.map((e) => String(e?.file ?? '')))];
  const guardProblem = guard(kind, editFiles);
  if (guardProblem) return result('guarded', guardProblem);
  stages.guarded = true;

  const { changed, problems } = applyEdits(proposal.edits, root);
  if (problems.length) return result('applies', problems.join('; '));
  const diff = makeDiff(changed, root);
  const diffProblem = guard(kind, diffFiles(diff));
  if (!diff || diffProblem) return result('guarded', diffProblem ?? 'the edits change nothing');
  let dir;
  try {
    dir = patchedCopy(diff, root);
  } catch (err) {
    return result('applies', `git apply failed: ${String(err.stderr ?? err.message).slice(0, 300)}`, diff);
  }
  stages.applies = true;

  try {
    log(`  ${bugId}: running the regression test before and after the fix`);
    const before = await specOn(proposal.regression_test, root);
    const after = await specOn(proposal.regression_test, dir);
    if (before.pass) return result('failToPass', 'the regression test already passes on the unfixed code, so it does not test this bug', diff);
    if (!after.pass) return result('failToPass', `the regression test still fails after the fix: ${after.failures.join('; ')}`, diff);
    stages.failToPass = true;

    log(`  ${bugId}: hidden oracles on the patched copy`);
    const o = spawnSync(process.execPath, [path.join(dir, 'scripts', 'bug-hunt-oracles.js'), 'all', 'off'], { cwd: dir, encoding: 'utf8', timeout: 120_000 });
    if (o.status !== 0) return result('bugGone', `oracles could not run on the patched copy: ${(o.stderr || o.stdout).slice(0, 300)}`, diff);
    const seen = JSON.parse(o.stdout);
    if (seen.all[bugId] !== false) return result('bugGone', `the hidden oracle still observes ${bugId} with BUG_PROFILE=all`, diff);
    stages.bugGone = true;

    const lostOthers = Object.entries(seen.all).filter(([id, v]) => id !== bugId && v !== true).map(([id]) => id);
    const dirtyOff = Object.entries(seen.off).filter(([, v]) => v !== false).map(([id]) => id);
    if (lostOthers.length || dirtyOff.length) {
      return result('noCollateral', [lostOthers.length && `other seeded bugs no longer observable: ${lostOthers.join(', ')}`, dirtyOff.length && `bugs observable with BUG_PROFILE=off: ${dirtyOff.join(', ')}`].filter(Boolean).join('; '), diff);
    }
    stages.noCollateral = true;

    log(`  ${bugId}: the bank's unit suites on the patched copy`);
    const port = await freePort();
    const t = spawnSync(process.execPath, [require.resolve('@playwright/test/cli', { paths: [root] }), 'test', '--project=unit', '--reporter=line', ...PASS_TO_PASS], {
      cwd: dir,
      encoding: 'utf8',
      timeout: 240_000,
      env: { ...process.env, CI: '1', API_TEST_PORT: String(port), DATABASE_URL: '', NO_SITE_SERVER: '1' },
    });
    if (t.status !== 0) return result('passToPass', `unit suites fail on the patched copy: ${(t.stdout + t.stderr).split('\n').filter((l) => /failed|Error|✘/.test(l)).slice(0, 5).join(' | ').slice(0, 400)}`, diff);
    stages.passToPass = true;
    return result(null, proposal.explanation ?? '', diff);
  } finally {
    if (!keep) fs.rmSync(dir, { recursive: true, force: true });
  }
}

module.exports = { verifyFix, applyEdits, makeDiff, diffFiles, guard, patchedCopy, STAGES };
