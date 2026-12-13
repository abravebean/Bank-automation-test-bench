# Phase 4: the eval harness (scoring, repeats, baselines, storage)

## What it is, in one paragraph

`npm run eval -- --agent functional --model haiku --runs 5` runs one configuration 5
times, each against a **fresh** mutant bank, scores every run against
`bugs/manifest.json`, and prints mean ± standard deviation for recall, precision, false
positives, cost per run, cost per true bug and wall-clock time, plus recall per bug
category. Every run is saved to disk (`bug-hunt-runs/eval-.../run-N/scored.json`) and, when
`DATABASE_URL` is set, to the `bug_hunt_runs` table in PostgreSQL with its findings,
scores and full trace.

## How a finding is matched to a bug (deterministic, no LLM judge)

Each manifest bug has a short keyword list. For each finding the scorer counts the bug's
keywords in the finding's text (summary, steps, expected, actual, reasoning) and adds 1 if
the finding's category agrees. It matches the best bug with **2+ keyword hits, or 1 hit
plus the right category**. First match = true positive, later matches of the same bug =
duplicates (don't hurt precision), no match = false positive.

- recall = bugs found / bugs switched on (a subset BUG_PROFILE shrinks the denominator)
- precision = true positives / (true positives + false positives)
- cost per true bug = (agent API cost + chatbot API cost) / true positives

Why not an LLM judge? It costs money on every score and gives different answers on
different days. Here, anyone re-scoring a saved `run.json` gets the same number. The
scorer is itself tested: each bug's own description matches that bug and no other, a
perfect report scores 100/100, irrelevant reports are false positives, duplicates are
counted separately, and realistic agent wording matches the right bug.

## Baselines: Kevin's existing suites, scored the same way

| Baseline | What runs | Result on BUG_PROFILE=all (this sandbox) |
|---|---|---|
| `baseline-playwright` | `playwright/bank/bank-api.spec.ts`, `bank-ui.spec.ts`, `features/transfer.feature`, with the mutant bank as their test server | 39 of 59 tests fail. Recall **67%** (8/12: F01, F02, F03, F04, F06, F07, F08, F09). Precision 44%: many failures are knock-on effects whose test names don't name the bug |
| `baseline-dashboard` | `tests/*.test.js` (the dashboard's Selenium + Playwright tests) | 2 Selenium tests can't run here (chromedriver/Chrome mismatch), the rest: recall 8% (F12 only) |

Each failing test becomes one finding (test title + error). That's the honest "same way"
comparison. It shows a real property of scripted suites: they catch many bugs but fail
loudly (39 red tests for 8 bugs), and a human still has to triage them.

## Commands

```bash
npm run eval -- --agent functional --model scripted --runs 5          # offline, $0
npm run eval -- --agent functional --model baseline-playwright --runs 1
npm run eval -- --agent redteam --model haiku --runs 5 --chat-model haiku   # real money
npm run test:eval                                                     # scorer + harness tests
```

**A test that fails when the feature breaks:** in `scorer.js` change the duplicate rule so a
second report counts as a new true positive, and `a second report of the same bug is a
duplicate` fails.

## Interview talking points

- **Ground truth turns opinions into numbers.** Without a manifest you can only say "the
  agent found some bugs". With one you get recall and precision per category.
- **Repeat runs because LLMs vary.** One run is an anecdote. Five runs give a mean and a
  spread, and `timesFound` shows which bugs a model finds reliably versus by luck.
- **Deterministic scoring beats an LLM judge for reproducibility.** Trade-off: keyword
  matching can miss a correct finding worded strangely. That's why the scorer has its own
  known-answer tests and why every match is saved with its evidence for spot checks.
- **Cost per true bug** is the business metric: a cheap model that finds half the bugs may
  beat an expensive one that finds 80%, depending on what a missed bug costs.
