# Verdict

**A credit decision tester.** Verdict checks the math behind a credit line increase decision one step at a time, points to the first variable the engine got wrong, and gives a go/no-go verdict for every environment.

**[Live demo](https://bank.kevinvtran.dev/showcase/verdict/)** · [GitHub Pages copy](https://abravebean.github.io/Bank-automation-test-bench/verdict/) · part of the [Ledgerline](../README.md) QA portfolio. Its demo engine and bank rules are separate from Ledgerline's, and all of it is made up.

- `rules.js`: the business rules (the "Expected" side). Change a number here to change a rule.
- `engine.js`: a demo decision engine with 3 planted bugs (it plays the part of the real engine).
- `people.js`: 15 hand-picked test people, each testing one edge case. SSNs use the 900 range (never issued).
- `page.html` + `build.js`: the tester page. `node build.js` writes `index.html` (one self-contained file) and the
  showcase copy in `public/showcase/verdict/`, where every script is its own file because the showcase only allows
  scripts from files. CI runs `node build.js --check` so the two never drift.
- `strategy.js`: writes the business rules document from `rules.js` (every input variable, every formula, every rule ID, and a worked example), and powers the page's "Try changing the math" panel, which shows how each test person's decision would change under edited rules. `node build.js` saves the example file [`credit-line-increase-strategy.md`](credit-line-increase-strategy.md).
- `test.js`: `node test.js` proves the 3 bugs are caught and the fixed engine passes all 15.
- `server.js`: `node server.js`, then open http://localhost:4000 and pick "My engine's API".
  Set `BUGS=off` for the fixed engine. To test a real engine, replace `decide()` with a call to it.

All rules, people and results are made up.

## Why stakeholders can trust it

1. **Rules trace to the doc.** Every step has a rule ID (BR-1.2 and so on) from the strategy document named in `rules.js` (`META`), with its version and sign-off status.
2. **The tester is tested.** `GOLDEN` in `people.js` holds hand-checked answers. `node test.js` fails if the tester's math disagrees with them, if a planted bug slips through, or if the fixed engine raises a false alarm.
3. **Coverage.** `EDGES` in `rules.js` lists 29 rule edges. Each needs a test person, and `test.js` fails on any gap.
4. **Evidence.** `node report.js` saves every input and output with a SHA-256 fingerprint in `reports/`. The same inputs always give the same fingerprint.
5. **Nightly summary.** `.github/workflows/verdict-nightly.yml` runs everything every night and on every push, posts `SUMMARY.md` and keeps the evidence for 90 days. Use `ENGINE_URL` to point it at a real test environment.

## Environments: Dev, QA, Prod-East, Prod-West

The same engine runs as 4 "environments", each with its own settings (`envs.js`). Two drifts are planted:
QA runs an old engine version (1.1), and Prod-West still has an old 55% DTI cutoff.

- **With Docker:** `docker compose -f docker-compose.envs.yml up -d --build`, then `node run-envs.js`.
- **Without Docker:** `node start-envs.js` in one terminal, then `node run-envs.js` in another.
- **One environment:** `node run-envs.js --env qa`, which is what each CI matrix job runs.
- **Demo mode:** `--demo` passes only when exactly the planted drifts are caught, so CI stays green while still proving detection. Drop it for a real setup.

Each environment is checked three ways:
1. **Health check:** `GET /api/health` reports the version and settings, compared with what should be deployed.
2. **Behaviour:** the test people run against it. Prod runs only the 5-person smoke set, and refuses any SSN outside the 900 test range.
3. **Parity:** each person should get the same decision in every environment where they ran.

**Fake credit bureau:** the engines pull credit scores from a fake bureau by SSN, so no real credit pull ever happens.
`node make-bureau-mappings.js` writes WireMock stub files to `wiremock/mappings`. Docker serves them with the real
WireMock image, and `bureau-stub.js` serves the same files when running without Docker.

**CI:** `.github/workflows/verdict-environments.yml` runs a matrix job per environment, plus a parity job across all four.
