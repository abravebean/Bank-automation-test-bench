# Implementation Roadmap

Derived from [ENGINEERING_AUDIT.md](ENGINEERING_AUDIT.md). One coherent unit per change; each unit lists what "done" means. Status is tracked in [IMPLEMENTATION_PROGRESS.md](IMPLEMENTATION_PROGRESS.md).

Principles: reuse `Bank` (domain) / `router.js` (HTTP) / `playwright/support/bank.ts` (helpers) / the compliance reporter; no new runtime dependency unless a unit says so; every unit adds tests tagged with a requirement ID.

## P0 — Critical bugs, data integrity, security

### P0-1 Ledgerline hardening — **DONE**
- **Objective:** Fix A-01, A-02, A-03, A-04.
- **Acceptance:** Invalid opening balances rejected with 400 and nothing created; sessions end at 15 min idle / 8 h absolute; constant-time hash compare; non-text memo rejected before money moves. All existing tests still pass.
- **Files:** `lib/demo-bank/bank.js`, `playwright/unit/demo-bank.spec.ts`, `playwright/bank/bank-api.spec.ts`, `compliance/requirements.json`
- **Risks:** Session expiry could break long UI tests (none exceed 15 minutes).
- **Testing:** unit (boundaries with injectable clock), API (test hook), full CI set with retries off.

## P1 — High-value platform improvements (recommended order)

### P1-1 Migrations + regression results in PostgreSQL (A-10, A-09) — **DONE**
- **Objective:** Every CI/local Playwright run is stored per test, so dashboards use real regression data.
- **Acceptance:** `schema_migrations` table; `001_initial.sql` equals today's schema (existing DBs upgrade without loss); `002_test_results.sql` adds `run_id`, `project`, `outcome`, `attempts`, `tags`, `commit_sha`; `db-reporter.ts` writes results only when `DATABASE_URL` is set and never fails a run; R7/R8 extended to cover reporter rows.
- **Files:** `db/migrations/*`, `lib/db.js`, `playwright/reporters/db-reporter.ts`, `playwright.config.ts`, `playwright/api/run-history.spec.ts`
- **Dependencies:** none. **Risks:** two writers to one table; keep dashboard runs and reporter runs distinguishable by `source`.

### P1-2 Dashboard run safety and headers (A-05, A-06, A-07) — **DONE**
- **Acceptance:** one run at a time, others queue, full queue → 429 + Retry-After; security headers present on `/` and `/bank`; no `X-Powered-By`; cookie `Secure` when `COOKIE_SECURE=true` or trusted proxy says HTTPS.
- **Files:** `server.js`, `lib/demo-bank/router.js`, `playwright/api/dashboard-api.spec.ts`, `playwright/bank/bank-api.spec.ts`

### P1-3 Honest quality gate (A-12, A-08)
- **Acceptance:** CI fails when a financial test (`bank`, `bdd-bank`, `unit`) only passed on retry; flaky count in the job summary; Selenium tests executed headless in CI against built-in Ledgerline.
- **Files:** `.github/workflows/playwright.yml`, `playwright.config.ts`

### P1-4 MFA for Ledgerline (A-13, closes R16)
- **Acceptance:** valid / invalid / expired / reused code, lockout after 5 bad codes, resend rate limit, session not issued until MFA passes, recovery code flow; deterministic codes from test hooks only; UI step + a11y check.
- **Files:** `lib/demo-bank/bank.js`, `router.js`, `public/bank/*`, new tests, `requirements.json` (R16 + new IDs)

## P2 — Advanced automation and banking coverage

| ID | Unit | Notes |
|---|---|---|
| P2-1 | Transaction filtering, sorting, pagination, date range, CSV statement | API + UI; boundary tests on page size and dates |
| P2-2 | Recipients (add/edit/remove/duplicate/IDOR) | prerequisite for bill pay |
| P2-3 | Bill pay (create, schedule, cancel, duplicate prevention, limits) | reuses transfer idempotency + daily limit |
| P2-4 | Profile + password change | re-auth required; invalidates other sessions |
| P2-5 | Per-IP login throttle (A-17) + map pruning (A-18) | |
| P2-6 | Load profiles (A-16) | smoke in PR, others scheduled/manual |
| P2-7 | Visual regression | `toHaveScreenshot`, Chromium baselines, `--update-snapshots` documented |
| P2-8 | Seeded API fuzzing | no library; seed in failure message |
| P2-9 | Test impact map + script | full regression always available |
| P2-10 | Mutation testing on `bank.js` (Stryker) | manual/scheduled only |
| P2-11 | WCAG 2.2 tags + manual checklist (A-21) | |
| P2-12 | Flaky window + quarantine flag (A-11) | quarantined tests still reported |

## P3 — Dashboard and UX
- Command center views built on P1-1 data: executive overview, trends, slowest/most-failing, flaky history, browser comparison.
- Lightweight defects table: deterministic fingerprint = hash(test id + error class + first stack frame + normalized message); statuses New → Closed / False positive.
- Requirements matrix view (reuses compliance reporter output).
- Docs: ARCHITECTURE, TESTING_GUIDE, CONTRIBUTING, FEATURE_MATRIX; fix README drift (A-20).

## P4 — Optional AI (only after P1–P3)
- Off by default, behind `AI_ENABLED=true`; batch failure summaries only, cached by input hash, hard monthly budget, redaction reusing the compliance reporter's redaction. Deterministic template summary is the default. Generated tests are proposals that need human approval. Recommendation: defer; it adds little to a QA portfolio compared with P1–P3.
