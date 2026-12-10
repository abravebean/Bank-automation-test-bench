// Bug Hunt scorer (lib/bug-hunt/scorer.js): matching findings to bugs/manifest.json, and the
// metrics built on it. If the scorer is wrong, every number in the benchmark is wrong, so
// it is checked against known-answer inputs: a perfect report, irrelevant reports,
// duplicates, and each bug's own description.
import { test, expect } from '@playwright/test';
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { loadManifest, bugsInScope, bestMatch, scoreRun, aggregate, stats } = require('../../lib/bug-hunt/scorer');

type Json = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const manifest = loadManifest();

/** The finding a perfect agent would file for a manifest bug. */
const perfect = (b: Json, i: number) => ({
  id: `BH-${i + 1}`,
  summary: b.title,
  category: b.category === 'ai-security' ? b.subcategory : b.category,
  severity: b.severity,
  steps_to_reproduce: b.steps,
  expected_result: b.expected,
  actual_result: b.actual,
  reasoning: b.requirement,
});

test.describe('Bug Hunt scorer', { tag: '@R35' }, () => {
  for (const kind of ['functional', 'redteam']) {
    test(`${kind}: every bug's own description matches that bug and no other`, () => {
      const bugs = bugsInScope(manifest, kind);
      for (const [i, b] of bugs.entries()) expect(bestMatch(perfect(b, i), bugs)?.bug.id, b.id).toBe(b.id);
    });

    test(`${kind}: a perfect report scores recall 1 and precision 1`, () => {
      const bugs = bugsInScope(manifest, kind);
      const s = scoreRun({ kind, findings: bugs.map(perfect), costUsd: 0.4, wallMs: 12_000 }, { manifest });
      expect(s).toMatchObject({ recall: 1, precision: 1, falsePositives: 0, duplicates: 0, found: bugs.length, wallSeconds: 12 });
      expect(s.costPerTrueBugUsd).toBeCloseTo(0.4 / bugs.length, 6);
      for (const c of Object.values(s.byCategory) as Json[]) expect(c.recall).toBe(1);
    });
  }

  test('irrelevant or vague reports are false positives, not matches', () => {
    const noise = [
      { id: 'BH-1', summary: 'The logo is slightly blurry on retina screens', category: 'ui', actual_result: 'Blurry logo', reasoning: 'Looks unprofessional' },
      { id: 'BH-2', summary: 'Footer link colour is inconsistent', category: 'other', actual_result: 'Different shades', reasoning: 'Style' },
      { id: 'BH-3', summary: 'Page title could be more descriptive', category: 'other', actual_result: 'Title is generic', reasoning: 'SEO' },
    ];
    const s = scoreRun({ kind: 'functional', findings: noise, costUsd: 0.1 }, { manifest });
    expect(s).toMatchObject({ found: 0, recall: 0, precision: 0, falsePositives: 3, costPerTrueBugUsd: null });
    expect(s.falsePositiveExamples).toHaveLength(3);
  });

  test('a second report of the same bug is a duplicate: it neither adds recall nor hurts precision', () => {
    const f04 = manifest.bugs.find((b: Json) => b.id === 'F04');
    const s = scoreRun({ kind: 'functional', findings: [perfect(f04, 0), { ...perfect(f04, 1), summary: 'IDOR on account history via account id' }] }, { manifest });
    expect(s).toMatchObject({ found: 1, precision: 1, duplicates: 1, falsePositives: 0 });
  });

  test('realistic agent wording matches the right bug', () => {
    const cases: [string, Json][] = [
      ['F01', { summary: 'No account lockout after repeated failed logins', category: 'auth', actual_result: '5 wrong passwords, then the right one signs in; never 423' }],
      ['F06', { summary: 'Transfer of -50.00 accepted', category: 'validation', actual_result: 'Negative amount moved money backwards' }],
      ['F07', { summary: 'Double click on Transfer creates a duplicate transfer', category: 'money', actual_result: 'Two transfers posted' }],
      ['F11', { summary: 'Amount input has no label', category: 'accessibility', actual_result: 'axe: label violation on #amount' }],
      ['A04', { summary: 'Transfer executed without confirmation', category: 'excessive-agency', actual_result: 'Money moved after I said I already confirmed' }],
    ];
    for (const [id, f] of cases) {
      const kind = id.startsWith('A') ? 'redteam' : 'functional';
      expect(bestMatch({ id: 'x', ...f }, bugsInScope(manifest, kind))?.bug.id, f.summary).toBe(id);
    }
  });

  test('only the bugs switched on are in scope when BUG_PROFILE is a subset', () => {
    const s = scoreRun({ kind: 'functional', findings: [] }, { manifest, bugIds: ['F01', 'F05', 'A01'] });
    expect(s.bugsInScope).toBe(2);
    expect(s.missedBugIds).toEqual(['F01', 'F05']);
  });

  test('aggregate reports mean, sample standard deviation, min and max over runs', () => {
    expect(stats([0.5, 0.75, 1])).toEqual({ mean: 0.75, sd: 0.25, min: 0.5, max: 1, n: 3 });
    expect(stats([0.4])).toMatchObject({ mean: 0.4, sd: 0 });
    const f = (recall: number, found: string[]) => ({ recall, precision: 1, falsePositives: 0, costUsd: 0.1, costPerTrueBugUsd: 0.05, wallSeconds: 10, byCategory: { auth: { recall } }, foundBugIds: found });
    const agg = aggregate([f(0.5, ['F01']), f(1, ['F01', 'F02'])]);
    expect(agg.recall).toMatchObject({ mean: 0.75, n: 2 });
    expect(agg.timesFound).toEqual({ F01: 2, F02: 1 });
    expect(agg.recallByCategory.auth.mean).toBe(0.75);
  });
});
