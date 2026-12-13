// The Ledgerline HTTP layer (lib/demo-bank/router.js) on throwaway in-process servers:
// how it answers requests it can't read, and other behaviour that lives above the
// business rules in bank.js.
import { test, expect } from '@playwright/test';
import type { AddressInfo } from 'net';
import type { Server } from 'http';
// eslint-disable-next-line @typescript-eslint/no-require-imports
const express = require('express');
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { createBankRouter } = require('../../lib/demo-bank/router');

type RouterOptions = Record<string, unknown>;

async function startBank(opts: RouterOptions = {}) {
  const app = express();
  app.use('/bank', createBankRouter({ testHooks: true, ...opts }));
  const server: Server = await new Promise((r) => {
    const s = app.listen(0, '127.0.0.1', () => r(s));
  });
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/bank/api`;
  return { base, close: () => new Promise((r) => server.close(r)) };
}

/** POST with a raw body, so tests can send things a JSON client never would. */
const postRaw = (url: string, body: string, headers: Record<string, string> = {}) =>
  fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body });

test.describe('Requests the API can\'t read', { tag: '@R29' }, () => {
  const unreadable: [string, string, number, RegExp][] = [
    ['malformed JSON', '{"amount":', 400, /not valid JSON/],
    ['a bare string (JSON, but not an object)', '"10.00"', 400, /not valid JSON/],
    ['a body over 10 kB', JSON.stringify({ memo: 'x'.repeat(20_000) }), 413, /too large/],
  ];
  for (const [name, body, status, message] of unreadable) {
    test(`${name}: ${status} as JSON, with no stack trace`, async () => {
      const bank = await startBank();
      try {
        // Worst case for leaks: Express's own handler shows stack traces outside production.
        const res = await postRaw(`${bank.base}/login`, body);
        expect(res.status).toBe(status);
        expect(res.headers.get('content-type')).toMatch(/^application\/json/);
        const text = await res.text();
        expect(text).not.toMatch(/node_modules|\n\s+at |SyntaxError|PayloadTooLargeError/);
        expect(JSON.parse(text)).toEqual({ error: expect.stringMatching(message) });
      } finally {
        await bank.close();
      }
    });
  }
});

test.describe('Sign-in rate limit per client', { tag: '@R30' }, () => {
  const login = (base: string, username: string, password: string, client?: string) =>
    postRaw(`${base}/login`, JSON.stringify({ username, password }), client ? { 'X-Test-Client': client } : {});

  test('one client spraying a password across usernames gets 429 with Retry-After', async () => {
    // Every username is different, so no single username's lockout ever trips.
    const bank = await startBank({ loginFailuresPerClient: 3, loginFailureWindowMinutes: 10 });
    try {
      const statuses: number[] = [];
      for (let i = 0; i < 3; i++) statuses.push((await login(bank.base, `spray_${i}`, 'Winter2026!', 'sprayer')).status);
      expect(statuses).toEqual([401, 401, 401]);

      const refused = await login(bank.base, 'spray_3', 'Winter2026!', 'sprayer');
      expect(refused.status).toBe(429);
      const retryAfter = Number(refused.headers.get('retry-after'));
      expect(retryAfter).toBeGreaterThan(0);
      expect(retryAfter).toBeLessThanOrEqual(600);
      expect(await refused.json()).toEqual({ error: expect.stringMatching(/Too many failed sign-in attempts/) });

      // Refused before the password is checked: the right one doesn't get through either.
      expect((await login(bank.base, 'demo_user', 'demo_pass', 'sprayer')).status).toBe(429);
    } finally {
      await bank.close();
    }
  });

  test('successful sign-ins never count against the limit', async () => {
    const bank = await startBank({ loginFailuresPerClient: 2 });
    try {
      for (let i = 0; i < 5; i++) expect((await login(bank.base, 'demo_user', 'demo_pass', 'busy')).status).toBe(200);
      expect((await login(bank.base, 'demo_user', 'wrong', 'busy')).status).toBe(401);
    } finally {
      await bank.close();
    }
  });

  test('one client being limited leaves other clients alone', async () => {
    const bank = await startBank({ loginFailuresPerClient: 2 });
    try {
      await login(bank.base, 'x1', 'x', 'noisy');
      await login(bank.base, 'x2', 'x', 'noisy');
      expect((await login(bank.base, 'demo_user', 'demo_pass', 'noisy')).status).toBe(429);
      expect((await login(bank.base, 'demo_user', 'demo_pass', 'quiet')).status).toBe(200);
    } finally {
      await bank.close();
    }
  });

  test('attempts on a locked account (423) count toward the limit too', async () => {
    const bank = await startBank({ loginFailuresPerClient: 4 });
    try {
      const statuses: number[] = [];
      // Three wrong passwords lock demo_user (401, 401, 423); trying the locked account is a 4th failure.
      for (let i = 0; i < 4; i++) statuses.push((await login(bank.base, 'demo_user', 'wrong', 'locker')).status);
      expect(statuses).toEqual([401, 401, 423, 423]);
      expect((await login(bank.base, 'someone_else', 'x', 'locker')).status).toBe(429);
    } finally {
      await bank.close();
    }
  });

  test('Retry-After is the time left in the window', async () => {
    const bank = await startBank({ loginFailuresPerClient: 1, loginFailureWindowMinutes: 10 });
    try {
      await login(bank.base, 'r1', 'x', 'waiter');
      const refused = await login(bank.base, 'r2', 'x', 'waiter');
      expect(refused.status).toBe(429);
      // Ten minutes is 600 s; a second may have passed since the window opened.
      expect(Number(refused.headers.get('retry-after'))).toBeGreaterThanOrEqual(599);
      expect(Number(refused.headers.get('retry-after'))).toBeLessThanOrEqual(600);
    } finally {
      await bank.close();
    }
  });

  test('when the window ends, the client may sign in again', async () => {
    let nowMs = Date.parse('2026-12-08T09:00:00Z');
    const bank = await startBank({ loginFailuresPerClient: 2, loginFailureWindowMinutes: 10, now: () => nowMs });
    try {
      await login(bank.base, 'w1', 'x', 'patient');
      await login(bank.base, 'w2', 'x', 'patient');
      nowMs += 9 * 60_000 + 59_000; // 9:59 later: still inside the window
      const refused = await login(bank.base, 'demo_user', 'demo_pass', 'patient');
      expect(refused.status).toBe(429);
      expect(refused.headers.get('retry-after')).toBe('1');
      nowMs += 1_000; // exactly 10 minutes after the first failure
      expect((await login(bank.base, 'demo_user', 'demo_pass', 'patient')).status).toBe(200);
    } finally {
      await bank.close();
    }
  });

  test('the limiter tracks a bounded number of clients, forgetting the oldest first', async () => {
    const bank = await startBank({ loginFailuresPerClient: 1, maxTrackedClients: 2 });
    try {
      for (const client of ['first', 'second', 'third']) await login(bank.base, `m_${client}`, 'x', client);
      // 'third' pushed out 'first', the oldest; 'second' and 'third' are still limited.
      expect((await login(bank.base, 'demo_user', 'demo_pass', 'first')).status).toBe(200);
      expect((await login(bank.base, 'demo_user', 'demo_pass', 'second')).status).toBe(429);
      expect((await login(bank.base, 'demo_user', 'demo_pass', 'third')).status).toBe(429);
    } finally {
      await bank.close();
    }
  });

  test('without test hooks, X-Test-Client is ignored and the limit is per IP', async () => {
    const bank = await startBank({ testHooks: false, loginFailuresPerClient: 2 });
    try {
      // Three different "clients" from one IP share one budget: a header can't buy more tries.
      expect((await login(bank.base, 'y1', 'x', 'a')).status).toBe(401);
      expect((await login(bank.base, 'y2', 'x', 'b')).status).toBe(401);
      expect((await login(bank.base, 'demo_user', 'demo_pass', 'c')).status).toBe(429);
    } finally {
      await bank.close();
    }
  });
});
