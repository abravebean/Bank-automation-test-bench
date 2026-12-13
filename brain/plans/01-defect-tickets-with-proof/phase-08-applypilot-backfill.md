# Phase 8: ApplyPilot backfill as the worked example
Convert the 10 bugs in the ApplyPilot exploratory report into Findings, attach existing screenshots, generate and verify repro specs from its "regression-test candidates" list, and publish them on the tickets page. README "Where to look first" gets a row for it.
Changes: `public/showcase/data/applypilot-findings.json`, `playwright/explorer/generated/applypilot/*`, `README.md`.
Tests: every finding validates; at least bugs 1-4 and 9 come out Verified against the live site.
