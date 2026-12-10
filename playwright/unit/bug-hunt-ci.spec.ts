// Bug Hunt in CI: the recall gate (lib/bug-hunt/gate.js) and the workflow that uses it
// (.github/workflows/bug-hunt.yml). The workflow is checked as text: it must keep the
// nightly job off without a key, and it must keep the nightly small and cheap.
import { test, expect } from '@playwright/test';
import fs from 'fs';
import os from 'os';
import path from 'path';
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { scoredRunsIn, checkGate } = require('../../lib/bug-hunt/gate');

const ROOT = path.join(__dirname, '..', '..');
const run = (truePositives: number, bugsInScope: number, costUsd = 0) => ({ scores: { truePositives, bugsInScope, costUsd } });

test.describe('Bug Hunt recall gate', { tag: '@R37' }, () => {
  test('pools runs: found / in scope across every run', () => {
    const r = checkGate([run(2, 3, 0.01), run(1, 2, 0.02)], 0.6);
    expect(r).toMatchObject({ pass: true, found: 3, inScope: 5, runs: 2 });
    expect(r.recall).toBeCloseTo(0.6, 10);
    expect(r.costUsd).toBeCloseTo(0.03, 10);
  });

  test('fails below the threshold and when there are no runs at all', () => {
    expect(checkGate([run(1, 5)], 0.4).pass).toBe(false);
    expect(checkGate([], 0).pass).toBe(false);
    expect(checkGate([], 0).reason).toBe('No scored runs found');
  });

  test('reads scored.json from eval-*/run-* folders only', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gate-'));
    for (const [e, r] of [['eval-a', 'run-1'], ['eval-a', 'run-2'], ['eval-b', 'run-1'], ['other', 'run-1']]) {
      fs.mkdirSync(path.join(dir, e, r), { recursive: true });
      fs.writeFileSync(path.join(dir, e, r, 'scored.json'), JSON.stringify(run(1, 1)));
    }
    expect(scoredRunsIn(dir)).toHaveLength(3);
    expect(scoredRunsIn(path.join(dir, 'missing'))).toEqual([]);
  });
});

test.describe('Bug Hunt workflow', { tag: '@R37' }, () => {
  const wf = fs.readFileSync(path.join(ROOT, '.github', 'workflows', 'bug-hunt.yml'), 'utf8');
  const job = (name: string) => wf.split(/\n {2}(?=[a-z-]+:\n)/).find((b) => b.startsWith(`${name}:`)) ?? '';

  test('runs the offline pipeline on every pull request, with a recall gate and no secrets', () => {
    expect(wf).toMatch(/^on:\n {2}pull_request:/m);
    const offline = job('offline');
    expect(offline).toContain('--model scripted');
    expect(offline).toContain('scripts/bug-hunt-gate.js');
    expect(offline).not.toContain('secrets.');
  });

  test('the nightly job is skipped unless an ANTHROPIC_API_KEY secret exists', () => {
    const nightly = job('nightly');
    expect(nightly).toContain('needs: key-check');
    expect(nightly).toContain("if: needs.key-check.outputs.has_key == 'true'");
    expect(job('key-check')).toContain('KEY: ${{ secrets.ANTHROPIC_API_KEY }}');
    expect(job('key-check')).toMatch(/if \[ -n "\$KEY" \]/);
  });

  test('the nightly is the cheapest model, 1 run, 5 bugs, capped, and gated on recall', () => {
    const nightly = job('nightly');
    const evals = nightly.split('\n').filter((l) => l.includes('scripts/bug-hunt-eval.js'));
    expect(evals).toHaveLength(2);
    let bugs = 0;
    for (const l of evals) {
      expect(l).toContain('--model haiku');
      expect(l).toContain('--runs 1');
      expect(l).toMatch(/--max-usd 0\.\d+/);
      bugs += l.match(/--bugs (\S+)/)![1].split(',').length;
    }
    expect(bugs).toBe(5);
    expect(nightly).toContain('scripts/bug-hunt-gate.js');
    expect(nightly).toContain('--min-recall');
  });
});

test.describe('Bug Hunt v3 in CI', { tag: ['@R38', '@R39', '@R40'] }, () => {
  const wf = fs.readFileSync(path.join(ROOT, '.github', 'workflows', 'bug-hunt.yml'), 'utf8');
  const job = (name: string) => wf.split(/\n {2}(?=[a-z-]+:\n)/).find((b) => b.startsWith(`${name}:`)) ?? '';

  test('every PR: verified finds gate, offline arena, offline fix loop that must verify all 5 fixes', () => {
    const offline = job('offline');
    expect(offline.match(/bug-hunt-eval\.js[^\n]*--verify/g)).toHaveLength(2);
    expect(offline).toMatch(/bug-hunt-gate\.js[^\n]*--verified/);
    expect(offline).toMatch(/bug-hunt-arena\.js --rounds \d+ --compare/);
    expect(offline).toMatch(/bug-hunt-fixloop\.js[^\n]*--fixer scripted --min-verified 5/);
  });

  test('the nightly extras stay small and capped', () => {
    const nightly = job('nightly');
    expect(nightly).toMatch(/bug-hunt-fixloop\.js[^\n]*--fixer haiku --max-usd 0\.05/);
    expect(nightly).toMatch(/bug-hunt-arena\.js --rounds 2 --hunter haiku --max-usd-per-run 0\.10 --max-usd 0\.20/);
    expect(nightly).toMatch(/bug-hunt-gate\.js[^\n]*--verified/);
  });

  test('the verified gate counts only reproduced finds, and refuses unverified runs', () => {
    const rec = (tp: number, inScope: number, verifiedFound?: number) => ({ scores: { truePositives: tp, bugsInScope: inScope, costUsd: 0, ...(verifiedFound === undefined ? {} : { verified: { found: verifiedFound } }) } });
    expect(checkGate([rec(4, 5, 4)], 0.6, { verified: true }).pass).toBe(true);
    expect(checkGate([rec(4, 5, 2)], 0.6, { verified: true })).toMatchObject({ pass: false, found: 2 });
    expect(checkGate([rec(4, 5, 2)], 0.6).pass).toBe(true); // the plain gate counts claimed finds
    expect(checkGate([rec(4, 5)], 0.1, { verified: true }).reason).toMatch(/not verified/);
  });
});
