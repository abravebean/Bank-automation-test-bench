# BUG-XXX: <one-line summary: what is wrong, where>

| Field | Value |
| --- | --- |
| **ID** | BUG-XXX |
| **Status** | Open / In progress / Fixed / Won't fix |
| **Severity** | Critical / High / Medium / Low (impact on the user or system) |
| **Priority** | P1 / P2 / P3 / P4 (how soon it must be fixed) |
| **Component** | e.g. Dashboard UI, Dashboard API, Ledgerline bank, Compliance reporter |
| **Requirement** | e.g. R12 (from `compliance/requirements.json`), or "none" |
| **Found by** | e.g. automated test name, exploratory session, code review |
| **Reported** | YYYY-MM-DD |

## Environment

- App version / commit:
- How it was started: e.g. `npm start`, Docker image, CI job
- Browser and OS:
- Node.js version:
- Test data: e.g. customer created with the test hook, `demo_user`

## Steps to reproduce

1. 
2. 
3. 

## Expected result

What should happen, ideally quoting the requirement.

## Actual result

What happened instead. Quote exact messages and status codes.

## Evidence (screenshot / log reference)

- Screenshot: `path/or/link.png`
- Log / trace: e.g. `test-results/<test>/trace.zip`, server log lines, HTTP response
- Failing test: `path/to/spec.ts:line`

## Notes

Workaround, frequency (always / intermittent), suspected cause, related bugs.

## Resolution (when fixed)

- Fix:
- Regression test that now guards it:

---

Severity vs. priority: severity is how bad the impact is; priority is how soon to fix it.
A cosmetic typo on the sign-in page can be Low severity but P2 priority because every customer sees it.

| Severity | Meaning |
| --- | --- |
| Critical | Money, data or security at risk; no workaround |
| High | A core flow is broken or a security control is weakened; workaround is hard |
| Medium | A feature misbehaves; a reasonable workaround exists |
| Low | Cosmetic or minor; little user impact |
