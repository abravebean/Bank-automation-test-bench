// PostgreSQL run history.
// Optional: with no database configured, every function is a safe no-op and the
// dashboard works exactly as before. Recording a run must never break a test run.
//
// Configure with either DATABASE_URL (local, Docker Compose, CI) or the standard
// PGHOST / PGPORT / PGDATABASE / PGUSER / PGPASSWORD variables (AWS: the password
// comes from Secrets Manager). DB_SSL=true requires a verified TLS connection.
const fs = require('fs');
const path = require('path');

const DATABASE_URL = process.env.DATABASE_URL;
const MIGRATIONS_DIR = path.join(__dirname, '..', 'db', 'migrations');
// Any fixed number: a PostgreSQL advisory lock so two processes (the server and the
// results reporter) starting together can't apply the same migration twice.
const MIGRATION_LOCK_KEY = 4_206_011;
const CONFIGURED = Boolean(DATABASE_URL || process.env.PGHOST);
let pool = null;

function isEnabled() {
  return Boolean(pool);
}

async function init() {
  if (!CONFIGURED) return false;
  const { Pool } = require('pg');
  const candidate = new Pool({
    // Without a connection string, node-postgres reads the PG* environment variables.
    ...(DATABASE_URL ? { connectionString: DATABASE_URL } : {}),
    // Verified TLS: the server certificate must chain to a trusted CA (the Docker image
    // adds Amazon's RDS bundle via NODE_EXTRA_CA_CERTS).
    ...(process.env.DB_SSL === 'true' ? { ssl: { rejectUnauthorized: true } } : {}),
    max: 5,
  });
  // An idle connection can fail at any time (database restart, network drop). Without a
  // listener, node-postgres re-throws that as an uncaught error and the server exits.
  candidate.on('error', (err) => console.error('PostgreSQL connection error (run history continues):', err.message));
  try {
    await migrate(candidate);
  } catch (err) {
    await candidate.end().catch(() => {});
    throw err; // pool stays null, so run history stays disabled
  }
  pool = candidate;
  return true;
}

/** db/migrations/NNN_name.sql, in version order. */
function listMigrations() {
  return fs
    .readdirSync(MIGRATIONS_DIR)
    .filter((f) => /^\d{3}_[\w-]+\.sql$/.test(f))
    .sort()
    .map((name) => ({ version: name.slice(0, 3), name, sql: fs.readFileSync(path.join(MIGRATIONS_DIR, name), 'utf8') }));
}

/**
 * Applies every migration not yet recorded in schema_migrations, each in its own
 * transaction: a failing migration rolls back completely and stops the rest.
 * Returns the names of the migrations applied by this call.
 */
async function migrate(target = pool) {
  const client = await target.connect();
  try {
    await client.query('SELECT pg_advisory_lock($1)', [MIGRATION_LOCK_KEY]);
    await client.query(
      `CREATE TABLE IF NOT EXISTS schema_migrations (
         version    TEXT        PRIMARY KEY,
         name       TEXT        NOT NULL,
         applied_at TIMESTAMPTZ NOT NULL DEFAULT now()
       )`
    );
    const { rows } = await client.query('SELECT version FROM schema_migrations');
    const done = new Set(rows.map((r) => r.version));
    const applied = [];
    for (const m of listMigrations()) {
      if (done.has(m.version)) continue;
      await client.query('BEGIN');
      try {
        await client.query(m.sql);
        await client.query('INSERT INTO schema_migrations (version, name) VALUES ($1, $2)', [m.version, m.name]);
        await client.query('COMMIT');
      } catch (err) {
        await client.query('ROLLBACK');
        throw new Error(`Migration ${m.name} failed: ${err.message}`);
      }
      applied.push(m.name);
    }
    return applied;
  } finally {
    await client.query('SELECT pg_advisory_unlock($1)', [MIGRATION_LOCK_KEY]).catch(() => {});
    client.release();
  }
}

async function ping() {
  if (!pool) return 'disabled';
  try {
    await pool.query('SELECT 1');
    return 'up';
  } catch {
    return 'down';
  }
}

// Parameterized query ($1, $2...) so test names and messages can never inject SQL.
async function recordRun({ name, engine, passed, message, durationMs }) {
  if (!pool) return null;
  const { rows } = await pool.query(
    `INSERT INTO test_runs (test_name, engine, passed, message, duration_ms)
     VALUES ($1, $2, $3, $4, $5)
     RETURNING id`,
    [name, engine, passed, message, durationMs]
  );
  return rows[0].id;
}

async function listRuns({ limit = 20, testName } = {}) {
  const params = [limit];
  let where = '';
  if (testName) {
    params.push(testName);
    where = 'WHERE test_name = $2';
  }
  const { rows } = await pool.query(
    `SELECT id, test_name, engine, passed, message, duration_ms, started_at
       FROM test_runs ${where}
      ORDER BY started_at DESC, id DESC
      LIMIT $1`,
    params
  );
  return rows.map(toApi);
}

// Per-test quality metrics computed in SQL: pass rate, average duration,
// and a flaky flag for tests that have both passed and failed recently.
async function getStats() {
  const { rows } = await pool.query(
    `SELECT test_name,
            engine,
            COUNT(*)::int                                   AS total_runs,
            COUNT(*) FILTER (WHERE passed)::int             AS passed_runs,
            ROUND(AVG(duration_ms))::int                    AS avg_duration_ms,
            MAX(started_at)                                 AS last_run_at
       FROM test_runs
      GROUP BY test_name, engine
      ORDER BY test_name`
  );
  return rows.map((r) => {
    const passRate = r.total_runs ? r.passed_runs / r.total_runs : 0;
    return {
      name: r.test_name,
      engine: r.engine,
      totalRuns: r.total_runs,
      passedRuns: r.passed_runs,
      passRate: Math.round(passRate * 1000) / 1000,
      avgDurationMs: r.avg_duration_ms,
      lastRunAt: r.last_run_at.toISOString(),
      flaky: r.passed_runs > 0 && r.passed_runs < r.total_runs,
    };
  });
}

function toApi(r) {
  return {
    id: r.id,
    name: r.test_name,
    engine: r.engine,
    passed: r.passed,
    message: r.message,
    durationMs: r.duration_ms,
    startedAt: r.started_at.toISOString(),
  };
}

// ---------------------------------------------------------------- suite runs (Playwright Test results)

const OUTCOMES = ['passed', 'failed', 'flaky', 'skipped'];

/**
 * Saves one Playwright Test run and all of its results in a single transaction,
 * so the dashboard never sees a run with only some of its tests.
 * Summary counts are computed here from the results, never trusted from the caller.
 */
async function recordSuiteRun(run, results) {
  if (!pool) return null;
  const counts = Object.fromEntries(OUTCOMES.map((o) => [o, results.filter((r) => r.outcome === o).length]));
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query(
      `INSERT INTO suite_runs (id, source, status, started_at, duration_ms, commit_sha, branch, ci_job,
                               total, passed, failed, flaky, skipped)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)`,
      [run.id, run.source, run.status, run.startedAt, run.durationMs, run.commitSha ?? null, run.branch ?? null, run.ciJob ?? null,
        results.length, counts.passed, counts.failed, counts.flaky, counts.skipped]
    );
    // One multi-row INSERT per batch instead of one round trip per test.
    const COLS = 11;
    for (let i = 0; i < results.length; i += 500) {
      const batch = results.slice(i, i + 500);
      const values = [];
      const params = [];
      batch.forEach((r, j) => {
        values.push(`(${Array.from({ length: COLS }, (_, k) => `$${j * COLS + k + 1}`).join(', ')})`);
        params.push(run.id, r.testKey, r.title, r.file, r.project, r.tags ?? [], r.outcome, r.attempts, r.firstAttemptStatus ?? null, r.durationMs, r.errorMessage ?? null);
      });
      await client.query(
        `INSERT INTO test_results (suite_run_id, test_key, title, file, project, tags, outcome, attempts, first_attempt_status, duration_ms, error_message)
         VALUES ${values.join(', ')}`,
        params
      );
    }
    await client.query('COMMIT');
    return run.id;
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

function toSuiteRunApi(r) {
  return {
    id: r.id,
    source: r.source,
    status: r.status,
    startedAt: r.started_at.toISOString(),
    durationMs: r.duration_ms,
    commitSha: r.commit_sha,
    branch: r.branch,
    ciJob: r.ci_job,
    total: r.total,
    passed: r.passed,
    failed: r.failed,
    flaky: r.flaky,
    skipped: r.skipped,
  };
}

async function listSuiteRuns({ limit = 20 } = {}) {
  const { rows } = await pool.query('SELECT * FROM suite_runs ORDER BY started_at DESC, id LIMIT $1', [limit]);
  return rows.map(toSuiteRunApi);
}

/** One run with every result, or null if there is no such run. */
async function getSuiteRun(id) {
  const { rows } = await pool.query('SELECT * FROM suite_runs WHERE id = $1', [id]);
  if (!rows.length) return null;
  const results = await pool.query(
    `SELECT test_key, title, file, project, tags, outcome, attempts, first_attempt_status, duration_ms, error_message
       FROM test_results WHERE suite_run_id = $1 ORDER BY project, file, title`,
    [id]
  );
  return {
    ...toSuiteRunApi(rows[0]),
    results: results.rows.map((r) => ({
      testKey: r.test_key,
      title: r.title,
      file: r.file,
      project: r.project,
      tags: r.tags,
      outcome: r.outcome,
      attempts: r.attempts,
      firstAttemptStatus: r.first_attempt_status,
      durationMs: r.duration_ms,
      errorMessage: r.error_message,
    })),
  };
}

// ---------------------------------------------------------------- Bug Hunt benchmark runs

/** Saves one scored Bug Hunt run (see lib/bug-hunt/eval.js). Returns its id, or null with no database. */
async function recordBugHuntRun(r) {
  if (!pool) return null;
  const s = r.scores;
  await pool.query(
    `INSERT INTO bug_hunt_runs (id, eval_id, agent, model, bug_profile, config, stop_reason, steps, cost_usd, wall_ms,
                                bugs_in_scope, true_positives, false_positives, duplicates, recall, precision,
                                found_bug_ids, findings, scores, trace)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20)`,
    [r.id, r.evalId, r.agent, r.model, r.bugProfile, JSON.stringify(r.config), r.stopReason, r.steps, s.costUsd, r.wallMs,
      s.bugsInScope, s.truePositives, s.falsePositives, s.duplicates, s.recall, s.precision,
      s.foundBugIds, JSON.stringify(r.findings), JSON.stringify(s), JSON.stringify(r.trace ?? [])]
  );
  return r.id;
}

function toBugHuntApi(r, { full = false } = {}) {
  return {
    id: r.id,
    evalId: r.eval_id,
    createdAt: r.created_at.toISOString(),
    agent: r.agent,
    model: r.model,
    bugProfile: r.bug_profile,
    stopReason: r.stop_reason,
    steps: r.steps,
    costUsd: Number(r.cost_usd),
    wallMs: r.wall_ms,
    bugsInScope: r.bugs_in_scope,
    truePositives: r.true_positives,
    falsePositives: r.false_positives,
    duplicates: r.duplicates,
    recall: Number(r.recall),
    precision: Number(r.precision),
    foundBugIds: r.found_bug_ids,
    ...(full ? { config: r.config, findings: r.findings, scores: r.scores, trace: r.trace } : {}),
  };
}

async function listBugHuntRuns({ limit = 200 } = {}) {
  const { rows } = await pool.query(
    `SELECT id, eval_id, created_at, agent, model, bug_profile, stop_reason, steps, cost_usd, wall_ms, bugs_in_scope,
            true_positives, false_positives, duplicates, recall, precision, found_bug_ids
       FROM bug_hunt_runs ORDER BY created_at DESC, id LIMIT $1`,
    [limit]
  );
  return rows.map((r) => toBugHuntApi(r));
}

async function getBugHuntRun(id) {
  const { rows } = await pool.query('SELECT * FROM bug_hunt_runs WHERE id = $1', [id]);
  return rows.length ? toBugHuntApi(rows[0], { full: true }) : null;
}

async function close() {
  if (pool) await pool.end();
  pool = null;
}

module.exports = {
  init, isEnabled, ping, migrate, listMigrations, recordRun, listRuns, getStats,
  recordSuiteRun, listSuiteRuns, getSuiteRun,
  recordBugHuntRun, listBugHuntRuns, getBugHuntRun, close,
};
