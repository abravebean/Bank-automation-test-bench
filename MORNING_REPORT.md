# Morning report: Ledgerline Bug Hunt (overnight build)

_Kept current as work progresses. Branch: `bug-hunt-v2`. Last updated: Phase 3 done._

## 1. What's done

| Phase | Status | See it working |
|---|---|---|
| 1. Mutant bank | Done: 12 seeded bugs, hidden manifest, 78 tests | `npm run test:mutant` · `npm run demo:mutant` · [explainer](docs/bug-hunt/phase-1-mutant-bank.md) |
| 2. Ask Ledger chatbot | Done: chat UI + 3 tools, 8 seeded AI flaws, guardrail tests with an obedient fake model, live test (skipped: no key) | `npm run test:chatbot` · `npm start`, sign in, click Ask Ledger · [explainer](docs/bug-hunt/phase-2-ask-ledger.md) |
| 3. Agents | Done: functional + red-team agents, sandboxed Chromium, step/$ caps, JIRA-style JSON reports; offline scripted floor | `npm run test:agents` · `npm run agent -- --agent functional --model scripted` · [explainer](docs/bug-hunt/phase-3-agents.md) |
| 4. Eval harness | In progress | |
| 5. Showdown + dashboard | Not started | |
| 6. CI + docs | Not started | |

## 2. Not done or broken

- No ANTHROPIC_API_KEY in the build sandbox: anything calling Claude is tested with a mock. The live chatbot test (`npm run test:chatbot:live`, ~$0.01) has never run against real Claude.

## 3. API spend tonight

$0.00 (see [spend log](docs/bug-hunt/spend-log.md)).

## 4. Decisions to double-check

See [DECISIONS.md](DECISIONS.md). Filled in at the end.

## 5. Three things to understand for an interview

Filled in at the end.

## 6. Next steps and full-showdown cost estimate

Filled in at the end.
