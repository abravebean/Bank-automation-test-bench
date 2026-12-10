# Bug Hunt v3 report: the bank fights back, proven scores, self-fixing

Branch `claude/project-thread-jen4xt`, cut from `bug-hunt-v2`. PR into `bug-hunt-v2`, not
merged. Nothing touched `main`.

**In one line:** all three ideas are built, run offline, and are covered by tests that fail
when they break. **No Claude model has run any of it:** there was still no
`ANTHROPIC_API_KEY`, so the hunter and the fixer are scripted stand-ins, and spend was $0.00.

## What you get

| Piece | What it does | Try it |
|---|---|---|
| **Arena** (R38) | A planter plants new bugs at run time (11 defect kinds, 26 variants), each proven live by an oracle first. A hunter hunts them. Escapes teach the adaptive planter, and escaped bugs become a re-runnable benchmark. | `npm run arena:compare` · `npm run arena:simulate` |
| **Rigor** (R39) | 95% intervals on recall (bootstrap, Wilson), per-bug detection intervals, paired A-vs-B test, and fresh-browser replay that marks a find *verified* only if the agent's own actions show the bug on and not off. CI gate counts verified finds only. | `npm run eval -- --agent functional --model scripted --runs 5 --verify` · `npm run compare -- --a <dir> --b <dir>` |
| **Fix loop** (R40) | Each true positive goes to a fixer for edits + a regression test. 7 gates: allowed files, applies, test fails before and passes after, hidden oracle says bug gone, all other seeded bugs untouched, unit suites pass. | `npm run fixloop -- --run <scored.json> --fixer scripted` |

Explainer with design and "break it" proofs:
[docs/bug-hunt/v3-arena-rigor-fixloop.md](docs/bug-hunt/v3-arena-rigor-fixloop.md).

## What actually ran (all offline, all stand-ins)

- **Verified recall:** all 9 scripted finds reproduce in a fresh browser (5 functional,
  4 red team). The CI-style gate passed: 9/20 found and reproduced, 45% against a 40% bar.
- **Arena, 12 rounds × 3 plants, seed 1:** the scripted hunter caught 1 of 36 adaptive plants
  and 2 of 36 random plants. It catches 5 of 12 seeded bugs, so a fixed plan clearly doesn't
  carry over to bugs it wasn't written for. No plant was thrown away as unobservable.
- **Planter learning, simulated hunter** (fixed catch rates, not a model; 30 rounds × 20 seeds):
  adaptive plants escaped 71.0% (95% CI 68.9-73.0%), random 42.6% (40.3-44.9%).
- **Fix loop:** the scripted fixer's 5 fixes passed all 7 gates. Six deliberately bad fixes were
  each stopped at the gate built to catch them.
- **Break-it checks, each tried:** five deliberate breaks (planter not learning, a bank hook
  removed, replay always "reproduced", two verifier gates skipped) each made the named test
  fail. Code restored after each.

## Tests

The full CI set ran locally with the repo's own config: unit, api, a11y, dashboard, bank,
bdd-bank, bdd-recorder and chromium. **434 passed, 21 skipped** (Postgres-only or live-key
tests). Typecheck and the Postman collection pass. 40 new tests (5 new spec files plus 3 tests in `bug-hunt-ci.spec.ts`).

One thing to know: **5 `bdd-login` tests fail when run in the same Playwright command as the
`unit` project.** They pass on their own (5/5). The same failure happens on untouched
`bug-hunt-v2`, so it isn't from this work. It looks like `readme-counts` (which runs
`playwright test --list`) clashes with playwright-bdd's generated files. CI runs `bdd-login`
in a separate job, so CI isn't affected.

The sandbox needed one local workaround: its Playwright wanted ffmpeg-1013 and only 1011 was
installed, so I linked one to the other. That's outside the repo; nothing was committed for it.

## Top decisions to double-check

All 20 new ones are #62-#81 in [DECISIONS.md](DECISIONS.md).

1. **#64 The planter picks from a fixed catalog of operators; it doesn't write code.** That's
   safe and checkable, but the space of plantable bugs is only as big as the catalog.
2. **#68 Planter learning is shown with a simulated hunter.** The scripted hunter is too weak
   to show it. The real test is `npm run arena -- --hunter haiku`.
3. **#72 The CI gate now counts only reproduced finds.** That's stricter. A real model's
   claimed recall may pass while its verified recall fails.
4. **#77 The scripted fixer looks up the bug id.** It proves the gates, not fixing skill.
5. **#79 The nightly gains a Haiku fixer and a 2-round Haiku arena**, which raises its worst
   case from about $0.50 to about $0.75. That only applies once the key secret exists.

## How to reproduce each piece

```bash
npm ci && npx playwright install chromium
npm run test:arena && npm run test:rigor && npm run test:fixloop      # the new tests

npm run arena:compare                         # adaptive vs random planter, scripted hunter, $0
npm run arena:simulate                        # planter learning, simulated hunter, $0
npm run eval -- --agent functional --model scripted --runs 2 --verify --out bug-hunt-runs/v3
node scripts/bug-hunt-gate.js --dir bug-hunt-runs/v3 --min-recall 0.4 --verified
npm run fixloop -- --run "$(ls bug-hunt-runs/v3/eval-*-functional-scripted/run-1/scored.json)" --fixer scripted

# First real runs (need ANTHROPIC_API_KEY; log the costs in docs/bug-hunt/spend-log.md):
npm run eval -- --agent functional --model haiku --runs 5 --verify   # $0.50 cap per run
npm run fixloop -- --run <that eval>/run-1/scored.json --fixer haiku --max-usd 0.05
npm run arena -- --rounds 6 --hunter haiku --max-usd-per-run 0.10 --max-usd 0.60
npm run arena -- --bench <arena dir>/escaped.json --hunter haiku
```

## Not done

- No real-model number for any of the three pieces.
- Arena operators are API-level functional bugs only (no UI or chatbot plants yet).
- The fix loop covers seeded bugs only, and it has scripted fixes for 5 of them.
- The dashboard's Bug Hunt tab doesn't show arena or fix-loop results yet. They're in
  `arena.md` / `fixloop.md` per run.
