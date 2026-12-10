// Statistics behind every Bug Hunt number (lib/bug-hunt/stats.js) and the intervals the eval
// summary reports. Reference values are textbook results, worked by hand or in R.
import { test, expect } from '@playwright/test';
/* eslint-disable @typescript-eslint/no-require-imports */
const { wilson, bootstrapMeanCI, binomTwoSided, pairedComparison, rng, betaSample } = require('../../lib/bug-hunt/stats');
const { aggregate } = require('../../lib/bug-hunt/scorer');
const { normalise } = require('../../lib/bug-hunt/replay');
/* eslint-enable @typescript-eslint/no-require-imports */

test.describe('Bug Hunt statistics', { tag: '@R39' }, () => {
  test('Wilson interval matches reference values, including at 0 and n', () => {
    // R: prop.test-free Wilson, z = 1.96. 5/10 -> [0.2366, 0.7634]; 0/10 -> [0, 0.2775]; 10/10 -> [0.7225, 1]
    expect(wilson(5, 10)).toMatchObject({ p: 0.5, lo: 0.2366, hi: 0.7634 });
    expect(wilson(0, 10)).toMatchObject({ p: 0, lo: 0, hi: 0.2775 });
    expect(wilson(10, 10)).toMatchObject({ p: 1, lo: 0.7225, hi: 1 });
    expect(wilson(0, 0).p).toBeNull();
  });

  test('bootstrap interval: seeded (same input, same answer), brackets the mean, no invented spread', () => {
    const xs = [0.2, 0.4, 0.4, 0.6, 0.8];
    const a = bootstrapMeanCI(xs);
    expect(bootstrapMeanCI(xs)).toEqual(a);
    expect(a.mean).toBe(0.48);
    expect(a.lo).toBeLessThan(0.48);
    expect(a.hi).toBeGreaterThan(0.48);
    expect(a.lo).toBeGreaterThanOrEqual(0.2);
    expect(bootstrapMeanCI([0.5, 0.5, 0.5])).toMatchObject({ mean: 0.5, lo: 0.5, hi: 0.5 });
    expect(bootstrapMeanCI([]).mean).toBeNull();
  });

  test('exact sign test', () => {
    expect(binomTwoSided(6, 6)).toBeCloseTo(0.03125, 10); // 2 * 0.5^6
    expect(binomTwoSided(0, 6)).toBeCloseTo(0.03125, 10);
    expect(binomTwoSided(3, 6)).toBe(1);
    expect(binomTwoSided(0, 0)).toBe(1);
    expect(binomTwoSided(1, 5)).toBeCloseTo(0.375, 10); // 2 * (1 + 5) / 32
  });

  test('paired comparison: a config that finds more of the same bugs wins, ties do not count', () => {
    const a = { F01: 1, F02: 1, F03: 1, F04: 1, F05: 1, F06: 1, F07: 0 };
    const b = { F01: 0, F02: 0, F03: 0, F04: 0, F05: 0, F06: 0, F07: 0 };
    const r = pairedComparison(a, b);
    expect(r).toMatchObject({ bugs: 7, aBetterOn: 6, bBetterOn: 0, ties: 1 });
    expect(r.signTestP).toBeCloseTo(0.0313, 4);
    expect(r.ci95[0]).toBeGreaterThan(0);
    const same = pairedComparison(a, a);
    expect(same).toMatchObject({ meanDifference: 0, signTestP: 1 });
  });

  test('Beta sampler has the right mean (Thompson sampling relies on it)', () => {
    const rand = rng(5);
    let s = 0;
    for (let i = 0; i < 20_000; i++) s += betaSample(3, 7, rand);
    expect(s / 20_000).toBeCloseTo(0.3, 2);
  });

  test('aggregate reports 95% intervals: mean recall, pooled recall, per bug, and verified recall when present', () => {
    const score = (found: string[], missed: string[], verifiedFound?: number) => ({
      recall: found.length / (found.length + missed.length), precision: 1, falsePositives: 0, costUsd: 0, costPerTrueBugUsd: null, wallSeconds: 1,
      bugsInScope: found.length + missed.length, found: found.length, foundBugIds: found, missedBugIds: missed, byCategory: {},
      ...(verifiedFound === undefined ? {} : { verified: { found: verifiedFound, recall: verifiedFound / (found.length + missed.length) } }),
    });
    const s = aggregate([score(['F01', 'F02'], ['F03', 'F04']), score(['F01'], ['F02', 'F03', 'F04'])]);
    expect(s.ci95.recallPooled).toMatchObject({ k: 3, n: 8 });
    expect(s.ci95.perBug.F01).toMatchObject({ k: 2, n: 2 });
    expect(s.ci95.perBug.F04).toMatchObject({ k: 0, n: 2 });
    expect(s.ci95.verifiedRecallMean).toBeUndefined();
    const v = aggregate([score(['F01', 'F02'], ['F03', 'F04'], 1), score(['F01'], ['F02', 'F03', 'F04'], 1)]);
    expect(v.ci95.verifiedRecallPooled).toMatchObject({ k: 2, n: 8 });
    expect(v.ci95.verifiedRecallMean.mean).toBe(0.25);
  });

  test('replay normalisation masks only what legitimately changes between runs', () => {
    const a = normalise('HTTP 201 {"id":"trf_1001","token":"9f8e7d6c5b4a39281706f5e4d3c2b1a0","createdAt":"2026-12-10T17:00:01.123Z"} at http://127.0.0.1:41234/bank/');
    const b = normalise('HTTP 201 {"id":"trf_1001","token":"0123456789abcdef0123456789abcdef","createdAt":"2026-12-11T09:59:59.999Z"} at http://127.0.0.1:50000/bank/');
    expect(a).toBe(b);
    // A real difference (status, amount, id) survives.
    expect(normalise('HTTP 201 {"amountCents":28}')).not.toBe(normalise('HTTP 201 {"amountCents":29}'));
    expect(normalise('HTTP 400')).not.toBe(normalise('HTTP 201'));
  });
});
