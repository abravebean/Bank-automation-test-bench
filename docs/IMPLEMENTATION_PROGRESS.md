# Implementation Progress

Resume here. Plan: [IMPLEMENTATION_ROADMAP.md](IMPLEMENTATION_ROADMAP.md) · Findings: [ENGINEERING_AUDIT.md](ENGINEERING_AUDIT.md)

## Status

| Unit | Status |
|---|---|
| Phase 1 audit | Done (2026-12-03) |
| Phase 2 roadmap | Done (2026-12-03) |
| P0-1 Ledgerline hardening (A-01..A-04) | Done (2026-12-03) |
| **P1-1 Migrations + regression results in PostgreSQL** | **Next** |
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

## Known limitations
- API contract change: `POST /bank/api/transfers` with a non-string `memo` now returns 400 (was accepted and stored as `[object Object]`). `POST /bank/api/test/customers` rejects non-integer balances with 400.

## Continuation point
Start P1-1: create `db/migrations/001_initial.sql` from the current `db/schema.sql`, add the migration runner to `lib/db.js init()`, then `002_test_results.sql` and `playwright/reporters/db-reporter.ts`. Run `npm run db:up` and the `api` project with `DATABASE_URL` set to exercise the 10 skipped tests.
