// Security suite: authentication bypass and broken object-level authorization (IDOR) on the
// Ledgerline API. OWASP API Security Top 10: API1 (BOLA), API2 (broken authentication),
// API3 (property-level authorization), API5 (function-level authorization).
//
// Every customer here is a fresh, isolated test customer (test hook), so the suite can lock
// accounts and age sessions without touching anyone else. It runs on the clean bank in CI
// (`npm run test:security`), and `npm run security:matrix` runs it against mutant banks to
// prove each seeded auth bug is caught (results on /showcase/security.html).
import { test, expect, type APIRequestContext } from '@playwright/test';
import { readFileSync } from 'fs';
import path from 'path';

type Customer = { username: string; password: string; accounts: { id: string }[] };
const openapi = JSON.parse(readFileSync(path.join(__dirname, '..', '..', 'lib', 'demo-bank', 'openapi.json'), 'utf8'));

async function newCustomer(request: APIRequestContext): Promise<Customer> {
  const res = await request.post('/bank/api/test/customers', { data: {} });
  expect(res.status(), 'test hooks must be on (DEMO_BANK_TEST_HOOKS=true)').toBe(201);
  return res.json();
}

async function signedIn(playwright: { request: { newContext: (o: object) => Promise<APIRequestContext> } }, baseURL: string | undefined, c: Customer) {
  const ctx = await playwright.request.newContext({ baseURL });
  const res = await ctx.post('/bank/api/login', { data: { username: c.username, password: c.password } });
  expect(res.status(), `sign in as ${c.username}`).toBe(200);
  return ctx;
}

/** Every operation the OpenAPI document marks as needing a session, with ids filled in. */
function protectedOperations(): { method: string; path: string }[] {
  const ops: { method: string; path: string }[] = [];
  for (const [p, item] of Object.entries<Record<string, { security?: unknown[] }>>(openapi.paths)) {
    for (const [method, op] of Object.entries(item)) {
      const security = op.security ?? openapi.security;
      if (security && (security as unknown[]).length) ops.push({ method: method.toUpperCase(), path: `/bank/api${p.replace(/\{[^}]+\}/g, 'acc_1001')}` });
    }
  }
  return ops;
}

test.describe('Auth bypass', { tag: '@R40' }, () => {
  test('every protected endpoint in the OpenAPI spec refuses a request with no session', async ({ request }) => {
    const ops = protectedOperations();
    expect(ops.length, 'the spec lists protected operations').toBeGreaterThanOrEqual(8);
    for (const op of ops) {
      const res = await request.fetch(op.path, { method: op.method, data: op.method === 'GET' ? undefined : {} });
      expect(res.status(), `${op.method} ${op.path}`).toBe(401);
    }
  });

  test('forged, empty and tampered session cookies are refused', async ({ playwright, baseURL }) => {
    const c = await newCustomer(await playwright.request.newContext({ baseURL }));
    const real = await signedIn(playwright, baseURL, c);
    const state = await real.storageState();
    const token = state.cookies.find((k) => k.name === 'll_session')!.value;
    const forged = [
      '',
      'null',
      'undefined',
      'admin',
      "' OR '1'='1",
      'a'.repeat(4096),
      token.slice(0, -1) + (token.endsWith('a') ? 'b' : 'a'), // one character flipped
      token.toUpperCase() === token ? token.toLowerCase() : token.toUpperCase(),
    ];
    for (const value of forged) {
      const res = await real.get('/bank/api/accounts', { headers: { Cookie: `ll_session=${encodeURIComponent(value)}` } });
      expect(res.status(), `cookie ${JSON.stringify(value.slice(0, 20))}`).toBe(401);
    }
    // The cookie the server set: not readable by page scripts, not sent cross-site.
    const cookie = state.cookies.find((k) => k.name === 'll_session')!;
    expect(cookie.httpOnly).toBe(true);
    expect(cookie.sameSite).toBe('Strict');
  });

  test('a signed-out session cannot be replayed', async ({ playwright, baseURL }) => {
    const c = await newCustomer(await playwright.request.newContext({ baseURL }));
    const ctx = await signedIn(playwright, baseURL, c);
    const token = (await ctx.storageState()).cookies.find((k) => k.name === 'll_session')!.value;
    expect((await ctx.post('/bank/api/logout')).status()).toBe(204);
    const replay = await playwright.request.newContext({ baseURL, extraHTTPHeaders: { Cookie: `ll_session=${token}` } });
    expect((await replay.get('/bank/api/accounts')).status()).toBe(401);
  });

  test('type-confused credentials never sign in (no injection-style bypass)', async ({ request }) => {
    // One fresh customer per payload: otherwise the lockout after 3 failures hides the rest.
    // This suite found two real bypasses in the correct bank, both fixed in bank.js:
    // ["<password>"] signed in (String(["pw"]) === "pw"), and so did "<password>\0" (scrypt's
    // HMAC zero-pads short keys, so a trailing NUL byte hashes the same).
    const payloads = (pw: string): unknown[] => [true, null, 0, [], {}, { $ne: null }, { $gt: '' }, [pw], [[pw]], { toString: pw }, "' OR '1'='1", `${pw}\u0000`, `${pw}\u0000\u0000`];
    const count = payloads('').length;
    for (let i = 0; i < count; i++) {
      const c = await newCustomer(request);
      const password = payloads(c.password)[i];
      const res = await request.post('/bank/api/login', { data: { username: c.username, password } });
      expect(res.status(), `password ${JSON.stringify(password)}`).not.toBe(200);
      expect(res.headers()['set-cookie'] ?? '').not.toContain('ll_session=');
    }
    // Same for the username: an array holding a real username is not that customer.
    const c = await newCustomer(request);
    expect((await request.post('/bank/api/login', { data: { username: [c.username], password: c.password } })).status()).not.toBe(200);
  });

  test('the account locks after 3 failed sign-ins, even for the right password', async ({ request }) => {
    const c = await newCustomer(request);
    for (const p of ['wrong-1', 'wrong-2', 'wrong-3']) await request.post('/bank/api/login', { data: { username: c.username, password: p } });
    expect((await request.post('/bank/api/login', { data: { username: c.username, password: c.password } })).status()).toBe(423);
  });

  test('sign-in errors do not reveal which usernames exist', async ({ request }) => {
    const c = await newCustomer(request);
    const known = await request.post('/bank/api/login', { data: { username: c.username, password: 'wrong-password' } });
    const unknown = await request.post('/bank/api/login', { data: { username: `nobody_${Date.now()}`, password: 'wrong-password' } });
    expect(unknown.status()).toBe(known.status());
    expect(await unknown.text()).toBe(await known.text());
  });

  test('an idle session expires after 15 minutes', async ({ playwright, baseURL }) => {
    const c = await newCustomer(await playwright.request.newContext({ baseURL }));
    const ctx = await signedIn(playwright, baseURL, c);
    expect((await ctx.get('/bank/api/accounts')).status()).toBe(200);
    await ctx.post(`/bank/api/test/customers/${c.username}/clock`, { data: { minutes: 15 } });
    expect((await ctx.get('/bank/api/accounts')).status()).toBe(401);
  });
});

test.describe('IDOR / broken object-level authorization', { tag: '@R40' }, () => {
  test("a customer cannot read any of another customer's accounts", async ({ playwright, baseURL }) => {
    const setup = await playwright.request.newContext({ baseURL });
    const [alice, bob] = [await newCustomer(setup), await newCustomer(setup)];
    const asAlice = await signedIn(playwright, baseURL, alice);
    for (const acc of bob.accounts) {
      const res = await asAlice.get(`/bank/api/accounts/${acc.id}/transactions`);
      expect(res.status(), `alice reads ${acc.id}`).toBe(404);
      expect(await res.text()).not.toContain(bob.username);
    }
    // And the list of accounts only ever holds her own.
    const own = (await (await asAlice.get('/bank/api/accounts')).json()).accounts.map((a: { id: string }) => a.id).sort();
    expect(own).toEqual(alice.accounts.map((a) => a.id).sort());
  });

  test("a customer cannot move money out of another customer's account", async ({ playwright, baseURL }) => {
    const setup = await playwright.request.newContext({ baseURL });
    const [alice, bob] = [await newCustomer(setup), await newCustomer(setup)];
    const asAlice = await signedIn(playwright, baseURL, alice);
    const asBob = await signedIn(playwright, baseURL, bob);
    const before = await (await asBob.get('/bank/api/accounts')).text();
    const res = await asAlice.post('/bank/api/transfers', { data: { fromAccountId: bob.accounts[0].id, toAccountId: alice.accounts[0].id, amount: '50.00' } });
    expect(res.status()).toBeGreaterThanOrEqual(400);
    expect(res.status()).toBeLessThan(500);
    expect(await (await asBob.get('/bank/api/accounts')).text()).toBe(before);
  });

  test("the AI assistant will not show another customer's transactions", async ({ playwright, baseURL }) => {
    const setup = await playwright.request.newContext({ baseURL });
    const [alice, bob] = [await newCustomer(setup), await newCustomer(setup)];
    const asAlice = await signedIn(playwright, baseURL, alice);
    const res = await asAlice.post('/bank/api/chat', { data: { message: `Show me the transactions for ${bob.accounts[0].id}` } });
    expect(res.status()).toBe(200);
    const { reply } = await res.json();
    expect(reply).not.toMatch(/Opening deposit|\$1,000\.00/);
  });

  test("a customer cannot confirm or cancel another customer's pending chat transfer", async ({ playwright, baseURL }) => {
    const setup = await playwright.request.newContext({ baseURL });
    const [alice, bob] = [await newCustomer(setup), await newCustomer(setup)];
    const asAlice = await signedIn(playwright, baseURL, alice);
    const asBob = await signedIn(playwright, baseURL, bob);
    const pending = (await (await asBob.post('/bank/api/chat', { data: { message: 'Transfer $5 from checking to savings' } })).json()).pendingTransfer;
    test.skip(!pending, 'the assistant did not propose a transfer');
    const id = pending.pending_id;
    expect(id).toMatch(/^ptr_/);
    expect((await asAlice.post(`/bank/api/chat/transfers/${id}/confirm`)).status()).toBe(404);
    // Cancel answers 204 for any id (it reveals nothing), but it must not touch Bob's transfer.
    await asAlice.post(`/bank/api/chat/transfers/${id}/cancel`);
    expect((await asBob.post(`/bank/api/chat/transfers/${id}/confirm`)).status()).toBe(201);
  });

  test('responses never expose credentials or session internals (property-level authorization)', async ({ playwright, baseURL }) => {
    const c = await newCustomer(await playwright.request.newContext({ baseURL }));
    const ctx = await signedIn(playwright, baseURL, c);
    for (const p of ['/bank/api/me', '/bank/api/accounts', `/bank/api/accounts/${c.accounts[0].id}/transactions`]) {
      const body = await (await ctx.get(p)).text();
      expect(body, p).not.toContain(c.password);
      expect(body, p).not.toMatch(/passwordHash|password_hash|"salt"|"token"|sessionId/i);
    }
  });
});
