# Phase 5: Verified repro against external targets
Generalise `lib/explorer/verify.js` so it can verify a spec against a live URL (no "correct build" to compare): verified means the spec fails now and the failure message matches the finding's actual. Store result on `finding.repro`.
Changes: `lib/explorer/verify.js`, `lib/explorer/compile.js`, test.
Tests: planted Ledgerline bug -> verified; clean build -> not verified; flaky spec (passes 1 of 3) -> not verified.
