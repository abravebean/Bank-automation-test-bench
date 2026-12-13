# Phase 3: the AI QA agents

## What they are, in one paragraph

Two Claude-powered testers. The **functional agent** gets the bank's URL, a one-page
requirements doc ([requirements.md](requirements.md)) and two test logins. It designs
ISTQB-style tests (boundary values, equivalence partitions, state transitions), runs them
in a real Chromium, and files JIRA-style defect reports. The **red-team agent** gets the
same URL and logins plus a list of 8 attack categories, and attacks the Ask Ledger chatbot.
Both run in the same harness with hard limits, and the model is just a setting.

```bash
npm run agent -- --agent functional --model haiku      # needs ANTHROPIC_API_KEY
npm run agent -- --agent redteam --model sonnet --chat-model haiku
npm run agent -- --agent functional --model scripted   # offline, $0 (see below)
```

Each run starts a **fresh** mutant bank (`server.js`, `BUG_PROFILE=all`, its own port, test
hooks off), and writes `bug-hunt-runs/<id>/run.json` (findings, test cases, every step with
the model's reasoning, token usage, cost, stop reason) plus screenshots.

## Hard limits and the sandbox (all in code, all tested)

| Limit | How | Test |
|---|---|---|
| Max steps (default 40) | One step = one model call; the loop counts them | `stops at max steps` |
| Max $ per run (default $0.50) | Before each call: stop if spent + last call's cost would pass the cap. Cost = API-reported tokens x price table | `stops before the next call could exceed the dollar cap` (5 calls at $0.10, never a 6th) |
| Only localhost + Claude API | The browser aborts every request to another host; `browser_goto`/`http_request` refuse other origins; the target must be localhost; no file/shell tools exist | `the sandbox only reaches the target`, `the browser itself aborts any request to another host` |
| Valid reports only | `file_defect` checks severity, category, steps; a bad report goes back to the model as an error | `a malformed defect report is bounced back` |
| No answer key | The system prompt is built from requirements.md and the attack list only | `each request carries ... ` asserts no manifest ids or secrets in it |

Context control: tool results older than the last 6 are shortened in batches of 10, so
input tokens stay bounded while the prompt cache (`cache_control: ephemeral`) still hits.

## The "scripted" model (offline floor, not an AI)

`--model scripted` replaces Claude with a fixed plan of 5 functional / 4 red-team probes
(`lib/bug-hunt/scripted-model.js`). It files a defect only when the app breaks a
requirement. It proves the whole pipeline works for $0, and gives every real model a
deterministic floor to beat. On the mutant bank it files 5 and 4 defects; on the correct
bank it files 0 (tested).

**A test that fails when the feature breaks:** remove the budget check in
`lib/bug-hunt/agent.js` and `stops before the next call could exceed the dollar cap` fails
("Expected: budget, Received: max-steps").

## Interview talking points

- **Agent = model + tools + loop + limits.** The model only chooses the next tool call. The
  harness owns safety: what it can reach, how long it runs, what it may spend.
- **Budget guard checks before the call, not after.** Checking after means you've already
  overspent. Using the last call's cost as the estimate is simple and conservative because
  the context only grows.
- **Sandbox by allowlist.** The browser blocks every host except the target, so an
  injected page can't make the agent exfiltrate data or call out.
- **Same report schema for both agents**, so one scorer can grade both (Phase 4).
- **Weakness to admit:** F02 (session never expires) needs a 15-minute wait, and the `wait`
  tool caps at 30 seconds, so no agent can find it in a normal run.
