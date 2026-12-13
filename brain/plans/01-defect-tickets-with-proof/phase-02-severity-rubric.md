# Phase 2: Severity rubric
`scoreSeverity` maps impact (data loss, money, security, a11y blocker, cosmetic) and reach to Critical/High/Medium/Low, with a one-line rationale stored on the finding. Document the table in `docs/SEVERITY.md`.
Changes: `lib/tickets/severity.js`, `docs/SEVERITY.md`, unit test.
Tests: security + money = High+; cosmetic = Low; rationale always present.
