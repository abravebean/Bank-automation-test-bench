# Implementation Progress

Resume here. Plan: [IMPLEMENTATION_ROADMAP.md](IMPLEMENTATION_ROADMAP.md) · Findings: [ENGINEERING_AUDIT.md](ENGINEERING_AUDIT.md)

## Status

| Unit | Status |
|---|---|
| Phase 1 audit | Done (2026-12-03) |
| Phase 2 roadmap | Done (2026-12-03) |
| P0-1 Ledgerline hardening (A-01..A-04) | Done (2026-12-03) |
| P1-1 Migrations + regression results in PostgreSQL (A-09, A-10, A-23) | Done (2026-12-03) |
| P1-2 Dashboard run safety and headers (A-05, A-06, A-07) | Done (2026-12-03) |
| **P1-3 Honest quality gate (flaky = fail for financial tests; Selenium in CI)** | **Next** |
| Everything else | Not started |

## P0-1 Ledgerline hardening

**Changed files**
- `lib/demo-bank/bank.js`: opening-balance validation (`assertCents`), session expiry (`RULES.sessionIdleMinutes = 15`, `RULES.sessionMaxHours = 8`), constant-time hash compare (`sameHash`), memo type check (`RULES.maxMemoLength = 80`)
- `playwright/unit/demo-bank.spec.ts`: 11 new tests (R21, R23, R17)
- `playwright/bank/bank-api.spec.ts`: 1 new test for the customer test hook (R21)
- `compliance/requirements.json`, `TEST_PLAN.md`: R23 now covers session expiry

**Tests executed** (local, Chrome via `PLAYWRIGHT_CHROMIUM_PATH`, video off, retries 0)
- `npm run typecheck`: pass
- Projects `unit, api, a11y, dashboard, bdd-recorder, bank, bdd-bank`: **133 passed, 10 skipped, 0 failed** (baseline before changes: 121 passed, 10 skipped)
- `npm run test:postman`: 55 assertions, 0 failed

**Not executed in this session:** PostgreSQL run-history tests (no database), `chromium/firefox/webkit` specs, Selenium tests, CDK tests, Docker job. CI on push will cover all but Selenium (see A-08).

## P1-1 Migrations + regression results in PostgreSQL

**Changed files**
- `db/schema.sql` → `db/migrations/001_initial.sql` (same SQL, `IF NOT EXISTS`, so existing databases adopt it unchanged)
- `db/migrations/002_suite_runs.sql` (new): `suite_runs` (CHECK `total = passed + failed + flaky + skipped`), `test_results` (`first_attempt_status`, unique per run + test key)
- `lib/db.js`: migration runner (`schema_migrations`, one transaction per migration, advisory lock), `recordSuiteRun` (one transaction, counts derived from rows, batched INSERT), `listSuiteRuns`, `getSuiteRun`, pool `error` listener (A-23)
- `playwright/reporters/db-reporter.ts` (new), registered in `playwright.config.ts`
- `server.js`: `GET /api/suite-runs`, `GET /api/suite-runs/:id`
- `docker-compose.yml`: no longer mounts the schema; the app migrates
- Tests: `playwright/api/suite-runs.spec.ts` (11), `playwright/unit/db-reporter.spec.ts` (6), schemas in `playwright/api/schemas.ts`
- `compliance/requirements.json`, `TEST_PLAN.md`: R25 (run results stored, first attempt kept), R26 (versioned migrations)
- `README.md`: Run History section and project tree

**Tests executed** (local PostgreSQL 16, Chrome via `PLAYWRIGHT_CHROMIUM_PATH`, video off, retries 0)
- `npm run typecheck`: pass
- Projects `unit, api, a11y, dashboard, bdd-recorder, bank, bdd-bank` with `DATABASE_URL`: **160 passed, 0 skipped, 0 failed**
- Reporter end to end: that run produced 1 `suite_runs` row (160/160) and 160 `test_results` rows; per-project counts match the run (unit 66, api 33, bank 36, bdd-bank 8, dashboard 8, bdd-recorder 6, a11y 3)
- Migration tests under load: `--repeat-each=50 --workers=4` → 100/100 (was 28/30 before the A-23 fix)
- Database unreachable: run still passes, reporter logs one line. No `DATABASE_URL`: reporter does nothing.

**Note for local runs:** passing `--reporter=…` on the command line replaces the configured reporters, so nothing is saved. Run without it, or add `--reporter=line,./playwright/reporters/db-reporter.ts`.

## P1-2 Dashboard run safety and headers

**Changed files**
- `lib/run-queue.js` (new): `RunQueue` (max concurrent, bounded FIFO queue, abort while waiting) and `withRunSlot` (429 + `Retry-After` before streaming; "Queued" log line while waiting)
- `server.js`: queue around `POST /api/tests/:name/run`, `run-all` (one slot) and `POST /api/recordings/:name/run`; `runs` in `/api/health`; `x-powered-by` off; baseline security headers; `TRUST_PROXY`
- `lib/demo-bank/router.js`: strict CSP on `/bank`, `Cache-Control: no-store` on `/bank/api`, `cookieSecure` option (`COOKIE_SECURE=true`)
- `playwright.config.ts`: test server queues up to 20 (several files request runs at once)
- Tests: `unit/run-queue.spec.ts` (7), `unit/bank-cookie.spec.ts` (4), `api/security-headers.spec.ts` (7), `api/dashboard-api.spec.ts` (+1); health schema
- `compliance/requirements.json`, `TEST_PLAN.md`: R27 (run queue), R28 (headers); R23 now covers the Secure flag

**Tests executed** (local PostgreSQL 16, Chrome, video off, retries 0)
- `npm run typecheck`: pass
- All 7 CI projects with `DATABASE_URL`: **179 passed, 0 failed, 0 skipped**
- New tests that share server state, `--repeat-each=5`: 105/105

**New environment variables:** `MAX_CONCURRENT_RUNS`, `MAX_QUEUED_RUNS`, `TRUST_PROXY`, `COOKIE_SECURE` (all optional; defaults keep today's behaviour apart from the queue).

## Known limitations
- CI: only the `api` job has PostgreSQL, so only its run is stored. The `e2e` job (cross-browser) is not stored until it gets a database or results are merged (P3).
- API contract change: `POST /bank/api/transfers` with a non-string `memo` now returns 400 (was accepted and stored as `[object Object]`). `POST /bank/api/test/customers` rejects non-integer balances with 400.

## Continuation point
Start P1-3 (A-12, A-08): in `.github/workflows/playwright.yml`, fail the build when a test in `unit`, `bank` or `bdd-bank` only passed on retry (Playwright `failOnFlakyTests` for those projects, or a step that reads the compliance summary), write the flaky count to `$GITHUB_STEP_SUMMARY`, and add a step that runs the Selenium tests in `tests/` headless against the built-in Ledgerline.
