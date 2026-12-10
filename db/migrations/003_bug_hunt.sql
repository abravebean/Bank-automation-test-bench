-- 003: Ledgerline Bug Hunt benchmark runs. One row per agent (or baseline) run, scored
-- against bugs/manifest.json. Runs repeated for one configuration share an eval_id.

CREATE TABLE bug_hunt_runs (
  id               UUID          PRIMARY KEY,
  eval_id          UUID          NOT NULL,
  created_at       TIMESTAMPTZ   NOT NULL DEFAULT now(),
  agent            TEXT          NOT NULL CHECK (agent IN ('functional', 'redteam')),
  model            TEXT          NOT NULL,
  bug_profile      TEXT          NOT NULL,
  config           JSONB         NOT NULL,
  stop_reason      TEXT          NOT NULL,
  steps            INTEGER       NOT NULL CHECK (steps >= 0),
  cost_usd         NUMERIC(12,6) NOT NULL CHECK (cost_usd >= 0),
  wall_ms          INTEGER       NOT NULL CHECK (wall_ms >= 0),
  bugs_in_scope    INTEGER       NOT NULL CHECK (bugs_in_scope >= 0),
  true_positives   INTEGER       NOT NULL CHECK (true_positives >= 0),
  false_positives  INTEGER       NOT NULL CHECK (false_positives >= 0),
  duplicates       INTEGER       NOT NULL CHECK (duplicates >= 0),
  recall           NUMERIC(6,4)  NOT NULL CHECK (recall BETWEEN 0 AND 1),
  precision        NUMERIC(6,4)  NOT NULL CHECK (precision BETWEEN 0 AND 1),
  found_bug_ids    TEXT[]        NOT NULL,
  findings         JSONB         NOT NULL,
  scores           JSONB         NOT NULL,
  trace            JSONB         NOT NULL,
  -- A run can't find more bugs than were in scope.
  CHECK (true_positives <= bugs_in_scope)
);

CREATE INDEX idx_bug_hunt_runs_eval ON bug_hunt_runs (eval_id);
CREATE INDEX idx_bug_hunt_runs_created ON bug_hunt_runs (created_at DESC);
