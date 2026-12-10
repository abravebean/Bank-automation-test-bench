# Phase 6: CI and write-up

## What runs where

| Workflow | When | What | Cost |
|---|---|---|---|
| `playwright.yml` (yours, unchanged) | Every push and PR | All Bug Hunt tests, because they live in the unit, api, bank, a11y and dashboard projects it already runs | $0 |
| `bug-hunt.yml` → `offline` | Every push and PR | The smoke matrix `--offline`, then the scripted functional and red-team agents against all 20 bugs, scored, then the recall gate at 40% (they score 45%) | $0 |
| `bug-hunt.yml` → `nightly` | 09:17 UTC daily, or manually | Haiku, 1 run, 5 bugs (F01, F04, F06, A02, A03), $0.25 cap per run, recall gate at 40% | Expected ~$0.08, at most ~$0.50 |

**The nightly job is off until you add the secret.** A `key-check` job looks for an
`ANTHROPIC_API_KEY` repository secret:
- If there isn't one, `nightly` is skipped, not failed, and the run summary says how to
  switch it on.
- Adding the secret is the only step needed. No workflow edit and no repository variable.

## Commands

```bash
node scripts/bug-hunt-gate.js --dir bug-hunt-runs/full --min-recall 0.4   # the gate CI runs
npx playwright test --project=unit --grep @R37                           # gate + workflow tests
```

**A test that fails when the feature breaks:**
- In `bug-hunt.yml`, change the nightly job's `if:` so it no longer checks the key. Then `the
  nightly job is skipped unless an ANTHROPIC_API_KEY secret exists` fails.
- In `gate.js`, change `>=` to `>` with a threshold of exactly the score, and `pools runs`
  fails.

## Interview talking points

- **Free checks on every PR, paid checks on a schedule.** The scripted run proves the
  pipeline (target, agent loop, scorer, gate) for $0. Only the nightly spends money, and only
  once there's a key.
- **A recall gate is a regression test for an AI system.** It's a threshold on a noisy
  metric. So the nightly uses a low bar and few bugs, and treats a failure as "look at the
  replay", not as proof.
- **Fail closed on secrets.** Without the key the job is skipped visibly. It never runs with
  a fallback that might hide a misconfiguration.
