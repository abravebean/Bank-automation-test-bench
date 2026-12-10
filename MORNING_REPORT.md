# Morning report: Ledgerline Bug Hunt (overnight build)

_Kept current as work progresses. Branch: `bug-hunt-v2`. Last updated: Phase 1 done._

## 1. What's done

| Phase | Status | See it working |
|---|---|---|
| 1. Mutant bank | Done: 12 seeded bugs, hidden manifest, 78 tests | `npm run test:mutant` · `npm run demo:mutant` · [explainer](docs/bug-hunt/phase-1-mutant-bank.md) |
| 2. Ask Ledger chatbot | In progress | |
| 3. Agents | Not started | |
| 4. Eval harness | Not started | |
| 5. Showdown + dashboard | Not started | |
| 6. CI + docs | Not started | |

## 2. Not done or broken

- No ANTHROPIC_API_KEY in the build sandbox: anything calling Claude is tested with a mock.

## 3. API spend tonight

$0.00 (see [spend log](docs/bug-hunt/spend-log.md)).

## 4. Decisions to double-check

See [DECISIONS.md](DECISIONS.md). Filled in at the end.

## 5. Three things to understand for an interview

Filled in at the end.

## 6. Next steps and full-showdown cost estimate

Filled in at the end.
