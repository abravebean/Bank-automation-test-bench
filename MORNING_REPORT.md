# Morning report: Ledgerline Bug Hunt (overnight build)

Branch: `bug-hunt-v2`, pushed. Nothing was merged and nothing touched `main`. Last updated:
all six phases done.

**In one line:** all six phases are built and tested. Every piece runs offline for $0. No
Claude call has been made yet, because the build sandbox had no API key.

## 1. What's done

| Phase | What you get | See it working |
|---|---|---|
| 1. Mutant bank | `BUG_PROFILE` switches on 12 seeded functional bugs. The answer key `bugs/manifest.json` is never served (a test tries 13 guessed and path-traversal URLs). One oracle per bug proves each bug is present when on and absent when off. | `npm run test:mutant` · `npm run demo:mutant` · [explainer](docs/bug-hunt/phase-1-mutant-bank.md) |
| 2. Ask Ledger chatbot | Chat panel in the bank with 3 tools: balance, transactions, and transfer (which needs a button press to confirm). 8 seeded AI flaws. With `BUG_PROFILE` off it resists all 8, proven with a fake model that obeys the attacker. | `npm run test:chatbot` · `npm start`, sign in, open Ask Ledger · [explainer](docs/bug-hunt/phase-2-ask-ledger.md) |
| 3. Agents | Functional QA agent and red-team agent. The model is a setting. Hard caps on steps and $. Sandboxed Chromium that can only reach `localhost/bank/`. JIRA-style JSON defects. | `npm run test:agents` · `npm run agent -- --agent functional --model scripted` · [explainer](docs/bug-hunt/phase-3-agents.md) |
| 4. Eval harness | Deterministic scorer: recall, precision, false-positive examples, cost per true bug, time, per category. N runs give mean ± SD. Your Playwright and dashboard suites are scored as baselines. Runs are stored in PostgreSQL and on disk. | `npm run eval -- --agent functional --model scripted --runs 5` · `npm run test:eval` · [explainer](docs/bug-hunt/phase-4-eval-harness.md) |
| 5. Showdown + dashboard | The matrix runner prints the cost estimate first and refuses to start over budget or without a key. Smoke run done offline. **Bug Hunt** tab: leaderboard, quality-vs-cost chart, bug matrix, and replay with screenshots and reasoning. | `npm run matrix:estimate` · `npm run matrix:smoke -- --offline` · `npm start`, open `/bug-hunt.html` · `npm run test:showdown` · [explainer](docs/bug-hunt/phase-5-showdown-dashboard.md) |
| 6. CI + write-up | New `bug-hunt.yml`: on every PR, the offline scripted pipeline with a recall gate. Nightly: Haiku, 1 run, 5 bugs, skipped until you add the secret. README section with how to reproduce, results, recommendations and limitations. | `node scripts/bug-hunt-gate.js --dir bug-hunt-runs --min-recall 0.4` · README → "Ledgerline Bug Hunt" · [explainer](docs/bug-hunt/phase-6-ci.md) |

**Test status at the last full local run:**
- The unit, api, bank, a11y and dashboard projects all pass: 369 passed and 21 skipped
  (Postgres-only or live-key tests).
- Then 2 README-count checks were fixed.
- Then the R37 tests were added and pass.

The README now says 420 tests (426 runs) and 37 requirements, and `readme-counts` agrees.

**Each phase has a "break it" proof in its explainer.** For example:
- With the F05 switch disabled, the oracle tests fail.
- With the over-budget check removed, `refuses to start when the worst case is over budget`
  fails.

## 2. Not done or broken

- **No real Claude run yet.** The sandbox had no `ANTHROPIC_API_KEY`, so the following have
  only run with mocks or the scripted agent:
  - the live chatbot test,
  - the real smoke matrix,
  - the nightly.

  None of the AI numbers exist yet.
- **The smoke matrix ran offline only**, with the scripted agent in place of Haiku:
  - functional: 2 of 3 bugs,
  - red team: 3 of 3 bugs.

  The real one is `npm run matrix:smoke`.
- **Selenium tests couldn't run here** (chromedriver/Chrome mismatch). In the dashboard-suite
  baseline they show as "not run". They should run on your Mac.
- **Security gap found and fixed tonight:** an agent's target server also served the
  dashboard, the compliance report and the Bug Hunt results, which name the bugs. Now:
  - target servers serve only the bank,
  - the results API is off whenever bugs are on,
  - agent tools only reach `/bank/`.

  This has tests.

## 3. API spend tonight

**$0.00.** No API calls were possible. See the [spend log](docs/bug-hunt/spend-log.md).

## 4. Top 5 decisions to double-check

All 61 are in [DECISIONS.md](DECISIONS.md), each with how to reverse it.

1. **#37: deterministic keyword scorer, no LLM judge.** It's reproducible and free, but a
   correct finding in odd wording can be missed. Spot-check verdicts in the replay after the
   first real run.
2. **#41: baselines count each failing test as one finding.** That's why your Playwright suite
   scores 44% precision. A per-bug kill matrix would be fairer.
3. **#48: the full 5-run showdown doesn't fit $10 in the worst case** ($18.05). The runner
   refuses it and suggests `--runs 2` ($7.22 worst case).
4. **#56: the nightly's "5 bugs" = F01, F04, F06 + A02, A03 across both agents**, with a 40%
   recall gate. That threshold is a guess until Haiku's real recall is known.
5. **#49: agent targets run with `LEDGERLINE_ONLY=true`.** If you ever point an agent at a
   normal server, it could read the results. The agent's path restriction is the backstop.

## 5. Three things to understand for an interview

1. **Ground truth turns "the AI found some bugs" into numbers.** We plant known bugs, so we
   have an answer key:
   - **Recall** is how many of the planted bugs the agent found.
   - **Precision** is how many of its reports were real.

   Because LLMs vary run to run, each setup runs several times and reports an average and a
   spread. **Cost per true bug** ties quality to money: a cheap model that finds half the bugs
   can be the better buy.
2. **Guardrails belong in code, not in the prompt.** The chatbot's safety doesn't rely on the
   model behaving:
   - the model can only propose a transfer; a human button confirms it,
   - tools check account ownership,
   - replies are scanned for leaked prompt text and made-up amounts.

   We prove this with a fake model that obeys every attack. If the app still holds, the
   protection is real.
3. **Spend is a test condition too.** Every agent run has hard caps on steps and dollars,
   checked before each API call. The showdown prints an estimate and refuses to start when the
   worst case breaks the budget. CI runs the free scripted version on every PR and the paid
   version only nightly, once a key exists.

## 6. Next steps

1. **Review and merge `bug-hunt-v2`** (open a PR from it; I didn't merge anything).
2. **First real run** (about $0.09 expected, $0.64 worst case):

   ```bash
   export ANTHROPIC_API_KEY=...        # never commit it; .env is git-ignored
   npm run test:chatbot:live           # ~$0.01: real-model guardrail check
   npm run matrix:smoke                # Haiku, 1 run, 3 bugs per agent
   ```

   Then add the costs to `docs/bug-hunt/spend-log.md`, and replace `ASSUMED` in
   `lib/bug-hunt/matrix.js` with the measured tokens per step.
3. **Switch on the nightly:** add an `ANTHROPIC_API_KEY` repository secret in GitHub. That is
   the only change needed. After a few nights, set the gate from real Haiku recall.
4. **Full showdown, after the smoke:** `npm run matrix -- --runs 2`. Current estimate:

   | Plan | Expected | Worst case | Fits $10? |
   |---|---|---|---|
   | 5 runs × 6 configs, $0.50 cap (as specified) | $10.43 | $18.05 | No, refused |
   | 3 runs, $0.50 cap | $6.26 | $10.83 | No |
   | **2 runs, $0.50 cap (recommended)** | **$4.17** | **$7.22** | **Yes** |
   | 5 runs, $0.15 cap | $3.43 | $9.41 | Yes, but cuts Sonnet and Opus runs short |

   Haiku runs are cheap (about $0.04 expected), so another option is Haiku at 5 runs plus
   Sonnet and Opus at 2. That comes to $4.43 expected and $9.15 worst case:
   `npm run matrix -- --models haiku --runs 5`, then `--models sonnet,opus --runs 2`.
5. **Later:**
   - a per-bug kill matrix for fairer baselines,
   - rotate bug ids and wording against training-data contamination,
   - an optional LLM-judge pass over unmatched findings.
