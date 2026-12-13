# Severity

Every audit finding is graded by one table ([`lib/tickets/severity.js`](../lib/tickets/severity.js)): impact score plus a reach adjustment, clamped to 0–5.

| Impact | Score | | Reach | Adjust |
|---|---|---|---|---|
| security, money, data-loss | 4 | | all users | +1 |
| wrong-data, blocker, a11y-blocker | 3 | | many users | 0 |
| broken, performance, a11y | 2 | | few users | −1 |
| cosmetic | 1 | | | |

| Total | Severity |
|---|---|
| 5 | Critical |
| 3–4 | High |
| 2 | Medium |
| 0–1 | Low |

Each finding stores the one-line reason (for example "a11y impact, affects many users → medium"), and the ticket shows it under "Why this severity".
