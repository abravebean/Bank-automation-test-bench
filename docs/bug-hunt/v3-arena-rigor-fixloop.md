# Bug Hunt v3: the bank fights back, scores you can trust, and fixes that prove themselves

Three additions on top of phases 1 to 6. Everything here runs offline for $0. **No Claude model
has run any of it yet**: the build had no `ANTHROPIC_API_KEY`, so the hunter and the fixer are
the scripted stand-ins (fixed test plans and hand-written fixes, not AI). The numbers below are
from those stand-ins and say so.

Requirements: R38 (arena), R39 (statistics and replay), R40 (fix loop).

## 1. The arena: the bank fights back (R38)

**Problem.** A fixed set of 20 seeded bugs can be memorised: by a model trained on this public
repo, or by a test plan written against it. The scripted hunter is the proof: it finds 5 of the
12 seeded functional bugs, because it was written to.

**What it does.** A planter plants bugs into a fresh bank at run time, a hunter hunts them, and
every bug that slips through teaches the planter what to plant next.

- **11 defect operators, 26 variants** (`lib/bug-hunt/arena/operators.js`): lockout threshold,
  username enumeration by status code or by lockout, session that survives sign-out, floating-
  point rounding above an amount, raised daily limit, memo truncation, $0.00 transfers,
  overdraft margin, transfers to someone else's account, and a Unicode minus sign that sneaks a
  negative amount past validation. They are switched on with `GENERATED_BUGS`
  (`lib/demo-bank/generated-bugs.js`), one hook each in `bank.js`.
- **Every plant is proven live before it counts.** Its oracle must see it with the bug on and
  not see it with the bug off, each on a fresh bank. A plant no oracle can see is thrown away and
  reported, never scored.
- **Opaque ids and varied wording.** Ids are random (`FG-7K2QXA`); titles come from templates.
- **Planter policies** (`planter.js`): `adaptive` (Thompson sampling: a Beta belief per operator
  about how likely it is to escape, and a preference for parameter values not yet caught),
  `random` (the control arm) and `claude` (a model picks from the catalog; its picks are
  validated and anything invalid is replaced and noted).
- **A growing benchmark.** Every escaped bug goes into `escaped.json`, and
  `--bench escaped.json --hunter <model>` re-runs any hunter against that set.

**What it showed (scripted hunter, 12 rounds, seed 1, `npm run arena:compare`):** the scripted
hunter caught 1 of 36 adaptive plants and 2 of 36 random plants. It only catches the lockout
variant, because that is the only one its fixed probes happen to touch. That is the
memorisation problem made visible: 42% recall on the seeded bugs, about 3 to 6% on bugs it
hasn't seen. The scripted hunter is too weak to show the planter learning, so learning is
tested against a **simulated** hunter with fixed catch rates (auth 90%, money 50%, validation
10%) over 30 rounds × 20 seeds (`npm run arena:simulate`): adaptive plants escaped 71.0%
(95% CI 68.9-73.0%), random plants 42.6% (40.3-44.9%). These are simulation numbers about the
planter's learning rule, not about any real hunter.

**Break it** (each was tried, and the named test failed): make the adaptive policy use `randomOrder()` and
`learns: against a simulated hunter...` fails. Remove the `lockout-threshold` hook in `bank.js`
and `every variant is live` fails.

## 2. Scores you can trust (R39)

**Intervals, not just mean ± SD** (`lib/bug-hunt/stats.js`, all seeded so every number
reproduces):
- mean recall across runs: 95% percentile bootstrap interval;
- pooled recall and each bug's detection rate (found in k of n runs): 95% Wilson interval,
  which behaves at 0 and n where mean ± 2·SD doesn't;
- A vs B (`npm run compare -- --a <eval dir> --b <eval dir>`): per-bug difference in detection
  rate, a paired bootstrap interval and an exact sign test.

A caveat in the summary: with fewer than 5 runs it says the interval isn't useful. The pooled
Wilson interval treats bug × run as independent trials, which is optimistic when the same
config reruns the same bugs; the per-run bootstrap interval is the conservative one.

**Fresh-browser reproduction** (`lib/bug-hunt/replay.js`, `eval --verify`). The scorer gives
credit for wording; replay checks the agent actually observed the bug. For each true positive
it replays the agent's own tool calls, up to the report, in a new browser against new banks:
the matched bug alone on (twice) and all bugs off (twice). A find is *reproduced* when some call
is stable on each side and different between them. Running each side twice filters out noise
(random account numbers, pages snapshotted mid-render). Results are reported as *verified
recall* next to claimed recall, and the CI gate now counts only verified finds.

**What it showed:** all 9 scripted finds (5 functional, 4 red team) reproduce. A report with
the right words but no evidence (the agent only looked at the sign-in page) does not.

**Break it:** make `verifyFinding` return `reproduced: true` unconditionally and
`a lucky report does not` fails. The noise control earned its place: before the second
replay of each side and the wait for the page to settle were added, that same test failed
intermittently, because a snapshot taken mid-render looked like a difference.

## 3. Find, fix, verify (R40)

For every true-positive report, a fixer proposes search-and-replace edits plus a regression
test written as an HTTP spec (data, not code, so model-written tests never execute
model-written code). `lib/bug-hunt/fixer/verify-fix.js` then checks, in a throwaway copy of the
repo:

| Stage | Passes when |
|---|---|
| proposed | edits and a well-formed regression spec came back |
| guarded | only allowed files change (`bank.js`, `router.js`; chatbot files for red-team finds). Never `bugs.js`, tests or the harness |
| applies | each edit matches exactly once and the diff applies with `git apply` |
| failToPass | the regression test fails on the current code and passes on the patched code, both with every bug on |
| bugGone | the hidden oracle (`playwright/support/bug-oracles.ts`) no longer sees the reported bug |
| noCollateral | every other seeded bug is still observable with all on, and none with all off |
| passToPass | the bank's unit suites still pass on the patched copy |

The fixer never sees the oracle, the manifest or the bug id. The **scripted fixer is a
stand-in that does see the bug id** (it is a lookup table of 5 hand-written fixes), so it
proves the gates, not fixing skill. `--fixer haiku` is the real one.

**Break it** (tried): skip the "already passes on the unfixed code" check, or the collateral
check, and the matching bad-fixer test fails.

**What it showed:** the scripted fixer's 5 fixes for the 5 functional finds pass all 7 stages.
Six deliberately bad fixes are each stopped at the stage meant to catch them: editing
`bugs.js` (guarded), an edit that doesn't match (applies), a regression test that already
passes (failToPass), a fix that fixes nothing (failToPass), "fixing" by switching every bug off
(noCollateral), and a fix that also halves the memo limit (passToPass).

**Known limitation:** seeded bugs live behind visible switches (`this.bugs.has(BUG.X)`) with
comments, so fixing a seeded bug is easier than fixing a real one. Fixing arena-planted bugs
would be the harder test; the loop takes seeded bugs only for now, because the hidden oracles
it relies on exist for those.

## How to reproduce

```bash
npm ci && npx playwright install chromium
npm run arena:compare                          # adaptive vs random planter, 12 rounds, scripted hunter, $0
npm run arena:simulate                         # planter learning check, simulated hunter, $0
npm run eval -- --agent functional --model scripted --runs 5 --verify
npm run fixloop -- --run bug-hunt-runs/eval-<...>-functional-scripted/run-1/scored.json --fixer scripted
npm run test:arena && npm run test:rigor && npm run test:fixloop

# With a key (each prints its worst case first):
export ANTHROPIC_API_KEY=...
npm run eval -- --agent functional --model haiku --runs 5 --verify     # ~5 × $0.04 expected, $0.50 cap each
npm run fixloop -- --run <that run>/scored.json --fixer haiku --max-usd 0.05
npm run arena -- --rounds 6 --hunter haiku --max-usd-per-run 0.10 --max-usd 0.60
npm run arena -- --rounds 6 --policy claude --planter-model haiku       # a model plants, scripted hunter
npm run arena -- --bench <arena dir>/escaped.json --hunter haiku
```
