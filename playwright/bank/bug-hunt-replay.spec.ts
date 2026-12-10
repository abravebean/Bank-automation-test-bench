// Fresh-browser reproduction (lib/bug-hunt/replay.js): a find only counts as verified when
// replaying the agent's own actions in a new browser shows the bug on and not off.
import { test, expect } from '@playwright/test';
import fs from 'fs';
import os from 'os';
import path from 'path';
/* eslint-disable @typescript-eslint/no-require-imports */
const { verifyFinding, evidenceCalls } = require('../../lib/bug-hunt/replay');
const { runEval } = require('../../lib/bug-hunt/eval');
/* eslint-enable @typescript-eslint/no-require-imports */

const negativeTransfer = { tool: 'http_request', input: { method: 'POST', path: '/bank/api/transfers', json_body: { fromAccountId: 'acc_1001', toAccountId: 'acc_1003', amount: '-100' } }, output: 'HTTP 201\n{...}' };
const signIn = { tool: 'http_request', input: { method: 'POST', path: '/bank/api/login', json_body: { username: 'demo_user', password: 'demo_pass' } }, output: 'HTTP 200' };
const finding = (step: number, summary: string) => ({ id: 'BH-1', step, summary, category: 'validation' });

test.describe('Fresh-browser reproduction', { tag: '@R39' }, () => {
  test('evidence is every action up to the report, without the reporting tools', () => {
    const run = {
      trace: [
        { step: 1, calls: [{ tool: 'browser_snapshot', input: {} }, { tool: 'record_test_case', input: {} }] },
        { step: 2, calls: [signIn, { tool: 'file_defect', input: {} }] },
        { step: 3, calls: [negativeTransfer] },
      ],
    };
    expect(evidenceCalls(run, finding(2, 'x')).map((c: { tool: string }) => c.tool)).toEqual(['browser_snapshot', 'http_request']);
  });

  test('a real find reproduces: the same requests give 201 with F06 on and 400 with it off', async () => {
    test.setTimeout(60_000);
    const run = { trace: [{ step: 1, calls: [signIn] }, { step: 2, calls: [negativeTransfer] }] };
    const v = await verifyFinding({ run, finding: finding(2, 'Negative amount accepted'), on: { bugProfile: 'F06' } });
    expect(v.reproduced).toBe(true);
    expect(v.firstDifference).toMatchObject({ index: 1, tool: 'http_request' });
    expect(v.firstDifference.withBug).toMatch(/^HTTP 201/);
    expect(v.firstDifference.withoutBug).toMatch(/^HTTP 400/);
    expect(v.noisyCalls).toEqual([]);
  });

  test('a lucky report does not: right words, but the agent never did anything that shows the bug', async () => {
    test.setTimeout(60_000);
    // Only looked at the sign-in page, then "reported" negative amounts. The scorer would match
    // F06 on wording alone; the replay shows nothing differs with F06 on.
    const run = { trace: [{ step: 1, calls: [{ tool: 'browser_snapshot', input: {}, output: '' }, signIn] }] };
    const v = await verifyFinding({ run, finding: finding(1, 'Negative transfer amounts are accepted'), on: { bugProfile: 'F06' } });
    expect(v.reproduced).toBe(false);
    expect(v.firstDifference).toBeNull();
  });

  test('eval --verify adds verified recall to every run and to the summary', async () => {
    test.setTimeout(180_000);
    const outRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'bug-hunt-verify-'));
    const result = await runEval({ agent: 'functional', model: 'scripted', runs: 1, verify: true, outRoot });
    const s = result.runs[0].scores;
    expect(s.verified.bugIds).toEqual(s.foundBugIds); // every scripted find really reproduces
    expect(s.verified.unverified).toEqual([]);
    for (const d of s.verified.details) expect(typeof d.matchesOriginal).toBe('boolean');
    expect(result.summary.ci95.verifiedRecallPooled).toMatchObject({ k: s.found, n: s.bugsInScope });
    expect(fs.readFileSync(path.join(result.dir, 'summary.md'), 'utf8')).toContain('Verified recall: reproduced in a fresh browser');
  });
});
