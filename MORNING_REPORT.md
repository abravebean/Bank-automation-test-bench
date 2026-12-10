# Morning report: Ledgerline Bug Hunt (overnight build)

_Kept current as work progresses. Branch: `bug-hunt-v2`. Last updated: Phase 5 done._

## 1. What's done

| Phase | Status | See it working |
|---|---|---|
| 1. Mutant bank | Done: 12 seeded bugs, hidden manifest, 78 tests | `npm run test:mutant` · `npm run demo:mutant` · [explainer](docs/bug-hunt/phase-1-mutant-bank.md) |
| 2. Ask Ledger chatbot | Done: chat UI + 3 tools, 8 seeded AI flaws, guardrail tests with an obedient fake model, live test (skipped: no key) | `npm run test:chatbot` · `npm start`, sign in, click Ask Ledger · [explainer](docs/bug-hunt/phase-2-ask-ledger.md) |
| 3. Agents | Done: functional + red-team agents, sandboxed Chromium, step/$ caps, JIRA-style JSON reports; offline scripted floor | `npm run test:agents` · `npm run agent -- --agent functional --model scripted` · [explainer](docs/bug-hunt/phase-3-agents.md) |
| 4. Eval harness | Done: deterministic scorer (recall, precision, FPs, cost per true bug, time, per category), N repeats with mean ± sd, two scripted baselines, Postgres + disk storage | `npm run eval -- --agent functional --model scripted --runs 5` · `npm run test:eval` · [explainer](docs/bug-hunt/phase-4-eval-harness.md) |
| 5. Showdown + dashboard | Done: matrix runner with cost estimate and budget guard, offline smoke run, Bug Hunt tab (leaderboard, quality-vs-cost chart, bug matrix, replay with screenshots and reasoning), reference results committed | `npm run matrix:estimate` · `npm run matrix:smoke -- --offline` · `npm start`, open http://localhost:3000/bug-hunt.html · `npm run test:showdown` · [explainer](docs/bug-hunt/phase-5-showdown-dashboard.md) |
| 6. CI + docs | Not started | |

## 2. Not done or broken

- No ANTHROPIC_API_KEY in the build sandbox: anything calling Claude is tested with a mock. The live chatbot test (`npm run test:chatbot:live`, ~$0.01) has never run against real Claude.
- The smoke matrix ran offline only (scripted agent in place of Haiku). `npm run matrix:smoke` with a key is the real one: expected ~$0.09, worst case $0.64.
- Found and fixed while building Phase 5: an agent's target server also served the dashboard, compliance report and Bug Hunt results, which name the bugs. Targets now serve only the bank (decision 49).

## 3. API spend tonight

$0.00 (see [spend log](docs/bug-hunt/spend-log.md)).

## 4. Decisions to double-check

See [DECISIONS.md](DECISIONS.md). Filled in at the end.

## 5. Three things to understand for an interview

Filled in at the end.

## 6. Next steps and full-showdown cost estimate

Filled in at the end.
