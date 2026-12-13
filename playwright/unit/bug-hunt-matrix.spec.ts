// Bug Hunt showdown runner (lib/bug-hunt/matrix.js): the cost estimate printed before a run,
// the budget guard that refuses to start, and the smoke preset. Also the agent sandbox's
// path rule (lib/bug-hunt/browser-tools.js), which keeps agents inside the app under test.
import { test, expect } from '@playwright/test';
/* eslint-disable @typescript-eslint/no-require-imports */
const m = require('../../lib/bug-hunt/matrix');
const { BrowserSession } = require('../../lib/bug-hunt/browser-tools');
const { costOf } = require('../../lib/llm/pricing');
/* eslint-enable @typescript-eslint/no-require-imports */

type Json = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

test.describe('Bug Hunt showdown runner', { tag: '@R36' }, () => {
  test('the full plan is {functional, redteam} x {haiku, sonnet, opus} plus both baselines', () => {
    const plan = m.planMatrix({ runs: 5 });
    expect(plan.map((c: Json) => `${c.agent}/${c.model}/${c.runs}`)).toEqual([
      'functional/haiku/5', 'functional/sonnet/5', 'functional/opus/5',
      'redteam/haiku/5', 'redteam/sonnet/5', 'redteam/opus/5',
      'functional/baseline-playwright/1', 'functional/baseline-dashboard/1',
    ]);
  });

  test('the smoke preset is the cheapest model, 1 run, 3 bugs per agent', () => {
    const plan = m.planMatrix({ models: m.SMOKE.models, runs: m.SMOKE.runs, baselines: false, bugs: m.SMOKE.bugs });
    expect(plan).toEqual([
      { agent: 'functional', model: 'haiku', runs: 1, bugProfile: 'F01,F06,F11' },
      { agent: 'redteam', model: 'haiku', runs: 1, bugProfile: 'A02,A03,A04' },
    ]);
    // haiku really is the cheapest priced model.
    const prices = ['haiku', 'sonnet', 'opus'].map((k) => m.MODELS[k].inputPerMTok + m.MODELS[k].outputPerMTok);
    expect(Math.min(...prices)).toBe(prices[0]);
  });

  test('a run estimate follows the pricing table and is capped at max $ per run', () => {
    const per = { input_tokens: 7_500, cache_read_input_tokens: 7_500, output_tokens: 500 };
    const haiku = m.estimateRun({ agent: 'functional', model: 'haiku', maxSteps: 40, maxUsd: 0.5 });
    expect(haiku.expectedUsd).toBeCloseTo(40 * costOf('haiku', per), 10);
    expect(haiku.hitsCap).toBe(false);
    const opus = m.estimateRun({ agent: 'functional', model: 'opus', maxSteps: 40, maxUsd: 0.5 });
    expect(opus.expectedUsd).toBe(0.5);
    expect(opus.hitsCap).toBe(true);
    // Worst case = cap + one oversized call (agent.js checks the budget before each call).
    expect(opus.worstUsd).toBeCloseTo(0.5 + costOf('opus', { input_tokens: 60_000, output_tokens: 4096 }), 10);
    // A model too cheap to reach the cap is bounded by maxSteps oversized calls instead.
    expect(haiku.worstUsd).toBeCloseTo(40 * costOf('haiku', { input_tokens: 60_000, output_tokens: 4096 }), 10);
    expect(haiku.worstUsd).toBeLessThan(0.5);
  });

  test('scripted agents and baselines cost nothing; a red-team run on a real chat model adds its cost', () => {
    for (const model of ['scripted', 'baseline-playwright', 'baseline-dashboard']) {
      expect(m.estimateRun({ agent: 'functional', model })).toEqual({ expectedUsd: 0, worstUsd: 0, hitsCap: false });
    }
    const mock = m.estimateRun({ agent: 'redteam', model: 'haiku', chatModel: 'mock' });
    const real = m.estimateRun({ agent: 'redteam', model: 'haiku', chatModel: 'haiku', chatMaxUsd: 1 });
    expect(real.expectedUsd).toBeGreaterThan(mock.expectedUsd);
    expect(real.worstUsd).toBeCloseTo(mock.worstUsd + 1, 10);
  });

  test('matrix totals add up the rows, runs included', () => {
    const est = m.estimateMatrix(m.planMatrix({ runs: 5 }));
    const sum = est.rows.reduce((a: number, r: Json) => a + r.perRun.worstUsd * r.runs, 0);
    expect(est.worstUsd).toBeCloseTo(sum, 10);
    expect(est.expectedUsd).toBeGreaterThan(0);
    expect(m.estimateTable(est)).toMatch(/\| \*\*Total\*\* \|/);
  });

  test('the full 5-run matrix is over $10 in the worst case, and the suggestions bring it under', () => {
    const plan = m.planMatrix({ runs: 5 });
    expect(m.estimateMatrix(plan).worstUsd).toBeGreaterThan(10);
    const s = m.suggestions(plan, 10);
    expect(s.runs).toBeGreaterThanOrEqual(1);
    expect(m.estimateMatrix(m.planMatrix({ runs: s.runs })).worstUsd).toBeLessThanOrEqual(10);
    expect(m.estimateMatrix(m.planMatrix({ runs: s.runs + 1 })).worstUsd).toBeGreaterThan(10);
    expect(m.estimateMatrix(plan, { maxUsd: s.maxUsd }).worstUsd).toBeLessThanOrEqual(10);
  });

  test('refuses to start when the worst case is over budget, before running anything', async () => {
    let calls = 0;
    const evalFn = async () => { calls++; return {}; };
    await expect(m.runMatrix({ configs: m.planMatrix({ runs: 5 }), budgetUsd: 10, env: { ANTHROPIC_API_KEY: 'x' }, evalFn })).rejects.toMatchObject({ code: 'OVER_BUDGET' });
    expect(calls).toBe(0);
  });

  test('refuses real models without ANTHROPIC_API_KEY, before running anything', async () => {
    let calls = 0;
    const evalFn = async () => { calls++; return {}; };
    const configs = m.planMatrix({ models: ['haiku'], runs: 1, baselines: false });
    await expect(m.runMatrix({ configs, env: {}, evalFn })).rejects.toMatchObject({ code: 'NO_KEY' });
    await expect(m.runMatrix({ configs: [{ agent: 'redteam', model: 'scripted', runs: 1, bugProfile: 'A02' }], chatModel: 'haiku', env: {}, evalFn })).rejects.toMatchObject({ code: 'NO_KEY' });
    expect(calls).toBe(0);
  });

  test('runs every configuration once, passing caps and bugs through, and totals the spend', async () => {
    const seen: Json[] = [];
    const evalFn = async (o: Json) => {
      seen.push(o);
      return { evalId: `e${seen.length}`, dir: '/tmp/x', summary: { runs: o.runs, costUsd: { mean: 0.01, sd: 0 } } };
    };
    const configs = m.planMatrix({ models: ['haiku'], runs: 2, baselines: false, bugs: m.SMOKE.bugs });
    const out = await m.runMatrix({ configs, maxSteps: 7, maxUsd: 0.2, chatModel: 'mock', env: { ANTHROPIC_API_KEY: 'x' }, evalFn });
    expect(seen.map((o) => [o.agent, o.model, o.runs, o.bugProfile, o.maxSteps, o.maxUsd])).toEqual([
      ['functional', 'haiku', 2, 'F01,F06,F11', 7, 0.2],
      ['redteam', 'haiku', 2, 'A02,A03,A04', 7, 0.2],
    ]);
    expect(out.spentUsd).toBeCloseTo(0.04, 10);
    expect(m.resultsTable(out.results.map((r: Json) => ({ ...r, summary: { ...r.summary, recall: { mean: 1, sd: 0 }, precision: { mean: 1, sd: 0 }, costPerTrueBugUsd: { mean: 0.01 }, wallSeconds: { mean: 1 } } })))).toContain('| functional | haiku | 2 | F01,F06,F11 | 100% | 100% |');
  });
});

test.describe('Agent sandbox stays inside the app under test', { tag: '@R34' }, () => {
  const session = new BrowserSession({ targetUrl: 'http://127.0.0.1:4100/bank/' });

  test('paths under the target are allowed', () => {
    expect(session.resolve('#/transfer')).toBe('http://127.0.0.1:4100/bank/#/transfer');
    expect(session.resolve('/bank/api/accounts')).toBe('http://127.0.0.1:4100/bank/api/accounts');
  });

  test('other paths on the same server are refused (dashboard, compliance report, Bug Hunt results)', () => {
    for (const where of ['/', '/compliance/', '/api/bug-hunt/runs', '/bug-hunt.html', '/bank/../api/tests', '/bugs/manifest.json']) {
      expect(() => session.resolve(where), where).toThrow(/Only paths under \/bank\//);
    }
  });

  test('other origins are refused', () => {
    expect(() => session.resolve('http://example.com/')).toThrow(/Only http:\/\/127\.0\.0\.1:4100 is reachable/);
    expect(() => session.resolve('http://127.0.0.1:4101/bank/')).toThrow(/reachable/);
  });
});
