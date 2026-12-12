# Phase 1: Finding schema
Define `Finding` as a JSON Schema plus a `validateFinding` helper in `lib/tickets/`. Fields: id, title, severity, area, environment (url, browser, viewport, build/date), steps[], expected, actual, evidence[] (type + path), repro (spec path, command, verified flag, verified_at), tags (CWE/WCAG).
Changes: `lib/tickets/finding.schema.json`, `lib/tickets/finding.js`, unit test.
Tests: valid finding passes; missing steps fails; verified=true without repro spec fails.
