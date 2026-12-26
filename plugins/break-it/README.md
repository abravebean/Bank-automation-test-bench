# Break it

A [Claude Code](https://claude.com/claude-code) skill that answers "how do I know my tests work?" It breaks your app
in small ways, one at a time, and sees whether your tests notice. Then it helps you write the tests that were missing.

Works on JavaScript and TypeScript projects with any test command: Playwright, Vitest, Jest and others.

## Install

In Claude Code:

```
/plugin marketplace add abravebean/Bank-automation-test-bench
/plugin install break-it@kevin-tran-qa
```

Then ask: "Use break-it to check whether my checkout tests really work."

## Without Claude

The checker is one Node script (Node 20 or newer) with nothing to install:

```sh
node skills/break-it/scripts/break-it.mjs --test "npx playwright test tests/cart.spec.ts --retries=0 -x" --files src/cart.ts
```

Run it from your project's folder, with the path to the script. `--help` lists every option.

## What it found in its first two projects

| Project | Breaks tried | Caught | What the misses were |
|---|---|---|---|
| [Practice bank](https://bank.kevinvtran.dev/bank/) (`bank.js`) | 25 | 20 | 1 real gap: the test that money is never created or destroyed still passed when the total was missing. 2 were caught by other tests, 2 were harmless |
| [ApplyPilot](https://applypilot.kevinvtran.dev) (search code) | 25 | 22 | 1 real gap: nothing checked the exact 3% cutoff for offering a kind of job. 1 was caught by other tests, 1 was harmless |

## Safe by design

- The original file is saved before each break and put back after it, also when you press Ctrl+C. If the process is
  killed outright, the next run puts it back.
- Tests must pass several times on the working app first. If they flicker, it stops instead of guessing.
- After the last break the tests run once more on the restored app. If they fail, it says not to trust the result.

MIT license. Includes [@babel/parser](https://babeljs.io/docs/babel-parser) (MIT).
