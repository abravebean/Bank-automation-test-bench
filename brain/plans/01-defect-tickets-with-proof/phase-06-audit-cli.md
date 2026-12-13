# Phase 6: Audit CLI
`scripts/audit.js` (`npm run audit -- <url>`): checks ownership token and URL guard rails from `lib/showcase/report.js` (localhost allowed), runs the explore agent read-only, applies phases 2-5, writes `reports/<host>/<date>/findings.json`, `tickets.md` and evidence.
Changes: `scripts/audit.js`, `package.json` script, small refactor exporting guard functions from `lib/showcase/report.js`.
Tests: refuses unverified host; refuses private IP; local mutant Ledgerline run produces a findings.json that validates.
