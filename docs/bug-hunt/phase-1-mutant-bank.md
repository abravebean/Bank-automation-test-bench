# Phase 1: the mutant bank

## What it is, in one paragraph

To measure how good an AI tester is, you need an app with bugs you already know about,
so you can count which ones it found. Ledgerline is normally a correct bank. Setting
`BUG_PROFILE=all` (or a list like `BUG_PROFILE=F01,F07`) switches on 12 realistic, known
defects. The answer key for those defects (`bugs/manifest.json`) stays in the repo for the
scorer and is never served, so an agent that only gets the app's URL can't cheat.

## How it works

| Piece | File | What it does |
|---|---|---|
| The switch | `lib/demo-bank/bugs.js` | Parses BUG_PROFILE into a set of active ids. Unknown id = server won't start. |
| API bugs | `lib/demo-bank/bank.js` | Each bug is one `if (this.bugs.has(BUG.X))` at the exact line a real developer could get wrong (`>=` vs `>`, float math, a skipped ownership check). |
| Browser bugs | `lib/demo-bank/ui-mutations.js` | Serves an edited copy of `app.js` / `index.html`. Disk files stay correct; the served code has no hint where the bug is. |
| Answer key | `bugs/manifest.json` | id, title, category, severity, CWE/WCAG, repro steps, expected vs actual, keywords for matching. |
| Proof | `playwright/support/bug-oracles.ts` | One automated check per bug: "can I see this bug on this bank?" |

## The 12 bugs

| id | category | severity | bug | found via |
|---|---|---|---|---|
| F01 | auth | high | No lockout after 3 failed sign-ins | API + UI |
| F02 | auth | high | Session never expires | API + UI (needs a 15-min wait) |
| F03 | auth | medium | Sign-in error says whether the username exists | API + UI |
| F04 | auth | critical | Another customer's history readable by account id (IDOR) | API + UI |
| F05 | money | high | $0.29 moves as $0.28 (floating-point truncation) | API + UI |
| F06 | validation | critical | Negative amounts accepted, money moves backwards | API + UI |
| F07 | money | high | Double-click Transfer posts twice | API + UI |
| F08 | money | high | Daily $2,500 limit checked per transfer, not per day | API + UI |
| F09 | money | medium | Transferring exactly the full balance is refused | API + UI |
| F10 | validation | medium | Memo rendered as HTML in history | UI only |
| F11 | accessibility | medium | Amount field has no accessible name | UI only |
| F12 | ui | medium | Receipt shows the two new balances swapped | UI only |

## How it's proven (run it yourself)

```bash
npm run test:mutant          # 78 tests: parser, manifest, 12 bugs x {off, only-this, all}, side effects, hidden manifest, browser
npm run demo:mutant          # starts the bank with BUG_PROFILE=all and shows four bugs over HTTP
bash scripts/mutant-bank-demo.sh off   # same calls against the correct bank
```

The key test is a 3-way table per bug: with BUG_PROFILE off the oracle must say "absent",
with only that bug on it must say "present", and with all 12 on it must still say
"present" (one bug doesn't hide another). A separate test turns each bug on alone and
checks the other 11 oracles stay clean, so no bug leaks side effects into another.

**A test that fails when the feature breaks:** disable the F05 switch in `bank.js` and
`F05 with BUG_PROFILE=F05: present` and `F05 with BUG_PROFILE=all: present` fail
("Expected: true, Received: false").

## Interview talking points

- **Why seed bugs?** Recall and precision need ground truth. Real bug trackers don't
  give you a complete list of what's broken; a seeded app does. This is mutation testing
  turned around: instead of grading tests by the bugs they catch in code, we grade testers.
- **Why is the answer key safe?** Agents only get a URL. The manifest isn't under any
  static folder, isn't in the Docker image, and a test spawns the real server and tries
  12 guessed and path-traversal URLs. The served mutant code is also checked for hints.
- **Why opaque ids and no comments in served code?** An agent reading `app.js` in its
  browser shouldn't see "BUG F10 here". Ids are meaningless on purpose.
- **Why fail loudly on a typo?** If `BUG_PROFILE=F1` silently meant "no bugs", a
  benchmark run would report 0% recall and nobody would know why.
- **Weakness to admit:** the repo is public, so a model trained on it later could
  "remember" the bugs. Phase 6's limitations section covers this.
