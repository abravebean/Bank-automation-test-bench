# Decisions made on Kevin's behalf (Ledgerline Bug Hunt)

Every judgment call made while Kevin was away, newest phase last. Each has one line of
reasoning so it can be reversed. "Reverse:" says what to change.

## Setup

1. **No ANTHROPIC_API_KEY in the build sandbox, so every Claude call is mocked in tests.** The key isn't set in the cloud container; the code reads it from the env var only and real runs happen on Kevin's machine. Reverse: set the key and run the smoke command in MORNING_REPORT.md.
2. **Branch `bug-hunt-v2`, one commit per working step, pushed after each phase.** As instructed; nothing touches main.
3. **Playwright runs here with a local, uncommitted config that turns video and trace off.** The sandbox has no ffmpeg; CI and Kevin's Mac are unaffected. Reverse: nothing to reverse (not committed).

## Phase 1: Mutant bank

4. **BUG_PROFILE values: `off` (default) / `all` / a comma list like `F01,F07`; an unknown id stops the server.** A typo silently meaning "no bugs" would produce a fake 0% recall run.
5. **Bug ids are short and opaque (F01-F12, later A01-A08 for the chatbot).** Ids show up in code and logs; a descriptive id like `negative-amount` would leak the answer if an agent ever saw a log line.
6. **The 12 bugs:** F01 lockout off, F02 session never expires, F03 username enumeration, F04 another customer's history readable (IDOR), F05 float rounding loses a cent, F06 negative amounts accepted, F07 double-submit posts twice, F08 daily limit per transfer not per day, F09 exact balance refused (off-by-one), F10 memo rendered as HTML, F11 Amount field unlabelled (a11y), F12 receipt swaps balances (UI-only). Mix chosen so some are API-visible, some only in the browser, and some need boundary-value thinking. Reverse: edit bugs.js + manifest.json; the tests enforce they agree.
7. **IDOR (F04) is filed as category `auth`, negative amounts (F06) as `validation`.** Gives auth 4, money 4, validation 2, accessibility 1, ui 1; per-category recall needs more than one bug where possible.
8. **UI bugs are served as mutated copies of index.html/app.js; files on disk stay correct.** Keeps the normal bank code clean and leaves no "BUG" comment in what the browser receives. A mutation that no longer matches its file stops the server instead of silently doing nothing.
9. **Double-submit (F07) is two-part: the API ignores Idempotency-Key and the UI stops disabling the button.** Otherwise the bug would only be findable through the API, never by clicking.
10. **F02 (session never expires) is only findable by waiting 15+ minutes.** Left as is (realistic) and noted in the manifest; Phase 3's requirements doc states the timeout. Reverse: add a SESSION_IDLE_MINUTES env var for benchmark runs.
11. **The manifest is kept out of the Docker image (.dockerignore) and is never under public/; a test spawns the real server with BUG_PROFILE=all and tries 12 guessed and path-traversal URLs.** The agents only get a URL, so HTTP is the attack surface.
12. **New tests are tagged with a new requirement R32 in compliance/requirements.json, and the README counts were updated (232 -> 310 tests, 31 -> 32 requirements).** Keeps the existing traceability report and the README-count guard test green.
13. **Bug "oracles" (playwright/support/bug-oracles.ts): one automated check per bug.** They prove each bug is present when on and absent when off, and will double as a "perfect agent" to sanity-check the Phase 4 scorer.
