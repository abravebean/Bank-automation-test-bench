# BUG-002: Unknown `/api` routes return an HTML error page instead of JSON

| Field | Value |
| --- | --- |
| **ID** | BUG-002 |
| **Status** | Fixed |
| **Severity** | Medium |
| **Priority** | P3 |
| **Component** | Dashboard API (`server.js`) |
| **Requirement** | None directly; API contract consistency |
| **Found by** | Postman collection run with Newman |

## Environment

- Dashboard started locally with `npm start`, `http://localhost:3000`
- Newman via `npm run test:postman`
- Node.js 20

## Steps to reproduce

1. Start the dashboard: `npm start`.
2. Send `GET http://localhost:3000/api/does-not-exist` (Postman, or `curl -i`).
3. Look at the `Content-Type` header and the body.

## Expected result

`404 Not Found` with `Content-Type: application/json` and a JSON error body, like every other API error, so clients can parse every response the same way.

## Actual result

`404` with Express's default HTML page (`Cannot GET /api/does-not-exist`). A client calling `response.json()` threw a parse error instead of reading an error message.

## Evidence (screenshot / log reference)

- Reproduce with: `curl -i http://localhost:3000/api/does-not-exist`
- The original Newman output was not kept.

## Resolution

- Fix: a catch-all handler returns a JSON 404 for anything under `/api` ([`server.js`](../../server.js), "Anything else under /api is a JSON 404").
- Regression coverage, partial: [`playwright/api/security-headers.spec.ts`](../../playwright/api/security-headers.spec.ts) requests `/api/does-not-exist` but checks only the security headers, not that the body is JSON. A test asserting the status and JSON body would close this gap.
