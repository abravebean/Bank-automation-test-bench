// TRUST_PROXY (server.js) decides where req.ip comes from, and req.ip is the client the
// sign-in limit counts against (R30). A setting that believes the client's own
// X-Forwarded-For would let one client rotate that header and never be limited.
import { test, expect } from '@playwright/test';
import type { AddressInfo } from 'net';
import type { Server } from 'http';
// eslint-disable-next-line @typescript-eslint/no-require-imports
const express = require('express');
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { createBankRouter } = require('../../lib/demo-bank/router');
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { trustProxySetting } = require('../../lib/trust-proxy');

/** Ledgerline with test hooks off (as deployed), its app configured from a TRUST_PROXY value. */
async function startBankBehindProxy(trustProxyEnv: string) {
  const app = express();
  app.set('trust proxy', trustProxySetting(trustProxyEnv));
  app.use('/bank', createBankRouter({ testHooks: false, loginFailuresPerClient: 2 }));
  const server: Server = await new Promise((r) => {
    const s = app.listen(0, '127.0.0.1', () => r(s));
  });
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/bank/api`;
  return { base, close: () => new Promise((r) => server.close(r)) };
}

// One proxy hop: the client sends any X-Forwarded-For it likes, and the proxy appends the
// address it really saw (203.0.113.9), which is what reaches the app.
const signInViaProxy = (base: string, username: string, password: string, spoofed: string) =>
  fetch(`${base}/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': `${spoofed}, 203.0.113.9` },
    body: JSON.stringify({ username, password }),
  });

test.describe('TRUST_PROXY and the sign-in limit', { tag: '@R30' }, () => {
  test('TRUST_PROXY=1: a spoofed X-Forwarded-For can\'t buy more sign-in tries', async () => {
    const bank = await startBankBehindProxy('1');
    try {
      expect((await signInViaProxy(bank.base, 'p1', 'x', '10.0.0.1')).status).toBe(401);
      expect((await signInViaProxy(bank.base, 'p2', 'x', '10.0.0.2')).status).toBe(401);
      expect((await signInViaProxy(bank.base, 'demo_user', 'demo_pass', '10.0.0.3')).status).toBe(429);
    } finally {
      await bank.close();
    }
  });

  test('TRUST_PROXY=true is refused, because it trusts whatever the client sends', () => {
    expect(() => trustProxySetting('true')).toThrow(/TRUST_PROXY=true .*hop count/);
  });

  const accepted: [string | undefined, unknown][] = [
    [undefined, undefined], // not set: Express keeps trust proxy off
    ['', undefined],
    ['1', 1], // hop count
    ['2', 2],
    ['loopback', 'loopback'], // proxy addresses, passed through for Express
    ['10.0.0.0/8, 127.0.0.1', '10.0.0.0/8, 127.0.0.1'],
  ];
  for (const [env, setting] of accepted) {
    test(`TRUST_PROXY=${JSON.stringify(env)} becomes ${JSON.stringify(setting)}`, () => {
      expect(trustProxySetting(env)).toBe(setting);
    });
  }
});
