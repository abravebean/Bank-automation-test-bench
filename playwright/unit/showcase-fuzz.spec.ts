// The showcase's blind differential fuzzer (lib/showcase/fuzz.js): it must never report a
// difference between two correct banks, must find planted bugs without being told which,
// and the regression test it writes must pass on a correct bank and fail on the mutant.
import { test, expect, type APIRequestContext } from '@playwright/test';
import ts from 'typescript';
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { fuzz, compare, genCase, rng } = require('../../lib/showcase/fuzz');
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { startBank } = require('../../lib/showcase/sandbox');

test.describe.configure({ mode: 'parallel' });

test('two clean banks never disagree (no false positives)', { tag: '@R38' }, async () => {
  test.setTimeout(60_000);
  const r = rng(20261211);
  for (let i = 0; i < 25; i++) expect(await compare('off', genCase(r))).toBeNull();
});

/** Runs the generated spec's single test body against `profile`; resolves to its error, or null. */
async function runGenerated(code: string, profile: string, playwright: { request: { newContext: (o: object) => Promise<APIRequestContext> } }) {
  const js = ts.transpileModule(code, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  let body: ((f: object) => Promise<void>) | undefined;
  const fakeTest = Object.assign((_name: string, fn: (f: object) => Promise<void>) => (body = fn), { info: () => ({ project: { use: { baseURL } } }) });
  const bank = await startBank(profile);
  const baseURL = bank.origin;
  const contexts: APIRequestContext[] = [];
  const pw = { request: { newContext: async (o: object) => { const c = await playwright.request.newContext(o); contexts.push(c); return c; } } };
  try {
    new Function('require', 'exports', js)(() => ({ test: fakeTest, expect }), {});
    const request = await pw.request.newContext({ baseURL });
    await body!({ request, playwright: pw });
    return null;
  } catch (err) {
    return err as Error;
  } finally {
    await Promise.all(contexts.map((c) => c.dispose()));
    await bank.close();
  }
}

for (const [bug, seed] of [['F05', 1], ['F07', 1], ['F01', 3], ['F09', 1], ['A06', 2]] as const) {
  test(`finds ${bug} blind, shrinks it, and writes a regression test that only fails on the mutant`, { tag: '@R38' }, async ({ playwright }) => {
    test.setTimeout(90_000);
    const events: { type: string }[] = [];
    const r = await fuzz({ profile: bug, seed, emit: (e: { type: string }) => events.push(e) });
    expect(r.found).toBe(true);
    expect(r.ops.length).toBeLessThanOrEqual(3);
    expect(events.filter((e) => e.type === 'case').length).toBe(r.cases);
    expect(await runGenerated(r.test, 'off', playwright), 'passes on the clean bank').toBeNull();
    expect(await runGenerated(r.test, bug, playwright), 'fails on the mutant').not.toBeNull();
  });
}

test('the same seed replays the same hunt', { tag: '@R38' }, async () => {
  test.setTimeout(60_000);
  const a = await fuzz({ profile: 'F06', seed: 77 });
  const b = await fuzz({ profile: 'F06', seed: 77 });
  expect(b.cases).toBe(a.cases);
  expect(b.ops).toEqual(a.ops);
  expect(b.test).toBe(a.test);
});
