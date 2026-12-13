// Playwright Test results in PostgreSQL: migrations, the suite_runs/test_results tables
// written by playwright/reporters/db-reporter.ts, and the API that reads them.
// Every assertion compares the API with a direct SQL read (the system of record).
// Skipped automatically when DATABASE_URL is not set.
import { test, expect } from '@playwright/test';
import { randomUUID } from 'crypto';
import { Pool } from 'pg';
import { suiteRunDetailSchema, suiteRunListSchema } from './schemas';
import { expectToMatchSchema } from '../support/schema';

// eslint-disable-next-line @typescript-eslint/no-require-imports
const db = require('../../lib/db');
const { DATABASE_URL } = process.env;

/**
 * A pool for a scratch database. DROP DATABASE ... WITH (FORCE) can terminate a connection
 * that pool.end() is still closing; the 'error' listener keeps that from surfacing as an
 * uncaught error in whichever test happens to be running.
 */
function scratchPool(url: string): Pool {
  const pool = new Pool({ connectionString: url });
  pool.on('error', () => {});
  return pool;
}

/** A throwaway database on the same server, for migration tests that need a clean slate. */
async function withScratchDatabase(fn: (url: string) => Promise<void>): Promise<void> {
  const admin = new Pool({ connectionString: DATABASE_URL });
  const name = `testbench_scratch_${randomUUID().replace(/-/g, '').slice(0, 12)}`;
  await admin.query(`CREATE DATABASE ${name}`);
  const url = new URL(DATABASE_URL!);
  url.pathname = `/${name}`;
  try {
    await fn(url.toString());
  } finally {
    await admin.query(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
    await admin.end();
  }
}

function result(over: Partial<Record<string, unknown>> = {}) {
  return {
    testKey: `api › seeded.spec.ts › ${randomUUID()}`,
    title: 'seeded',
    file: 'seeded.spec.ts',
    project: 'api',
    tags: ['@R25'],
    outcome: 'passed',
    attempts: 1,
    firstAttemptStatus: 'passed',
    durationMs: 100,
    errorMessage: null,
    ...over,
  };
}

function suiteRun(over: Partial<Record<string, unknown>> = {}) {
  return { id: randomUUID(), source: 'local', status: 'failed', startedAt: new Date(), durationMs: 5000, branch: 'seed', ...over };
}

test.describe('Schema migrations', { tag: '@R26' }, () => {
  test.skip(!DATABASE_URL, 'DATABASE_URL is not set');

  test('a new database gets every migration once, even when two processes start together', async () => {
    await withScratchDatabase(async (url) => {
      const a = scratchPool(url);
      const b = scratchPool(url);
      try {
        const [first, second] = await Promise.all([db.migrate(a), db.migrate(b)]);
        const all = db.listMigrations().map((m: { name: string }) => m.name);
        // The advisory lock serializes them: one applies everything, the other finds nothing to do.
        expect([...first, ...second].sort()).toEqual(all);
        const { rows } = await a.query('SELECT version FROM schema_migrations ORDER BY version');
        expect(rows.map((r) => r.version)).toEqual(all.map((n: string) => n.slice(0, 3)));
        expect(await db.migrate(a)).toEqual([]); // a third run is a no-op
      } finally {
        await a.end();
        await b.end();
      }
    });
  });

  test('a database created before migrations keeps its run history', async () => {
    await withScratchDatabase(async (url) => {
      const pool = scratchPool(url);
      try {
        // The pre-migration schema (old db/schema.sql) with one existing row.
        await pool.query(`CREATE TABLE test_runs (id SERIAL PRIMARY KEY, test_name TEXT NOT NULL,
          engine TEXT NOT NULL CHECK (engine IN ('selenium', 'playwright')), passed BOOLEAN NOT NULL,
          message TEXT NOT NULL, duration_ms INTEGER NOT NULL CHECK (duration_ms >= 0),
          started_at TIMESTAMPTZ NOT NULL DEFAULT now())`);
        await pool.query(`INSERT INTO test_runs (test_name, engine, passed, message, duration_ms) VALUES ('legacy', 'selenium', true, 'ok', 10)`);
        await db.migrate(pool);
        const { rows } = await pool.query('SELECT test_name FROM test_runs');
        expect(rows).toEqual([{ test_name: 'legacy' }]);
        const tables = await pool.query(`SELECT to_regclass('suite_runs') AS s, to_regclass('test_results') AS t`);
        expect(tables.rows[0]).toEqual({ s: 'suite_runs', t: 'test_results' });
      } finally {
        await pool.end();
      }
    });
  });
});

test.describe('Suite runs: API vs. PostgreSQL', { tag: ['@R8', '@R25'] }, () => {
  test.skip(!DATABASE_URL, 'DATABASE_URL is not set');
  // In order, in one worker: the list test compares the newest rows with SQL, so no
  // other test in this block may insert between its API call and its query.
  test.describe.configure({ mode: 'default' });

  let pool: Pool;
  const created: string[] = [];

  test.beforeAll(async () => {
    pool = new Pool({ connectionString: DATABASE_URL });
    await db.init();
  });

  test.afterAll(async () => {
    if (!pool) return;
    if (created.length) await pool.query('DELETE FROM suite_runs WHERE id = ANY($1::uuid[])', [created]);
    await pool.end();
    await db.close();
  });

  async function seed(runOver = {}, rows = [result()]) {
    const run = suiteRun(runOver);
    created.push(run.id as string);
    await db.recordSuiteRun(run, rows);
    return run;
  }

  test('summary counts are computed from the results and match a SQL count', async ({ request }) => {
    const run = await seed({}, [
      result(),
      result(),
      result({ outcome: 'failed', firstAttemptStatus: 'failed', attempts: 3, errorMessage: 'expected 201, got 500' }),
      result({ outcome: 'flaky', firstAttemptStatus: 'timedOut', attempts: 2 }),
      result({ outcome: 'skipped', firstAttemptStatus: 'skipped', durationMs: 0 }),
    ]);
    const res = await request.get(`/api/suite-runs/${run.id}`);
    expect(res.status()).toBe(200);
    const body = await res.json();
    expectToMatchSchema(body, suiteRunDetailSchema);
    expect(body).toMatchObject({ total: 5, passed: 2, failed: 1, flaky: 1, skipped: 1 });

    const { rows } = await pool.query(
      'SELECT outcome, COUNT(*)::int AS n FROM test_results WHERE suite_run_id = $1 GROUP BY outcome ORDER BY outcome',
      [run.id]
    );
    expect(rows).toEqual([
      { outcome: 'failed', n: 1 },
      { outcome: 'flaky', n: 1 },
      { outcome: 'passed', n: 2 },
      { outcome: 'skipped', n: 1 },
    ]);
    expect(body.results).toHaveLength(5);
  });

  test('a test that passed on retry keeps its first failed attempt', async ({ request }) => {
    const flaky = result({ outcome: 'flaky', firstAttemptStatus: 'failed', attempts: 2 });
    const run = await seed({}, [flaky]);
    const body = await (await request.get(`/api/suite-runs/${run.id}`)).json();
    expect(body.flaky).toBe(1);
    expect(body.passed).toBe(0); // never counted as a plain pass
    expect(body.results[0]).toMatchObject({ outcome: 'flaky', firstAttemptStatus: 'failed', attempts: 2 });
  });

  test('a run is saved completely or not at all', async () => {
    const run = suiteRun();
    // The second row breaks the outcome CHECK constraint, so the whole transaction must roll back.
    await expect(db.recordSuiteRun(run, [result(), result({ outcome: 'bogus' })])).rejects.toThrow();
    const { rows } = await pool.query('SELECT COUNT(*)::int AS n FROM suite_runs WHERE id = $1', [run.id]);
    expect(rows[0].n).toBe(0);
  });

  test('the list is newest first and matches the database', async ({ request }) => {
    const older = await seed({ startedAt: new Date(Date.now() - 60_000) });
    const newer = await seed({ startedAt: new Date(Date.now() + 60_000) });
    const res = await request.get('/api/suite-runs?limit=100');
    expect(res.status()).toBe(200);
    const list = await res.json();
    expectToMatchSchema(list, suiteRunListSchema);
    const ids = list.map((r: { id: string }) => r.id);
    expect(ids.indexOf(newer.id)).toBeLessThan(ids.indexOf(older.id));
    const { rows } = await pool.query('SELECT id FROM suite_runs ORDER BY started_at DESC, id LIMIT 100');
    expect(ids).toEqual(rows.map((r) => r.id));
  });

  for (const [query, why] of [
    ['limit=0', 'below range'],
    ['limit=101', 'above range'],
    ['limit=abc', 'not a number'],
    ["limit=1;DROP TABLE suite_runs", 'SQL injection attempt'],
  ]) {
    test(`GET /api/suite-runs?${query} is a 400 (${why})`, async ({ request }) => {
      expect((await request.get(`/api/suite-runs?${query}`)).status()).toBe(400);
    });
  }

  test('a malformed id is 400 and an unknown id is 404', async ({ request }) => {
    expect((await request.get("/api/suite-runs/1' OR '1'='1")).status()).toBe(400);
    expect((await request.get(`/api/suite-runs/${randomUUID()}`)).status()).toBe(404);
    const { rows } = await pool.query(`SELECT to_regclass('suite_runs') AS t`);
    expect(rows[0].t).toBe('suite_runs');
  });
});
