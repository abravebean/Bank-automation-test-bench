---
name: break-it
description: Check whether automated tests really catch bugs, by breaking the app on purpose in small ways and seeing if the tests fail. Use when asked if tests are any good, trustworthy or complete, after writing or generating tests, or for mutation testing of a JavaScript or TypeScript project (Playwright, Vitest, Jest and others).
---

# Break it

A passing test proves little until you have seen it fail. This skill makes one small, wrong change to the app at a
time (`<=` becomes `<`, a saved value is no longer saved), runs the tests, and puts the code back. A break that no
test notices is a **miss**: a bug like that could ship today.

## Before you start

1. Read the project's own instructions (`CLAUDE.md`, `README`, `package.json` scripts) to learn how tests run.
2. Choose the test command. It must:
   - run only the tests that cover the code being broken, because it runs once per break;
   - have retries off (Playwright `--retries=0`, Vitest `--retry=0`), or a retry can hide a miss;
   - start the app from the source files. A server that was already running, or a build made earlier, never sees the
     break. In Playwright, `reuseExistingServer` must be off or no server running;
   - stop at the first failure when it can (Playwright `-x`, Vitest `--bail 1`). It is faster and the answer is the same.
3. Never point it at tests that touch a live site, real accounts, or anything that sends, pays or deletes for real.

## Run it

Breaking what changed in this branch is the best start:

```sh
node "${CLAUDE_SKILL_DIR}/scripts/break-it.mjs" --test "npx playwright test tests/cart.spec.ts --retries=0 -x" --changed main
```

Or name the app files: `--files src/cart.ts src/prices.ts`. Add `--list` to see the breaks without running anything.

- Time is about (length of one test run) x (breaks + 4). Lower `--max` (default 20) rather than wait long.
- **Don't edit any file while it runs.** It changes app files in place and puts each one back.
- If it was killed, run it once with `--restore`, then check `git diff`.
- Exit code 0: all caught. 1: some missed. 2: it couldn't judge, and the message says why. If the tests fail or
  flicker on the working app, fix that first. No result means anything until they pass every time.

## Judge each miss

Read the code around every `MISSED` line and say which it is:

| Verdict | Means | Do |
|---|---|---|
| Real gap | A user or another part of the app would get a wrong result | Write a test |
| Harmless | The broken code does the same thing, such as `<` for `<=` where both sides give the same answer | Say why, no test |
| Covered elsewhere | Other tests, not in this command, catch it | Prove it: run `--only <id>` with those tests |

`NOT RUN` means the tests never load that file. That is one finding (nothing tests this file), not a list of misses.

A common real gap: a test that compares two values which both become `undefined`, so it still passes. Compare with a
known value instead.

## Close a real gap

1. Write or tighten one test through what a user or caller can see. State the correct result from the rules of the
   app, not from whatever the code returns now.
2. Prove it: run again with `--only <id>`. It must now say `caught`.
3. Run the whole test file on the unbroken app. It must pass.

Never change app code to make a break easier to catch, never weaken or skip a test, and never write a test that only
repeats the code. If the right behavior isn't clear, ask. If the new test fails on the unbroken app, you may have
found a real bug: report it rather than change the expected result.

## Report

Keep it short and plain:

- how many breaks were tried and caught, on which files;
- each real gap in one sentence a non-programmer follows ("no test would notice if the discount stopped applying"),
  and the test that closes it;
- harmless misses in one line, with the reason;
- what was not checked. The score covers only the breaks that were tried. It is not the share of all bugs.

## Limits

App code in JavaScript or TypeScript only, including JSX. Not Vue or Svelte files, or other languages. It cannot find
a feature that is missing, only tests that don't notice when existing code goes wrong.
