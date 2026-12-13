# Phase 7: Tickets page
`public/showcase/tickets.html` reads a findings.json and shows one card per ticket: severity chip, screenshot, trace link, Verified badge, format tabs (GitHub / Jira / Plain) and a Copy button that copies the rendered text exactly. Link it from the showcase index.
Changes: `public/showcase/tickets.html`, `public/showcase/tickets.js`, Playwright spec.
Tests: copy puts the exact rendered GitHub Markdown on the clipboard; Verified badge only on verified findings; axe zero violations.
