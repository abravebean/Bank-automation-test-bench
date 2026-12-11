# Claude API spend log (Bug Hunt)

Budget for the overnight build: **$5.00 total**. Every real API call is logged here with its cost.

| When (UTC) | What | Model | Input tok | Output tok | Cost | Running total |
|---|---|---|---|---|---|---|
| 2026-12-10 | Phase 1 (no API calls) | - | 0 | 0 | $0.00 | $0.00 |
| 2026-12-10 | Phases 2-4: chatbot, agents, eval harness (mock and scripted models only) | - | 0 | 0 | $0.00 | $0.00 |
| 2026-12-10 | Phase 5: smoke matrix run with `--offline` (scripted agent in place of Haiku) | - | 0 | 0 | $0.00 | $0.00 |
| 2026-12-10 | Phase 6: CI workflow written; nightly job off until a key secret exists | - | 0 | 0 | $0.00 | $0.00 |

**Total tonight: $0.00.** There was no ANTHROPIC_API_KEY in the build sandbox, so no call to the Claude API was possible. The first real spend will be `npm run matrix:smoke` (expected ~$0.09, worst case $0.64).
