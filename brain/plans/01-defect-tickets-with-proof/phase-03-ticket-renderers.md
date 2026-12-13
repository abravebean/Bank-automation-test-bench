# Phase 3: Ticket renderers
`renderTicket(finding, format)` for `github` (Markdown with checkboxes), `jira` (Jira wiki markup) and `plain`. Each includes a "Reproduce" block with the exact npx command and evidence links, and the Verified / Needs confirmation label.
Changes: `lib/tickets/render.js`, golden files under `tests/fixtures/tickets/`, unit test.
Tests: one golden snapshot per format; unverified finding shows "Needs confirmation".
