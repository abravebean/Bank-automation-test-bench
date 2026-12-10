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
