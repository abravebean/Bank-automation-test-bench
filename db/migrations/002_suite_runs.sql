-- 002: results of whole Playwright Test runs (local or CI), one row per test.
-- Written by playwright/reporters/db-reporter.ts. Dashboard runs stay in test_runs.

CREATE TABLE suite_runs (
  id          UUID        PRIMARY KEY,
  source      TEXT        NOT NULL CHECK (source IN ('local', 'ci')),
  status      TEXT        NOT NULL CHECK (status IN ('passed', 'failed', 'timedout', 'interrupted')),
  started_at  TIMESTAMPTZ NOT NULL,
  duration_ms INTEGER     NOT NULL CHECK (duration_ms >= 0),
  commit_sha  TEXT,
  branch      TEXT,
  ci_job      TEXT,
  total       INTEGER     NOT NULL CHECK (total >= 0),
  passed      INTEGER     NOT NULL CHECK (passed >= 0),
  failed      INTEGER     NOT NULL CHECK (failed >= 0),
  flaky       INTEGER     NOT NULL CHECK (flaky >= 0),
  skipped     INTEGER     NOT NULL CHECK (skipped >= 0),
  -- The summary can never disagree with itself.
  CHECK (total = passed + failed + flaky + skipped)
);

CREATE INDEX idx_suite_runs_started ON suite_runs (started_at DESC);

CREATE TABLE test_results (
  id                   BIGSERIAL PRIMARY KEY,
  suite_run_id         UUID    NOT NULL REFERENCES suite_runs (id) ON DELETE CASCADE,
  -- Stable across runs: project + file + title path. Used for trends and flaky history.
  test_key             TEXT    NOT NULL,
  title                TEXT    NOT NULL,
  file                 TEXT    NOT NULL,
  project              TEXT    NOT NULL,
  tags                 TEXT[]  NOT NULL DEFAULT '{}',
  -- Final outcome after retries. 'flaky' = failed first, passed on a retry.
  outcome              TEXT    NOT NULL CHECK (outcome IN ('passed', 'failed', 'flaky', 'skipped')),
  attempts             INTEGER NOT NULL CHECK (attempts >= 0),
  -- Status of the first attempt, so a retry can never hide the initial failure.
  first_attempt_status TEXT    CHECK (first_attempt_status IN ('passed', 'failed', 'timedOut', 'skipped', 'interrupted')),
  duration_ms          INTEGER NOT NULL CHECK (duration_ms >= 0),
  error_message        TEXT,
  UNIQUE (suite_run_id, test_key)
);

CREATE INDEX idx_test_results_key ON test_results (test_key, suite_run_id);
