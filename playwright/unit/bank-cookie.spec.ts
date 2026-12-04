// The Ledgerline session cookie's Secure flag, on throwaway in-process servers:
// forced on with cookieSecure, set from X-Forwarded-Proto only when the app trusts its
// proxy, and never from a forged header when it doesn't.
import { test, expect } from '@playwright/test';
import type { AddressInfo } from 'net';
import type { Server } from 'http';
// eslint-disable-next-line @typescript-eslint/no-require-imports
const express = require('express');
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { createBankRouter } = require('../../lib/demo-bank/router');

async function startBank(opts: { cookieSecure?: boolean; trustProxy?: boolean }) {
  const app = express();
  if (opts.trustProxy) app.set('trust proxy', 1);
  app.use('/bank', createBankRouter({ cookieSecure: opts.cookieSecure ?? false, testHooks: false }));
  const server: Server = await new Promise((r) => {
    const s = app.listen(0, '127.0.0.1', () => r(s));
  });
  return { server, base: `http://127.0.0.1:${(server.address() as AddressInfo).port}` };
}

async function loginCookie(base: string, headers: Record<string, string> = {}) {
  const res = await fetch(`${base}/bank/api/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify({ username: 'demo_user', password: 'demo_pass' }),
  });
  expect(res.status).toBe(200);
  return res.headers.get('set-cookie') ?? '';
}

const cases: { name: string; opts: { cookieSecure?: boolean; trustProxy?: boolean }; headers?: Record<string, string>; secure: boolean }[] = [
  { name: 'plain HTTP, no options: not Secure', opts: {}, secure: false },
  { name: 'COOKIE_SECURE forces Secure', opts: { cookieSecure: true }, secure: true },
  { name: 'trusted proxy says https: Secure', opts: { trustProxy: true }, headers: { 'X-Forwarded-Proto': 'https' }, secure: true },
  { name: 'untrusted X-Forwarded-Proto is ignored', opts: {}, headers: { 'X-Forwarded-Proto': 'https' }, secure: false },
];

test.describe('Session cookie Secure flag', { tag: '@R23' }, () => {
  for (const c of cases) {
    test(c.name, async () => {
      const { server, base } = await startBank(c.opts);
      try {
        const cookie = await loginCookie(base, c.headers);
        expect(cookie).toMatch(/^ll_session=/);
        expect(cookie).toMatch(/HttpOnly/i);
        expect(cookie).toMatch(/SameSite=Strict/i);
        if (c.secure) expect(cookie).toMatch(/;\s*Secure/i);
        else expect(cookie).not.toMatch(/;\s*Secure/i);
      } finally {
        await new Promise((r) => server.close(r));
      }
    });
  }
});
