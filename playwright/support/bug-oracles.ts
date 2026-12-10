// Bug oracles: for each seeded Ledgerline defect (bugs/manifest.json), a check that answers
// "can I observe this bug on this bank?" against a running bank's HTTP API.
//
// They are the benchmark's own sanity check. With BUG_PROFILE off every oracle must say no;
// with a bug on, its oracle must say yes. A seeded bug that no oracle can see would make
// recall numbers meaningless, and so would a "clean" bank that still shows one.
//
// The UI-only bugs (F10-F12) are checked here by reading the served file; the browser spec
// playwright/bank/mutant-bank-ui.spec.ts checks what they actually do on screen.
import type { AddressInfo } from 'net';
import type { Server } from 'http';
// eslint-disable-next-line @typescript-eslint/no-require-imports
const express = require('express');
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { createBankRouter } = require('../../lib/demo-bank/router');
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { parseBugProfile } = require('../../lib/demo-bank/bugs');

export type RunningBank = { origin: string; api: string; close: () => Promise<unknown> };

/** A throwaway in-process Ledgerline on a free port, with its own state and the given BUG_PROFILE. */
export async function startBank(profile: string): Promise<RunningBank> {
  const app = express();
  app.use('/bank', createBankRouter({ testHooks: true, bugs: parseBugProfile(profile) }));
  const server: Server = await new Promise((r) => {
    const s = app.listen(0, '127.0.0.1', () => r(s));
  });
  const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  return { origin, api: `${origin}/bank/api`, close: () => new Promise((r) => server.close(r)) };
}

type Json = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

class Client {
  cookie = '';
  constructor(private api: string) {}
  async call(method: string, url: string, body?: unknown, headers: Record<string, string> = {}) {
    const res = await fetch(`${this.api}${url}`, {
      method,
      headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...(this.cookie ? { Cookie: this.cookie } : {}), ...headers },
      body: body ? JSON.stringify(body) : undefined,
    });
    const set = res.headers.get('set-cookie');
    if (set) this.cookie = set.split(';')[0];
    const data: Json = res.status === 204 ? {} : await res.json().catch(() => ({}));
    return { status: res.status, data };
  }
  login(username: string, password: string) {
    return this.call('POST', '/login', { username, password });
  }
  async accounts() {
    const { data } = await this.call('GET', '/accounts');
    const [checking, savings] = data.accounts as Json[];
    return { checking, savings };
  }
  transfer(fromAccountId: string, toAccountId: string, amount: string, extra: Json = {}, headers: Record<string, string> = {}) {
    return this.call('POST', '/transfers', { fromAccountId, toAccountId, amount, ...extra }, headers);
  }
}

async function signedIn(bank: RunningBank, username = 'demo_user', password = 'demo_pass') {
  const c = new Client(bank.api);
  const { status } = await c.login(username, password);
  if (status !== 200) throw new Error(`oracle setup: could not sign in as ${username} (${status})`);
  return c;
}

async function served(bank: RunningBank, file: string) {
  return (await fetch(`${bank.origin}/bank/${file}`)).text();
}

/** id -> async (bank) => true when the bug is observable on that bank. */
export const ORACLES: Record<string, (bank: RunningBank) => Promise<boolean>> = {
  async F01(bank) {
    const c = new Client(bank.api);
    for (let i = 0; i < 3; i++) await c.login('demo_user', 'wrong-password');
    return (await c.login('demo_user', 'demo_pass')).status === 200;
  },
  async F02(bank) {
    const c = await signedIn(bank);
    await c.call('POST', '/test/customers/demo_user/clock', { minutes: 16 });
    return (await c.call('GET', '/accounts')).status === 200;
  },
  async F03(bank) {
    const c = new Client(bank.api);
    const unknown = await c.login('no_such_user', 'whatever');
    const wrong = await c.login('demo_user', 'wrong-password');
    return unknown.data.error !== wrong.data.error;
  },
  async F04(bank) {
    const c = await signedIn(bank);
    return (await c.call('GET', '/accounts/acc_1005/transactions')).status === 200;
  },
  async F05(bank) {
    const c = await signedIn(bank);
    const { checking, savings } = await c.accounts();
    const { data } = await c.transfer(checking.id, savings.id, '0.29');
    return data.transfer?.amountCents !== 29;
  },
  async F06(bank) {
    const c = await signedIn(bank);
    const { checking, savings } = await c.accounts();
    return (await c.transfer(checking.id, savings.id, '-100')).status === 201;
  },
  async F07(bank) {
    const c = await signedIn(bank);
    const { checking, savings } = await c.accounts();
    const key = { 'Idempotency-Key': 'oracle-double-submit-1' };
    const first = await c.transfer(checking.id, savings.id, '10.00', {}, key);
    const second = await c.transfer(checking.id, savings.id, '10.00', {}, key);
    return first.data.transfer?.id !== second.data.transfer?.id;
  },
  async F08(bank) {
    const c = await signedIn(bank);
    const { checking, savings } = await c.accounts();
    await c.transfer(savings.id, checking.id, '2000');
    return (await c.transfer(savings.id, checking.id, '2000')).status === 201;
  },
  async F09(bank) {
    const c = await signedIn(bank, 'jordan', 'jordan_pass');
    const { checking, savings } = await c.accounts();
    return (await c.transfer(checking.id, savings.id, (checking.balanceCents / 100).toFixed(2))).status === 422;
  },
  async F10(bank) {
    return (await served(bank, 'app.js')).includes('td.innerHTML = text');
  },
  async F11(bank) {
    return !(await served(bank, '')).includes('<label for="amount">');
  },
  async F12(bank) {
    return (await served(bank, 'app.js')).includes('(new balance ${data.balances[to.id].balance})`;\n  dds[2]');
  },
};
