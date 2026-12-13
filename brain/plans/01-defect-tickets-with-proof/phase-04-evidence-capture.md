# Phase 4: Evidence capture
`captureEvidence(page, finding)` saves full-page screenshot, Playwright trace zip, console errors and failed requests (trimmed HAR) into the run folder, and appends paths to `finding.evidence`. Reuse the explorer's screenshot step.
Changes: `lib/tickets/evidence.js`, hook in `lib/bug-hunt/agent.js`, test.
Tests: capture on a page with a console error writes all four artefacts; paths are relative to the run folder.
