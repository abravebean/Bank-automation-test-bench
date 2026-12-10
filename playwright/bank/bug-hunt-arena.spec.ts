// Bug Hunt arena, end to end and offline: the adaptive planter plants bugs into real
// Ledgerline servers, the scripted hunter hunts them in a real browser, and every plant is
// scored, fed back to the planter, and kept as a benchmark when it escapes.
import { test, expect } from '@playwright/test';
import fs from 'fs';
import os from 'os';
import path from 'path';
/* eslint-disable @typescript-eslint/no-require-imports */
const { runArena, evaluateBench } = require('../../lib/bug-hunt/arena/arena');
/* eslint-enable @typescript-eslint/no-require-imports */

type Planted = { id: string; op: string; caught: boolean };

test.describe('Bug Hunt arena', { tag: '@R38' }, () => {
  test('rounds of plant -> validate -> hunt -> score -> learn, with the escaped bugs saved as a benchmark', async () => {
    test.setTimeout(180_000);
    const outRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'bug-hunt-arena-'));
    const out = await runArena({ rounds: 3, perRound: 3, hunter: 'scripted', policy: 'adaptive', seed: 4, outRoot });
    expect(out.stopReason).toBe('finished');
    expect(out.rounds).toHaveLength(3);
    expect(out.deadMutants).toEqual([]); // every plant was proven live before it was scored
    const planted: Planted[] = out.rounds.flatMap((r: { planted: Planted[] }) => r.planted);
    expect(planted).toHaveLength(9);
    expect(out.summary.caught + out.summary.escaped).toBe(9);
    expect(out.escaped.map((e: { id: string }) => e.id).sort()).toEqual(planted.filter((p) => !p.caught).map((p) => p.id).sort());
    expect(out.spendUsd).toBe(0);
    for (const f of ['arena.json', 'arena.md', 'escaped.json', 'round-1/scored.json', 'round-1/run.json']) expect(fs.existsSync(path.join(out.dir, f)), f).toBe(true);
    const md = fs.readFileSync(path.join(out.dir, 'arena.md'), 'utf8');
    expect(md).toContain('not an AI model');
    expect(md).toContain('95% CI');
  });

  test('the scripted hunter catches a planted lockout variant and misses a $0.00 transfer (it never tries one)', async () => {
    test.setTimeout(120_000);
    const outRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'bug-hunt-bench-'));
    const bench = {
      bugs: [
        { id: 'FG-LOCK05', op: 'lockout-threshold', params: { threshold: 5 } },
        { id: 'FG-ZERO00', op: 'zero-amount-accepted', params: {} },
      ],
    };
    const r = await evaluateBench({ bench, hunter: 'scripted', outRoot });
    expect(r.groups).toBe(1);
    expect(r.perBug).toEqual({ 'FG-LOCK05': true, 'FG-ZERO00': false });
    expect(r.recall).toMatchObject({ k: 1, n: 2 });
  });
});
