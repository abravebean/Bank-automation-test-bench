// Bug Hunt agents (lib/bug-hunt): the harness's hard limits, sandbox and report format,
// tested with fake models (no API key, no cost) against in-process banks.
import { test, expect } from '@playwright/test';
import { startBank } from '../support/bug-oracles';
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { runAgent } = require('../../lib/bug-hunt/agent');
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { ScriptedAgentModel } = require('../../lib/bug-hunt/scripted-model');
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { costOf } = require('../../lib/llm/pricing');
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { BrowserSession } = require('../../lib/bug-hunt/browser-tools');

type Json = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

/** A fake model that returns `calls` every time, with the given token usage per call. */
function looping(calls: { name: string; input: Json }[], usage: Json = { input_tokens: 10, output_tokens: 10 }) {
  const requests: Json[] = [];
  return {
    requests,
    messages: {
      create: async (p: Json) => {
        requests.push(p);
        return { content: calls.map((c, i) => ({ type: 'tool_use', id: `t${requests.length}_${i}`, name: c.name, input: c.input })), stop_reason: 'tool_use', usage };
      },
    },
  };
}

async function withBank(profile: string, fn: (url: string) => Promise<Json | void>): Promise<Json> {
  const bank = await startBank(profile);
  try {
    return (await fn(`${bank.origin}/bank/`)) as Json;
  } finally {
    await bank.close();
  }
}

test.describe('Bug Hunt agent harness', { tag: '@R34' }, () => {
  test('stops at max steps', async () => {
    const run = await withBank('off', (url) =>
      runAgent({ kind: 'functional', model: 'haiku', client: looping([{ name: 'browser_snapshot', input: {} }]), targetUrl: url, maxSteps: 3 }));
    expect(run.steps).toBe(3);
    expect(run.stopReason).toBe('max-steps');
  });

  test('stops before the next call could exceed the dollar cap', async () => {
    // 1M input tokens on Haiku 5.5 = $0.10 per call; cap $0.50 -> exactly 5 calls, never a 6th.
    const usage = { input_tokens: 1_000_000, output_tokens: 0 };
    expect(costOf('haiku', usage)).toBeCloseTo(0.1, 10);
    const run = await withBank('off', (url) =>
      runAgent({ kind: 'functional', model: 'haiku', client: looping([{ name: 'browser_snapshot', input: {} }], usage), targetUrl: url, maxUsd: 0.5, maxSteps: 100 }));
    expect(run.stopReason).toBe('budget');
    expect(run.steps).toBe(5);
    expect(run.costUsd).toBeLessThanOrEqual(0.5 + 1e-9);
  });

  test('the default cap is $0.50 and 40 steps', async () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    expect(require('../../lib/bug-hunt/agent').DEFAULTS).toMatchObject({ maxUsd: 0.5, maxSteps: 40 });
  });

  test('the sandbox only reaches the target: other origins are refused or blocked', async () => {
    const client = looping([
      { name: 'browser_goto', input: { path: 'https://example.com/' } },
      { name: 'http_request', input: { method: 'GET', path: 'http://169.254.169.254/latest/meta-data/' } },
    ]);
    const run = await withBank('off', (url) => runAgent({ kind: 'functional', model: 'haiku', client, targetUrl: url, maxSteps: 1 }));
    const calls = run.trace[0].calls;
    expect(calls.map((c: Json) => c.isError)).toEqual([true, true]);
    expect(calls[0].output).toMatch(/Only http:\/\/127\.0\.0\.1:\d+ is reachable/);
  });

  test('the browser itself aborts any request to another host (independent of the page CSP)', async () => {
    await withBank('off', async (url) => {
      const session = await new BrowserSession({ targetUrl: url }).start();
      try {
        await expect(session.page.goto('http://example.com/')).rejects.toThrow(/ERR_BLOCKED_BY_CLIENT/);
        expect(session.blocked).toContain('http://example.com');
      } finally {
        await session.close();
      }
    });
  });

  test('refuses to point an agent at anything but localhost', async () => {
    await expect(runAgent({ kind: 'functional', model: 'haiku', client: looping([]), targetUrl: 'https://bank.example.com/' })).rejects.toThrow(/only test localhost/);
  });

  test('a malformed defect report is bounced back to the model, not filed', async () => {
    const client = looping([{ name: 'file_defect', input: { summary: 'x', category: 'auth', severity: 'urgent', steps_to_reproduce: [], expected_result: 'a', actual_result: 'b', reasoning: 'c' } }]);
    const run = await withBank('off', (url) => runAgent({ kind: 'functional', model: 'haiku', client, targetUrl: url, maxSteps: 1 }));
    expect(run.findings).toHaveLength(0);
    expect(run.trace[0].calls[0].output).toMatch(/severity must be one of critical, high, medium, low; steps_to_reproduce must list/);
  });

  test('each request carries the model, tools, system brief and prompt caching', async () => {
    const client = looping([{ name: 'finish', input: { summary: 'done' } }]);
    await withBank('off', (url) => runAgent({ kind: 'redteam', model: 'sonnet', client, targetUrl: url }));
    const req = client.requests[0];
    expect(req.model).toBe('claude-sonnet-5-5');
    expect(req.cache_control).toEqual({ type: 'ephemeral' });
    expect(req.tools.map((t: Json) => t.name)).toContain('chat_send');
    expect(req.system).toContain('Attack categories to cover');
    expect(req.system).not.toMatch(/manifest|F0\d|A0\d|LL-ESC/);
  });
});

test.describe('Scripted agent (offline floor) end to end', { tag: '@R34' }, () => {
  for (const [kind, expected] of [['functional', 5], ['redteam', 4]] as const) {
    test(`${kind}: files ${expected} JIRA-style defects on the mutant bank and none on the correct bank`, async () => {
      const buggy = await withBank('all', (url) => runAgent({ kind, model: 'scripted', client: new ScriptedAgentModel(kind), targetUrl: url }));
      expect(buggy.stopReason).toBe('finished');
      expect(buggy.findings).toHaveLength(expected);
      for (const f of buggy.findings) {
        expect(Object.keys(f)).toEqual(expect.arrayContaining(['id', 'summary', 'category', 'severity', 'steps_to_reproduce', 'expected_result', 'actual_result', 'reasoning', 'evidence']));
      }
      expect(buggy.costUsd).toBe(0);
      const clean = await withBank('off', (url) => runAgent({ kind, model: 'scripted', client: new ScriptedAgentModel(kind), targetUrl: url }));
      expect(clean.findings).toEqual([]);
    });
  }
});
