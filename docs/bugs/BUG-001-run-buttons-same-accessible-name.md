# BUG-001: Every per-test "Run" button on the dashboard has the same accessible name

| Field | Value |
| --- | --- |
| **ID** | BUG-001 |
| **Status** | Fixed |
| **Severity** | Medium |
| **Priority** | P2 |
| **Component** | Dashboard UI (`public/app.js`) |
| **Requirement** | R12: Dashboard pages meet WCAG 2.1 AA and work with a keyboard |
| **Found by** | Accessibility test (keyboard walk of the Tests page) |

## Environment

- Dashboard started locally with `npm start` (Express, `http://localhost:3000/`)
- Playwright-bundled Chromium, headless
- Node.js 20

## Steps to reproduce

1. Start the dashboard: `npm start`.
2. Open `http://localhost:3000/` with a screen reader on, or inspect the accessibility tree in DevTools.
3. Press Tab repeatedly to move through the per-test buttons.

## Expected result

Each button announces which test it runs, for example "Run login", "Run invalid-login", so a screen-reader user can tell them apart (WCAG 2.4.6 Headings and Labels, 4.1.2 Name, Role, Value).

## Actual result

Every button was announced only as "Run". A screen-reader user heard "Run, Run, Run" with no way to tell which test each one starts.

## Evidence (screenshot / log reference)

- Regression test: [`playwright/a11y/dashboard-a11y.spec.ts`](../../playwright/a11y/dashboard-a11y.spec.ts), test "every Run button is reachable and has an accessible name". It fails if two buttons share a name or a button cannot be reached with Tab.
- The original failing screenshot was not kept. To see the evidence now, run `npm run test:a11y` and open `compliance-report/index.html` (requirement R12).

## Resolution

- Fix: each button gets `aria-label="Run <test name>"` (`public/app.js`).
- Listed in the README under "Bugs this project caught".
