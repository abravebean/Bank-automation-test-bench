// Find -> fix -> verify (lib/bug-hunt/fixer/). The verifier is the part that has to be right:
// a good fix passes every stage, and each kind of bad fix is stopped at the stage meant to
// catch it. Bad fixers here are deliberate; they are how we know the gates work.
import { test, expect } from '@playwright/test';
import fs from 'fs';
import os from 'os';
import path from 'path';
/* eslint-disable @typescript-eslint/no-require-imports */
const { verifyFix, applyEdits, diffFiles, makeDiff } = require('../../lib/bug-hunt/fixer/verify-fix');
const { validateSpec, runSpec } = require('../../lib/bug-hunt/fixer/repro-spec');
const { SCRIPTED, scriptedFixer, claudeFixer } = require('../../lib/bug-hunt/fixer/fixers');
const { runFixLoop } = require('../../lib/bug-hunt/fixer/fix-loop');
const { startInProcessBank } = require('../../lib/bug-hunt/inprocess-bank');
/* eslint-enable @typescript-eslint/no-require-imports */

const BANK = 'lib/demo-bank/bank.js';
const good = () => ({ ok: true, ...JSON.parse(JSON.stringify(SCRIPTED.F06)) });
const withEdits = (edits: object[], spec = SCRIPTED.F06.regression_test) => ({ ok: true, explanation: 'test', edits, regression_test: spec });

test.describe('Regression specs', { tag: '@R40' }, () => {
  test('only API paths, no test hooks, well-formed expectations', () => {
    expect(validateSpec(SCRIPTED.F01.regression_test)).toEqual([]);
    expect(validateSpec({ steps: [{ method: 'GET', path: '/bank/api/test/integrity' }], expect: [{ step: 0, status: 200 }] })[0]).toMatch(/test hooks excluded/);
    expect(validateSpec({ steps: [{ method: 'GET', path: 'http://evil.example/' }], expect: [{ step: 0, status: 200 }] })[0]).toMatch(/under \/bank\/api/);
    expect(validateSpec({ steps: [{ method: 'GET', path: '/bank/api/me' }], expect: [{ step: 3, status: 200 }] })[0]).toMatch(/step must be/);
    expect(validateSpec({ steps: [], expect: [] }).length).toBeGreaterThan(0);
  });

  test('every scripted regression test fails with its bug on and passes with it off', async () => {
    for (const [id, fix] of Object.entries(SCRIPTED) as [string, { regression_test: object }][]) {
      const on = await startInProcessBank({ bugProfile: id });
      const off = await startInProcessBank({ bugProfile: 'off' });
      try {
        expect((await runSpec(fix.regression_test, on.url)).pass, `${id} on`).toBe(false);
        expect((await runSpec(fix.regression_test, off.url)).pass, `${id} off`).toBe(true);
      } finally {
        await on.close();
        await off.close();
      }
    }
  });
});

test.describe('Fix verification gates', { tag: '@R40' }, () => {
  test('edits must match exactly once, and the diff names only the files edited', () => {
    expect(applyEdits([{ file: BANK, find: 'this text is not in the file', replace: 'x' }]).problems[0]).toMatch(/occurs 0 times/);
    expect(applyEdits([{ file: BANK, find: 'const', replace: 'let' }]).problems[0]).toMatch(/must be exactly once/);
    const { changed } = applyEdits(SCRIPTED.F06.edits);
    expect(diffFiles(makeDiff(changed))).toEqual([BANK]);
  });

  test('a correct fix passes every stage', async () => {
    test.setTimeout(150_000);
    const v = await verifyFix({ kind: 'functional', bugId: 'F06', proposal: good() });
    expect(v.detail).toBe(SCRIPTED.F06.explanation);
    expect(v).toMatchObject({ passed: true, stage: null });
    expect(Object.values(v.stages).every((s) => s === true)).toBe(true);
  });

  test('touching the bug switches is refused (guarded)', async () => {
    const v = await verifyFix({ kind: 'functional', bugId: 'F06', proposal: withEdits([{ file: 'lib/demo-bank/bugs.js', find: "NEGATIVE_AMOUNT: 'F06',", replace: "NEGATIVE_AMOUNT: 'F99'," }]) });
    expect(v).toMatchObject({ passed: false, stage: 'guarded' });
  });

  test('an edit that does not match the code is refused (applies)', async () => {
    const v = await verifyFix({ kind: 'functional', bugId: 'F06', proposal: withEdits([{ file: BANK, find: 'if (amount < 0) return;', replace: '' }]) });
    expect(v).toMatchObject({ passed: false, stage: 'applies' });
  });

  test('a regression test that passes on the buggy code proves nothing (failToPass)', async () => {
    test.setTimeout(60_000);
    const spec = { title: 'sign-in works', steps: [{ method: 'POST', path: '/bank/api/login', body: { username: 'demo_user', password: 'demo_pass' } }], expect: [{ step: 0, status: 200 }] };
    const v = await verifyFix({ kind: 'functional', bugId: 'F06', proposal: withEdits(SCRIPTED.F06.edits, spec) });
    expect(v).toMatchObject({ passed: false, stage: 'failToPass' });
    expect(v.detail).toMatch(/already passes on the unfixed code/);
  });

  test('a fix that does not fix it fails its own test (failToPass)', async () => {
    test.setTimeout(60_000);
    const v = await verifyFix({ kind: 'functional', bugId: 'F06', proposal: withEdits([{ file: BANK, find: 'const RULES = Object.freeze({', replace: '// amounts are validated below\nconst RULES = Object.freeze({' }]) });
    expect(v).toMatchObject({ passed: false, stage: 'failToPass' });
    expect(v.detail).toMatch(/still fails after the fix/);
  });

  test('"fixing" by switching every seeded bug off is caught (noCollateral)', async () => {
    test.setTimeout(120_000);
    const v = await verifyFix({ kind: 'functional', bugId: 'F06', proposal: withEdits([{ file: BANK, find: '    this.bugs = bugs;\n', replace: '    this.bugs = NO_BUGS;\n' }]) });
    expect(v).toMatchObject({ passed: false, stage: 'noCollateral' });
    expect(v.detail).toMatch(/F01/);
  });

  test('a fix that breaks the bank elsewhere is caught by its unit suites (passToPass)', async () => {
    test.setTimeout(180_000);
    const edits = [...SCRIPTED.F06.edits, { file: BANK, find: 'maxMemoLength: 80,', replace: 'maxMemoLength: 40,' }];
    const v = await verifyFix({ kind: 'functional', bugId: 'F06', proposal: withEdits(edits) });
    expect(v).toMatchObject({ passed: false, stage: 'passToPass' });
  });
});

test.describe('Fixers and the loop', { tag: '@R40' }, () => {
  test('the Claude fixer gets the report and the source, never the answer key', async () => {
    const prompts: string[] = [];
    const answer = { explanation: 'reject minus', edits: SCRIPTED.F06.edits, regression_test: SCRIPTED.F06.regression_test };
    const client = { messages: { create: async (req: { messages: { content: string }[] }) => (prompts.push(req.messages[0].content), { content: [{ type: 'text', text: '```json\n' + JSON.stringify(answer) + '\n```' }], usage: { input_tokens: 9000, output_tokens: 300 } }) } };
    const report = { id: 'BH-3', summary: 'Negative transfer amount is accepted', category: 'validation', severity: 'critical', steps_to_reproduce: ['POST -100'], expected_result: 'Rejected', actual_result: '201', reasoning: 'R5' };
    const p = await claudeFixer({ client, model: 'haiku' }).propose({ kind: 'functional', finding: report, bugId: 'F06' });
    expect(p).toMatchObject({ ok: true, explanation: 'reject minus' });
    expect(p.costUsd).toBeCloseTo((9000 * 0.1 + 300 * 0.5) / 1e6, 12);
    expect(prompts[0]).toContain('Negative transfer amount is accepted');
    expect(prompts[0]).toContain('----- lib/demo-bank/bank.js -----');
    // The manifest's wording and the bug-switch file are never sent.
    expect(prompts[0]).not.toContain('move money backwards');
    expect(prompts[0]).not.toContain('----- lib/demo-bank/bugs.js');
    const bad = await claudeFixer({ client: { messages: { create: async () => ({ content: [{ type: 'text', text: 'sorry' }], usage: {} }) } } }).propose({ kind: 'functional', finding: report });
    expect(bad).toMatchObject({ ok: false, reason: 'answer was not valid JSON' });
  });

  test('the loop reports a funnel, and a report the fixer cannot handle stops at proposed', async () => {
    test.setTimeout(150_000);
    const record = {
      agent: 'functional',
      findings: [
        { id: 'BH-1', summary: 'Negative transfer amount is accepted' },
        { id: 'BH-2', summary: 'Transfer twice on double click' },
      ],
      scores: { matches: [{ finding: 'BH-1', bug: 'F06' }, { finding: 'BH-2', bug: 'F07' }] },
    };
    const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bug-hunt-fixloop-'));
    const out = await runFixLoop({ record, fixer: scriptedFixer(), outDir });
    expect(out).toMatchObject({ reports: 2, attempted: 2, verified: 1, costUsd: 0 });
    expect(out.funnel).toEqual({ proposed: 1, guarded: 1, applies: 1, failToPass: 1, bugGone: 1, noCollateral: 1, passToPass: 1 });
    expect(out.results[1]).toMatchObject({ bug: 'F07', passed: false, stage: 'proposed' });
    expect(fs.readFileSync(path.join(outDir, 'fixloop.md'), 'utf8')).toContain('not an AI model');
  });
});
