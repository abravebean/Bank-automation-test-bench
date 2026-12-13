# Plan 01: Copy-paste defect tickets with real proof

Goal: turn the test bench from a portfolio piece into something a company would use: point it at their site, get defect tickets they can paste straight into Jira, Linear or GitHub, each backed by evidence that the bug is real.

## Ideas (10), ranked

| Rank | Idea | Why |
|---|---|---|
| **1** | **Ticket generator**: every finding becomes a ready-to-paste ticket (title, severity, env, steps, expected, actual, evidence, repro command) in Jira, GitHub and plain Markdown, with a Copy button page | This is the thing a QA lead actually hands to devs. Today findings live in tables (e.g. ApplyPilot `report.md`), not tickets |
| **2** | **Proof bundle per bug**: screenshot, Playwright trace, console + network log, HAR excerpt, and a repro spec that is *verified failing* on the current build | "Real proof". The explorer already keeps a spec only if it fails on the buggy build; extend that to external sites |
| **3** | **`npm run audit -- <url>` against any owned site**: reuses the explore agent, report-card guard rails and ownership token, outputs tickets + proof folder | Makes it usable on company sites, not just Ledgerline/ApplyPilot |
| 4 | Retest loop: rerun repro specs later, mark each ticket Fixed / Still broken | Strong follow-on to 2 |
| 5 | Push tickets to GitHub Issues / Jira via API | Nice, but copy-paste covers it first and needs no tokens |
| 6 | Severity rubric (impact x likelihood, CWE/WCAG tag) applied consistently | Folded into phase 2 |
| 7 | Fingerprint and dedupe findings across runs | Needed once runs repeat |
| 8 | Client-style engagement report PDF | Cosmetic once tickets exist |
| 9 | Reusable GitHub Action for other repos | After the CLI is stable |
| 10 | Landing/pricing page | Not useful until 1-3 work |

**Chosen scope: ideas 1-3.** Out of scope: 4-10, any write action on target sites, API pushes to trackers.

## Design decisions
- One canonical `Finding` record (JSON) is the source of truth; ticket formats are pure renderers over it. Avoids three drifting templates.
- A ticket is only marked **Verified** when its repro spec fails against the target at capture time; unverified findings are still rendered but labelled "Needs confirmation" so nothing fake is presented as proven.
- Alternatives considered: (a) LLM writes tickets free-form: rejected, not reproducible; (b) template per tracker with its own fields: rejected, duplicates data; (c) **structured Finding + renderers**: chosen.
- Reuse, don't fork: `lib/explorer/compile.js` and `verify.js` for specs, `lib/showcase/report.js` for URL safety and ownership.
- No `brain/principles.md` exists in this repo, so no principle wikilinks are cited; decisions follow the repo's own DECISIONS.md conventions.

## Phases
1. [[phase-01-finding-schema]]
2. [[phase-02-severity-rubric]]
3. [[phase-03-ticket-renderers]]
4. [[phase-04-evidence-capture]]
5. [[phase-05-verified-repro]]
6. [[phase-06-audit-cli]]
7. [[phase-07-tickets-page]]
8. [[phase-08-applypilot-backfill]]

## Done means
Running the audit on ApplyPilot produces a `reports/<host>/<date>/` folder and a page where each of the 10 known bugs is a ticket with a Copy button per format, a screenshot, a trace link, and a Verified badge backed by a failing spec.

## Verification
Unit tests on schema validation and each renderer (golden-file snapshots); Playwright test on the tickets page (copy button puts exact Markdown on the clipboard); end-to-end run against local mutant Ledgerline where planted bugs must come out Verified and the clean build must produce zero Verified tickets.
