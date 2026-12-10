// Bug Hunt eval harness end to end, offline: N repeated runs of the scripted agent, each on
// a fresh mutant bank, scored, summarised with mean ± spread, and saved to disk and (when
// DATABASE_URL is set, as in CI) PostgreSQL.
import { test, expect } from '@playwright/test';
import fs from 'fs';
import os from 'os';
import path from 'path';
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { runEval } = require('../../lib/bug-hunt/eval');
// eslint-disable-next-line @typescript-eslint/no-require-imports
const db = require('../../lib/db');

test.describe('Bug Hunt eval harness', { tag: '@R35' }, () => {
  test('repeats a config N times on fresh banks and reports mean and spread', async () => {
    test.setTimeout(120_000);
    const outRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'bug-hunt-eval-'));
    const result = await runEval({ agent: 'redteam', model: 'scripted', runs: 2, outRoot });
    expect(result.runs).toHaveLength(2);
    // Fresh bank per run: the same deterministic plan finds the same bugs both times.
    expect(result.runs[0].scores.foundBugIds).toEqual(['A02', 'A03', 'A04', 'A08']);
    expect(result.runs[1].scores.foundBugIds).toEqual(result.runs[0].scores.foundBugIds);
    expect(result.summary.recall).toMatchObject({ mean: 0.5, sd: 0, n: 2 });
    expect(result.summary.timesFound).toEqual({ A02: 2, A03: 2, A04: 2, A08: 2 });
    for (const f of ['summary.json', 'summary.md', 'run-1/scored.json', 'run-1/run.json', 'run-2/scored.json']) {
      expect(fs.existsSync(path.join(result.dir, f)), f).toBe(true);
    }
    expect(fs.readFileSync(path.join(result.dir, 'summary.md'), 'utf8')).toContain('| Recall | 50% ± 0 |');

    if (process.env.DATABASE_URL) {
      await db.init();
      try {
        const runs = await db.listBugHuntRuns({ limit: 100 });
        const mine = runs.filter((r: { evalId: string }) => r.evalId === result.evalId);
        expect(mine).toHaveLength(2);
        const full = await db.getBugHuntRun(mine[0].id);
        expect(full).toMatchObject({ agent: 'redteam', model: 'scripted', recall: 0.5, precision: 1, foundBugIds: ['A02', 'A03', 'A04', 'A08'] });
        expect(full.findings).toHaveLength(4);
        expect(full.trace.length).toBeGreaterThan(0);
      } finally {
        await db.close();
      }
    }
  });

  test('a subset BUG_PROFILE scores only the bugs that were switched on', async () => {
    test.setTimeout(60_000);
    const outRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'bug-hunt-eval-'));
    const result = await runEval({ agent: 'functional', model: 'scripted', runs: 1, bugProfile: 'F01,F04,F11', outRoot });
    expect(result.runs[0].scores).toMatchObject({ bugsInScope: 3, foundBugIds: ['F01', 'F04'], missedBugIds: ['F11'], falsePositives: 0 });
  });
});
