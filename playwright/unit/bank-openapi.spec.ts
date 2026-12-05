// lib/demo-bank/openapi.json is the contract for the Ledgerline API. These tests keep it true:
// every route the router serves is described (and nothing else is), and real responses from an
// in-process server, for every documented status we can provoke, match the documented schema.
import { test, expect } from '@playwright/test';
import type { AddressInfo } from 'net';
import type { Server } from 'http';
import Ajv2020 from 'ajv/dist/2020';
// eslint-disable-next-line @typescript-eslint/no-require-imports
const express = require('express');
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { createBankRouter } = require('../../lib/demo-bank/router');
// eslint-disable-next-line @typescript-eslint/no-require-imports
const spec = require('../../lib/demo-bank/openapi.json');

type Operation = { responses: Record<string, { content?: { 'application/json'?: { schema: object } } }> };

// Formats (date-time) aren't checked: Ajv's formats live in a separate package.
const ajv = new Ajv2020({ strict: false, allErrors: true, validateFormats: false });
ajv.addSchema(spec, 'openapi');

/** "/api/accounts/:id/transactions" -> "/accounts/{id}/transactions", as the spec writes it. */
const specPath = (routerPath: string) => routerPath.replace(/^\/api/, '').replace(/:(\w+)/g, '{$1}');

test.describe('OpenAPI description', { tag: '@R31' }, () => {
  test('documents exactly the routes the router serves (test hooks on)', () => {
    const router = createBankRouter({ testHooks: true });
    const served = router.stack
      .filter((layer: { route?: unknown }) => layer.route)
      .flatMap((layer: { route: { path: string; methods: Record<string, boolean> } }) =>
        Object.keys(layer.route.methods).map((m) => `${m.toUpperCase()} ${specPath(layer.route.path)}`))
      .sort();
    const documented = Object.entries(spec.paths as Record<string, Record<string, unknown>>)
      .flatMap(([path, ops]) => Object.keys(ops).map((m) => `${m.toUpperCase()} ${path}`))
      .sort();
    expect(documented).toEqual(served);
  });

  test('is a valid OpenAPI 3.1 document whose schemas compile', () => {
    expect(spec.openapi).toMatch(/^3\.1\./);
    for (const name of Object.keys(spec.components.schemas)) {
      expect(() => ajv.compile({ $ref: `openapi#/components/schemas/${name}` }), name).not.toThrow();
    }
  });

  test('real responses match the documented status codes and schemas', async () => {
    const app = express();
    app.use('/bank', createBankRouter({ testHooks: true, loginFailuresPerClient: 3 }));
    const server: Server = await new Promise((r) => {
      const s = app.listen(0, '127.0.0.1', () => r(s));
    });
    const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/bank/api`;
    const checked: string[] = [];

    /** Calls the API and checks the response against the operation for `path` in the spec. */
    async function call(method: string, path: string, url: string, init: { body?: unknown; raw?: string; headers?: Record<string, string> } = {}) {
      const res = await fetch(base + url, {
        method,
        headers: { 'Content-Type': 'application/json', ...init.headers },
        body: init.raw ?? (init.body === undefined ? undefined : JSON.stringify(init.body)),
      });
      const op = (spec.paths[path] as Record<string, Operation>)[method.toLowerCase()];
      const documented = op.responses[String(res.status)];
      expect(documented, `${method} ${path} returned ${res.status}, which isn't documented`).toBeDefined();
      const text = await res.text();
      const schema = documented.content?.['application/json']?.schema;
      if (schema) {
        const validate = ajv.compile(JSON.parse(JSON.stringify(schema).replaceAll('"#/components', '"openapi#/components')));
        const body = JSON.parse(text);
        expect(validate(body), `${method} ${path} ${res.status}: ${ajv.errorsText(validate.errors)}`).toBe(true);
      }
      checked.push(`${method} ${path} ${res.status}`);
      return { res, body: text ? JSON.parse(text) : undefined };
    }

    try {
      const { body: customer } = await call('POST', '/test/customers', '/test/customers', { body: { name: 'Contract', checkingCents: 100_000, savingsCents: 0 } });
      await call('POST', '/test/customers', '/test/customers', { body: { checkingCents: -1 } });
      const { res: login } = await call('POST', '/login', '/login', { body: { username: customer.username, password: customer.password } });
      const cookie = { Cookie: (login.headers.get('set-cookie') ?? '').split(';')[0] };
      const [checking, savings] = customer.accounts;
      const transfer = (amount: string, headers: Record<string, string> = {}) =>
        call('POST', '/transfers', '/transfers', { headers: { ...cookie, ...headers }, body: { fromAccountId: checking.id, toAccountId: savings.id, amount, memo: 'rent \u{1F3E0}' } });

      await call('GET', '/me', '/me', { headers: cookie });
      await call('GET', '/accounts', '/accounts', { headers: cookie });
      await transfer('12.34'); // 201
      await transfer('1.00', { 'Idempotency-Key': 'contract-key-1' });
      await transfer('1.00', { 'Idempotency-Key': 'contract-key-1' }); // 200 replay
      await transfer('2.00', { 'Idempotency-Key': 'contract-key-1' }); // 409
      await transfer('abc'); // 400
      await transfer('5000.00'); // 422
      await call('POST', '/transfers', '/transfers', { headers: cookie, raw: '{"amount":' }); // 400, malformed
      await call('POST', '/transfers', '/transfers', { headers: cookie, raw: JSON.stringify({ memo: 'x'.repeat(20_000) }) }); // 413
      await call('POST', '/transfers', '/transfers', { headers: cookie, body: { fromAccountId: 'acc_1', toAccountId: savings.id, amount: '1' } }); // 404
      await call('GET', '/accounts/{id}/transactions', `/accounts/${checking.id}/transactions`, { headers: cookie });
      await call('GET', '/accounts/{id}/transactions', '/accounts/acc_1/transactions', { headers: cookie }); // 404
      await call('GET', '/accounts', '/accounts'); // 401
      await call('GET', '/me', '/me'); // 401
      await call('POST', '/test/customers/{username}/clock', `/test/customers/${customer.username}/clock`, { body: { minutes: 5 } });
      await call('POST', '/test/customers/{username}/clock', `/test/customers/${customer.username}/clock`, { body: { minutes: 0 } }); // 400
      await call('POST', '/test/customers/{username}/clock', '/test/customers/nobody/clock', { body: { minutes: 5 } }); // 404
      await call('GET', '/test/integrity', '/test/integrity');
      await call('GET', '/openapi.json', '/openapi.json');
      for (let i = 0; i < 3; i++) await call('POST', '/login', '/login', { headers: { 'X-Test-Client': 'contract' }, body: { username: customer.username, password: 'wrong' } }); // 401, 401, 423
      await call('POST', '/login', '/login', { headers: { 'X-Test-Client': 'contract' }, body: { username: customer.username, password: 'wrong' } }); // 429
      await call('POST', '/logout', '/logout', { headers: cookie }); // 204

      // Every documented status we can provoke was seen at least once.
      for (const expected of ['POST /transfers 200', 'POST /transfers 201', 'POST /transfers 400', 'POST /transfers 404', 'POST /transfers 409',
        'POST /transfers 413', 'POST /transfers 422', 'POST /login 401', 'POST /login 423', 'POST /login 429', 'POST /logout 204']) {
        expect(checked).toContain(expected);
      }
    } finally {
      await new Promise((r) => server.close(r));
    }
  });

  test('is served at GET /bank/api/openapi.json', async () => {
    const app = express();
    app.use('/bank', createBankRouter({ testHooks: false }));
    const server: Server = await new Promise((r) => {
      const s = app.listen(0, '127.0.0.1', () => r(s));
    });
    try {
      const res = await fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}/bank/api/openapi.json`);
      expect(res.status).toBe(200);
      expect(await res.json()).toEqual(spec);
    } finally {
      await new Promise((r) => server.close(r));
    }
  });
});
