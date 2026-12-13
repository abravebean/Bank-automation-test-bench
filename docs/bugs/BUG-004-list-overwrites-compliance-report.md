# BUG-004: `playwright test --list` overwrites the compliance report with "not run"

| Field | Value |
| --- | --- |
| **ID** | BUG-004 |
| **Status** | Fixed |
| **Severity** | High |
| **Priority** | P2 |
| **Component** | Compliance reporter (`playwright/reporters/compliance-reporter.ts`) |
| **Requirement** | Audit evidence integrity (all requirements in the report) |
| **Found by** | Test review |

## Environment

- Local run, any OS
- Node.js 20, `@playwright/test` from `package.json`

## Steps to reproduce

1. Run the suite so a real report exists: `npm run test:compliance`.
2. Open `compliance-report/index.html` and note the passed requirements.
3. List the tests without running them: `npx playwright test --list`.
4. Reload `compliance-report/index.html`.

## Expected result

Listing tests runs nothing, so the existing evidence report stays exactly as it was.

## Actual result

The reporter's `onEnd` still ran and rewrote the report with every requirement shown as "not run", destroying the evidence from the real run.

## Evidence (screenshot / log reference)

- Log line after the fix: `Compliance report: no tests ran, so the existing report was left unchanged.` (printed by `npx playwright test --list`).
- Code: `onEnd()` in [`playwright/reporters/compliance-reporter.ts`](../../playwright/reporters/compliance-reporter.ts).

## Resolution

- Fix: the reporter writes nothing when no test produced a result.
- Regression coverage: manual check above; there is no automated test for this yet.
