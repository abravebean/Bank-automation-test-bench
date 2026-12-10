// /api/bug-hunt: the data behind the dashboard's Bug Hunt tab. Reads the committed reference
// results in docs/bug-hunt/results (plus PostgreSQL and bug-hunt-runs/ when present).
import { test, expect } from '@playwright/test';

type Json = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

test.describe('Bug Hunt results API', { tag: '@R36' }, () => {
  let list: Json;
  test.beforeAll(async ({ request }) => {
    const res = await request.get('/api/bug-hunt/runs');
    expect(res.status()).toBe(200);
    list = await res.json();
  });

  test('lists scored runs with the numbers the leaderboard needs', () => {
    expect(['database', 'disk']).toContain(list.source);
    expect(list.runs.length).toBeGreaterThan(0);
    for (const r of list.runs) {
      expect(r.id).toMatch(/^[0-9a-f-]{36}$/);
      expect(['functional', 'redteam']).toContain(r.agent);
      expect(typeof r.model).toBe('string');
      for (const k of ['recall', 'costUsd', 'wallMs', 'truePositives', 'falsePositives', 'bugsInScope']) expect(typeof r[k], k).toBe('number');
      expect(Array.isArray(r.foundBugIds)).toBe(true);
    }
  });

  test('includes the committed reference runs: scripted agents and both baselines', () => {
    const configs = new Set(list.runs.map((r: Json) => `${r.agent}/${r.model}`));
    for (const c of ['functional/scripted', 'redteam/scripted', 'functional/baseline-playwright', 'functional/baseline-dashboard']) expect(configs, c).toContain(c);
  });

  test('sends the bug catalogue for the matrix: all 20 bugs, ids and categories', () => {
    expect(list.bugs).toHaveLength(20);
    expect(list.bugs[0]).toEqual(expect.objectContaining({ id: 'F01', title: expect.any(String), category: 'auth' }));
    expect(list.bugs.find((b: Json) => b.id === 'A03').category).toBe('system-prompt-leak');
  });

  test('one run comes back with findings, scores and the step trace for replay', async ({ request }) => {
    const pick = list.runs.find((r: Json) => r.model === 'scripted' && r.agent === 'functional');
    const res = await request.get(`/api/bug-hunt/runs/${pick.id}`);
    expect(res.status()).toBe(200);
    const run = await res.json();
    expect(run.id).toBe(pick.id);
    expect(run.trace.length).toBeGreaterThan(0);
    expect(run.trace[0]).toEqual(expect.objectContaining({ step: 1 }));
    expect(run.scores.recall).toBe(pick.recall);
    expect(run.findings.length).toBe(pick.truePositives + pick.falsePositives + pick.duplicates);
    expect(run).not.toHaveProperty('runDir'); // no server paths in responses
  });

  test('rejects ids that are not UUIDs and 404s unknown runs', async ({ request }) => {
    expect((await request.get('/api/bug-hunt/runs/..%2f..%2fbugs')).status()).toBe(400);
    expect((await request.get('/api/bug-hunt/runs/00000000-0000-4000-8000-000000000000')).status()).toBe(404);
    expect((await request.get('/api/bug-hunt/runs/00000000-0000-4000-8000-000000000000/shots/..%2fx.png')).status()).toBe(400);
  });
});
