# Bug reports

Sample defect reports for this project, written in a standard format. Each one is a real problem found while building the test suite (see "Bugs this project caught" in the main README), written up the way it would be filed in Jira or GitHub Issues.

| ID | Title | Severity | Priority | Status |
| --- | --- | --- | --- | --- |
| [BUG-001](BUG-001-run-buttons-same-accessible-name.md) | Every per-test "Run" button has the same accessible name | Medium | P2 | Fixed |
| [BUG-002](BUG-002-unknown-api-route-returns-html.md) | Unknown `/api` routes return HTML instead of JSON | Medium | P3 | Fixed |
| [BUG-003](BUG-003-passwords-in-compliance-report.md) | Typed passwords appear in the published compliance report | Critical | P1 | Fixed |
| [BUG-004](BUG-004-list-overwrites-compliance-report.md) | `--list` overwrites the compliance report with "not run" | High | P2 | Fixed |

New bug? Copy [TEMPLATE.md](TEMPLATE.md) to `BUG-<next number>-<short-name>.md` and fill in every field.

Original screenshots and logs from when these were found were not kept. Each report says how to reproduce the problem and which test or file now guards it.
