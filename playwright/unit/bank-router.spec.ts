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
