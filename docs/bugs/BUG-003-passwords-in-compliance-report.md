# BUG-003: Typed passwords appear in step titles of the published compliance report

| Field | Value |
| --- | --- |
| **ID** | BUG-003 |
| **Status** | Fixed |
| **Severity** | Critical |
| **Priority** | P1 |
| **Component** | Compliance reporter (`playwright/reporters/compliance-reporter.ts`) |
| **Requirement** | R13: Recorded tests never contain hard-coded URLs or credentials |
| **Found by** | Security review before publishing the report to GitHub Pages |

## Environment

- CI: GitHub Actions, `compliance` job (`npx playwright merge-reports --config merge.config.ts`)
- Report published to GitHub Pages from `main`
- Bank credentials supplied as repository secrets `BANK_USERNAME` / `BANK_PASSWORD`

## Steps to reproduce

1. Set `BANK_URL`, `BANK_USERNAME` and `BANK_PASSWORD`.
2. Run the login tests: `npm run test:compliance`.
3. Open `compliance-report/index.html` and expand the steps of the R1 sign-in test.

## Expected result

Step titles show that a value was typed, but never the value itself when it is a secret, e.g. `Fill "•••••• (hidden)"`. Nothing secret reaches a public page.

## Actual result

Playwright names fill steps after the typed text, e.g. `Fill "<the real password>"`, and the reporter copied step titles into the report as-is. Publishing the report to GitHub Pages would have made the bank password public.

## Evidence (screenshot / log reference)

- Regression test: [`playwright/unit/compliance-redaction.spec.ts`](../../playwright/unit/compliance-redaction.spec.ts) checks that `redact()` hides secret values in step titles.
- No screenshot is attached on purpose: it would contain the secret.

## Resolution

- Fix: the reporter redacts the values of `BANK_USERNAME`, `BANK_PASSWORD` and `PGPASSWORD` before writing the report; the CI `compliance` job is given the secrets only so it can blank them out. Traces are not published to Pages because they contain typed values.
