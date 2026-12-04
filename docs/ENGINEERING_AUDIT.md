# Engineering Audit

Audit date: 2026-12-03 · Commit audited: `main` (shallow clone) · Scope: whole repository except `infra/` internals (reviewed at workflow level only).

## How this audit was done

- Read the implementation, not just the README: `server.js`, `lib/` (demo bank, db, recorder), `db/schema.sql`, `playwright.config.ts`, both workflows, `compliance/requirements.json`, the test projects and the TEST_PLAN.
- Ran the CI test set locally (`unit, api, a11y, dashboard, bdd-recorder, bank, bdd-bank`) with retries off: **121 passed, 10 skipped** (the 10 skips are the PostgreSQL run-history tests; no database in the audit environment). Newman collections: **37 + 18 assertions, 0 failed**.
- Probed the domain code directly with a small script to confirm suspected defects before listing them (results quoted in each finding).
- Not run here: the cross-browser `chromium/firefox/webkit` projects, the Selenium tests in `tests/`, the CDK tests, and the Docker job. Findings about those are marked **(not executed)**.

## Summary

| | |
|---|---|
| Works well | Integer-cents money model, injectable clock, per-test isolated customers, idempotency keys, 20-way concurrent transfer test, ledger reconciliation invariant, compliance reporter (SHA-256 evidence, credential redaction, flaky = "Passed on retry"), POM, BDD, Newman, axe a11y, CDK with infra tests, manual-only OIDC deploy |
| Confirmed defects | Invalid opening balances corrupt ledger totals (A-01); sessions never expire (A-02) |
| Biggest gaps | Run history only sees dashboard-triggered runs, so no real regression data for a command center (A-09); no schema migrations (A-10); Selenium suite never runs in CI (A-08); MFA gap R16 (A-13) |
| Not a problem | Concurrency safety: transfers are synchronous in a single Node event loop, so debit+credit are atomic by construction, and the 20-parallel-request test proves it. No locking work is needed. |

## Findings

Priority: P0 critical · P1 high · P2 medium · P3 low. Complexity: S (< ½ day) · M (1–2 days) · L (3+ days).

### A-01 Opening balances are not validated — **P0 · S · FIXED**
- **Component:** `Bank.createCustomer` (reached via `POST /bank/api/test/customers`)
- **Current:** `checkingCents`/`savingsCents` used as-is.
- **Issue:** Probe results: `10.5` → balance `10.5`; `-500` → negative balance; `"999"` (string) → `totalHoldingsCents()` returned `"3072510.5999500000NaN500000"` (string concatenation) and `ledgerMismatches()` reported 2 accounts. The domain function that guards the "money is never created or destroyed" invariant (R21) accepted values that break it.
- **Solution:** Require safe integers from 0 to `maxAmountCents`; 400 with `field` otherwise.
- **Files:** `lib/demo-bank/bank.js`, `playwright/unit/demo-bank.spec.ts`, `playwright/bank/bank-api.spec.ts`
- **Benefit:** The integrity invariant holds for every input path, not only the transfer path.

### A-02 Sessions never expire — **P0 · S · FIXED**
- **Component:** `Bank.login` / `customerForSession`
- **Current:** `sessions` map of token → username, no timestamps.
- **Issue:** Probe: a token issued on 2026-01-01 was still valid on 2027-01-01. A stolen or forgotten session never ends unless the user signs out. OWASP A07.
- **Solution:** Store `createdAt`/`lastSeenAt`; expire after 15 min idle or 8 h absolute (`RULES.sessionIdleMinutes`, `RULES.sessionMaxHours`); delete expired tokens on lookup. Uses the existing injectable clock, so it is tested without waiting.
- **Files:** `lib/demo-bank/bank.js`, `playwright/unit/demo-bank.spec.ts`, `compliance/requirements.json` (R23 wording)
- **Benefit:** Closes a real auth weakness; R23 now covers expiry.

### A-03 Password hash compared with `===` — **P0 (low effort) · S · FIXED**
- **Component:** `Bank.login`
- **Issue:** String comparison can short-circuit; constant-time comparison is the standard. Practical risk is small (scrypt output), but it is a one-line fix.
- **Solution:** `crypto.timingSafeEqual` on the decoded hashes.
- **Files:** `lib/demo-bank/bank.js`

### A-04 Transfer memo is not type-checked — **P1 · S · FIXED**
- **Component:** `Bank.transfer`
- **Issue:** Probe: `memo: { evil: 1 }` was stored as `"[object Object]"`. Not exploitable (the UI renders with `textContent`), but it is unvalidated input on a financial record.
- **Solution:** 400 `Memo must be text` before any money moves; length limit moved to `RULES.maxMemoLength`.
- **Files:** `lib/demo-bank/bank.js`, `playwright/unit/demo-bank.spec.ts`

### A-05 Dashboard run endpoints are open and unthrottled — **P1 · S · FIXED (P1-2)**
- **Component:** `server.js` `POST /api/tests/:name/run`, `POST /api/tests/run-all`
- **Current:** Recorder routes are `localOnly`; run routes are not. Nothing stops two `run-all` requests at once.
- **Issue:** Each run launches a real browser. Concurrent `run-all` calls start unbounded browsers (resource exhaustion). On AWS the CDK CIDR allowlist mitigates outside access, but the process itself has no guard.
- **Solution (as built):** one run at a time with a short FIFO queue (`lib/run-queue.js`); a full queue answers 429 with `Retry-After`. A plain 409 was rejected during implementation: two people (or two test files) clicking Run at the same moment would get an error instead of a result. Covers single runs, Run all (one slot for the whole suite) and saved recordings. Limits: `MAX_CONCURRENT_RUNS` (default 1), `MAX_QUEUED_RUNS` (default 3). Queue state is in `/api/health`.
- **Files:** `server.js`, `playwright/api/dashboard-api.spec.ts`
- **Benefit:** Predictable resource use; also a prerequisite for a reliable "active runs" metric.

### A-06 No security headers; `X-Powered-By` exposed — **P1 · S · FIXED (P1-2)**
- **Component:** `server.js`
- **Solution:** `app.disable('x-powered-by')` plus a ~10-line middleware for `X-Content-Type-Options`, `Referrer-Policy`, `X-Frame-Options`/`frame-ancestors`, and a CSP for `/bank`. Avoid adding `helmet` for five headers.
- **Files:** `server.js`, new API test asserting headers

### A-07 Session cookie `Secure` flag depends on `req.secure` without `trust proxy` — **P1 · S · FIXED (P1-2)**
- **Component:** `lib/demo-bank/router.js` login
- **Issue:** Behind a TLS-terminating proxy, `req.secure` is false, so the cookie is never `Secure`. Only matters if deployed with HTTPS.
- **Solution:** `app.set('trust proxy', …)` from an env var (default off), or `COOKIE_SECURE=true` override.

### A-08 Selenium tests never run in CI — **P1 · M (not executed)**
- **Component:** `tests/*.test.js` (Selenium engine), `.github/workflows/playwright.yml`
- **Current:** CI only asserts that Selenium tests are *listed* by `/api/tests`; it runs a Playwright-engine test through the dashboard. No chromedriver step.
- **Issue:** The README presents Selenium as a supported engine, but nothing proves the Selenium tests still pass. This is "documented but not verified".
- **Solution:** One CI step that runs the Selenium tests headless via the existing dashboard API (`run-all`) against the built-in Ledgerline, using `setup-chrome`/`browser-actions` or the runner's preinstalled Chrome + `chromedriver` package.

### A-09 Run history only records dashboard clicks — **P1 · M · FIXED (P1-1)**
- **Component:** `lib/db.js`, `db/schema.sql`, CI
- **Current:** `test_runs` is written only by `runTestStreaming` in `server.js`. The Playwright regression (≈130 tests in CI) is never stored.
- **Issue:** Any "command center" built on this table would show a handful of manual runs, not regression health. The brief requires metrics from actual execution data, so this is the foundation for Phase 3.
- **Solution:** A small custom Playwright reporter (same pattern as the compliance reporter) that writes each result through `lib/db.js` with `run_id`, `project`, `outcome` (passed/failed/flaky/skipped), `attempts`, `requirement tags`, `commit`. No-op without `DATABASE_URL`.
- **Files:** `playwright/reporters/db-reporter.ts` (new), `lib/db.js`, migration (see A-10), `playwright.config.ts`

### A-10 No migrations — **P1 · S · FIXED (P1-1)**
- **Component:** `db/schema.sql` applied with `CREATE TABLE IF NOT EXISTS` at every start
- **Issue:** Adding a column (A-09) would silently do nothing on an existing database.
- **Solution:** `db/migrations/NNN_name.sql` + a `schema_migrations` table, applied in order inside a transaction by `db.init()`. ~40 lines, no new dependency. `001` = current schema, so existing databases upgrade cleanly.

### A-11 Flaky detection never decays — **P2 · S**
- **Component:** `db.getStats`
- **Issue:** A test is "flaky" forever once it has ever both passed and failed, and retry information is not used.
- **Solution:** Window to the last N runs (default 20) and count "passed on retry" outcomes once A-09 stores them.

### A-12 CI retries can turn a first failure into a green check — **P1 · S**
- **Component:** `playwright.config.ts` (`retries: 2` in CI)
- **Current:** The compliance report correctly shows "Passed on retry", but the job exits 0.
- **Issue:** The brief: a retry must not convert a genuine failure into a passing quality gate without recording it. It is recorded in the report but not in the gate.
- **Solution:** Keep retries (useful diagnostics) but set `failOnFlakyTests: true` for the `bank`/`bdd-bank`/`unit` projects' run, or add a step that fails when the summary lists flaky financial tests. Write the flaky count to `$GITHUB_STEP_SUMMARY` either way.

### A-13 MFA not implemented (R16 known gap) — **P1 · M**
- **Component:** Ledgerline auth, TEST_PLAN §2, requirement R16
- **Solution:** Optional MFA step on login for customers flagged `mfa: true`; 6-digit code from a deterministic test-only generator (HMAC of a per-customer seed + time step, exposed only via test hooks). Covers valid / invalid / expired / reused / max attempts / rate limiting with the injectable clock.

### A-14 Bank state is in memory — **P3 · decision, not a defect**
- **Issue:** The brief asks to "verify API responses against database records" for banking flows. Ledgerline has no database; restart resets state.
- **Recommendation:** Keep it in memory. It is what makes tests deterministic, parallel-safe and zero-setup, and the ledger invariant endpoint already plays the role of the system of record. Moving to Postgres would be a large rewrite with little test value. SQL-vs-API reconciliation already exists for run history (R8).

### A-15 Missing banking features — **P2 · L**
- Bill pay, external recipients, transaction filtering/pagination/date range/statement download, profile and password change. None exist today. Build on `Bank` (domain) + `router.js` (HTTP) + existing helpers; one feature per change.

### A-16 Performance profiles — **P2 · S**
- **Current:** `performance.spec.ts` uses fixed sequential + 20 concurrent requests against dashboard routes.
- **Solution:** `PERF_PROFILE=smoke|normal|elevated|stress|custom` (5/25/100/250/N) in the existing spec, add bank endpoints, report p50/p90/p95/p99/RPS/error rate as attachments. Only `smoke` in PR CI; others on schedule/manual. No k6/JMeter.

### A-17 Lockout is per username only — **P2 · S**
- **Issue:** Anyone can lock out a known user (denial of service), and credential stuffing across many usernames from one client is not throttled.
- **Solution:** Keep per-username lockout (it hides username existence) and add a per-IP sliding-window limit on `/bank/api/login`. Document the trade-off.

### A-18 Unbounded in-memory maps — **P3 · S**
- `idempotency`, `loginAttempts` and (before A-02) `sessions` only grow. Fine for a demo; add TTL pruning with the session sweep.

### A-19 No visual regression, mutation, test impact analysis, or fuzzing — **P2 · M each**
- Visual: Playwright `toHaveScreenshot` (no new dependency), Chromium-only baselines for 4 bank screens × 2 viewports.
- Mutation: Stryker scoped to `lib/demo-bank/bank.js` only, run manually/scheduled (it is slow). One dev dependency.
- Test impact: a JSON map from source globs to Playwright projects/tags + a script that reads `git diff --name-only`; unknown paths fall back to full regression.
- Fuzz: seeded generator (no library) for transfer/login payloads; seed printed on failure.

### A-20 Documentation drift — **P3 · S**
- README keywords list `cucumber`/`newman`; BDD actually uses `playwright-bdd` (Newman is correct). The Java badge refers to a separate repository (`ledgerline-api-tests`) that this audit could not verify. TEST_PLAN says "Load testing beyond 20 concurrent requests" is out of scope; update when A-16 lands. a11y checks use WCAG 2.1 tags; add `wcag22aa` (A-21).

### A-21 Accessibility checks target WCAG 2.1 — **P2 · S**
- Add `wcag22aa` to the axe tags and a short manual checklist (screen reader, zoom 200%, focus order) for what axe can't detect.

### A-22 Dashboard test timeout may leak browsers — **P2 · S (unverified)**
- `withTimeout` in `server.js` rejects after 45 s but cannot stop the test's driver, so a hung Selenium test may leave a browser running. Verify by running a deliberately hanging test; fix by passing an `AbortSignal` the tests use to quit their driver.

### A-23 PostgreSQL pool has no `error` listener — **P1 · S · FIXED (P1-1)**
- **Component:** `lib/db.js` `init()`
- **Issue:** Found while building P1-1. node-postgres re-throws an idle connection's error (database restart, network drop, admin termination) as an uncaught exception when the pool has no `error` listener, which exits the server. Reproduced in the migration tests: `DROP DATABASE … WITH (FORCE)` produced `terminating connection due to administrator command` as an uncaught error (2 failures in 30 runs before the fix, 0 in 100 after).
- **Solution:** Log and continue; run history already degrades gracefully.
- **Files:** `lib/db.js`
