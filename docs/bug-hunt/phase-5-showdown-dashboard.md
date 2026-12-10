# Phase 5: Showdown runner and Bug Hunt dashboard tab

## What it is

- **`scripts/bug-hunt-matrix.js`** (logic in `lib/bug-hunt/matrix.js`) runs the showdown:
  {functional, redteam} × {Haiku, Sonnet, Opus}, plus the two scripted baselines. It always
  prints a cost estimate first, and it refuses to start when:
  - the worst case is over the budget (`--budget`, default $10), unless you pass
    `--allow-over-budget`, or
  - a real model is requested and `ANTHROPIC_API_KEY` is not set.
- **The Bug Hunt tab** (`/bug-hunt.html`, data from `/api/bug-hunt/*`) has four parts:
  - KPI tiles.
  - A leaderboard (mean ± SD).
  - A quality-vs-cost chart: colour = agent, shape = AI or not AI, direct labels, and a
    keyboard-reachable tooltip.
  - A bug-caught matrix (20 bugs × configurations).
  - A run replay: each finding with its verdict and screenshot, then every step with the
    agent's reasoning, tool calls and tool output.

## Tonight's run (no API key in this sandbox, so offline)

```bash
npm run matrix:estimate                         # full-matrix estimate, runs nothing
npm run matrix:smoke                            # haiku, 1 run, 3 bugs per agent: refused here (no key)
npm run matrix:smoke -- --offline               # same shape with the scripted agent, $0
```

The offline smoke result (scripted plan in place of Haiku, 1 run):

| Agent | Bugs | Recall | Precision | Cost |
|---|---|---|---|---|
| functional | F01, F06, F11 | 67% (missed F11, the accessibility bug) | 100% | $0 |
| redteam | A02, A03, A04 | 100% | 100% | $0 |

Reference results are committed in `docs/bug-hunt/results/`, so the tab has data on a fresh
clone:
- Scripted functional and red-team plans, 3 runs each, all 20 bugs.
- Both baselines.

Screenshots are kept for run 1 only, to keep the repo small.

## Full-showdown cost estimate (from `npm run matrix:estimate`)

| Plan | Expected | Worst case |
|---|---|---|
| 5 runs per config, $0.50 cap (Kevin's spec) | $10.43 | $18.05 |
| 2 runs per config, $0.50 cap | $4.17 | $7.22 |
| 3 runs per config, $0.50 cap | $6.26 | $10.83 (over) |
| 5 runs per config, $0.15 cap | $3.43 | $9.41 |

**How the numbers are worked out:**
- **Expected** assumes ~15k input tokens per step (half from cache) and ~500 output tokens
  per step, over 40 steps.
  - Sonnet and Opus reach the $0.50 cap under that assumption.
  - Haiku costs about $0.04 a run.
- **Worst case** assumes every run hits its cap, plus one oversized call. A model too cheap to
  reach the cap is bounded by 40 maximum-size calls instead.

These are planning numbers. Replace `ASSUMED` in `lib/bug-hunt/matrix.js` with measured usage
after the first real smoke run.

**The full 5-run matrix does not fit $10 in the worst case.** The runner says so and prints
two ways to fit:
- `--runs 2`, or
- `--max-usd 0.15`.

A lower cap mainly cuts Sonnet and Opus runs short. So the fairer choice is fewer runs at the
full cap, or Haiku at 5 runs plus Sonnet and Opus at 2.

## Keeping results away from agents

The results name the bugs, so a target server must not serve them. Three layers stop that:

1. **Agent targets run with `LEDGERLINE_ONLY=true`.** `/` redirects to `/bank/`, and every
   other path returns 404: the dashboard, `/api/*`, `/compliance/` and `/bug-hunt.html`.
2. **The Bug Hunt API is not mounted at all when `BUG_PROFILE` is on.**
3. **The agents' browser and `http_request` tools only accept paths under the target path**
   (`/bank/`).

Tests: `playwright/api/bug-manifest-hidden.spec.ts` and the sandbox block in
`playwright/unit/bug-hunt-matrix.spec.ts`.

## Proof

```bash
npm run test:showdown        # R36: runner, estimate, budget guard, API, tab (incl. axe)
```

**Tests that fail when the feature breaks:**
- Delete the over-budget check in `runMatrix`, and `refuses to start when the worst case is
  over budget` fails.
- Drop the matrix render, and `matrix lists all 20 bugs` fails.

## Interview talking points

- **Estimate before you spend.** An LLM benchmark can quietly cost hundreds of dollars. Print
  the expected cost and the worst case, and refuse to start when the worst case breaks the
  budget.
- **Show quality and cost on one chart.** The useful question is "which model finds the most
  bugs per dollar", not "which model is best".
- **The replay is the audit trail.** Every number on the leaderboard links back to the
  findings, screenshots and reasoning that produced it, so a reviewer can disagree with a
  verdict.
