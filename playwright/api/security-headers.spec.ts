// Security headers on the dashboard and the Ledgerline demo bank.
import { test, expect } from '@playwright/test';

const BASELINE = {
  'x-content-type-options': 'nosniff',
  'x-frame-options': 'DENY',
  'referrer-policy': 'no-referrer',
  'cross-origin-opener-policy': 'same-origin',
};

test.describe('Security headers', { tag: '@R28' }, () => {
  // A page, a JSON API, a JSON 404, the bank page and the bank API.
  for (const path of ['/', '/api/tests', '/api/does-not-exist', '/bank/', '/bank/api/me']) {
    test(`${path} sends the baseline headers and hides the server framework`, async ({ request }) => {
      const res = await request.get(path);
      const headers = res.headers();
      for (const [name, value] of Object.entries(BASELINE)) expect(headers[name], name).toBe(value);
      expect(headers['x-powered-by']).toBeUndefined();
    });
  }

  test('bank pages have a strict Content-Security-Policy', async ({ request }) => {
    const csp = (await request.get('/bank/')).headers()['content-security-policy'] ?? '';
    for (const directive of ["default-src 'self'", "script-src 'self'", "object-src 'none'", "frame-ancestors 'none'"]) {
      expect(csp).toContain(directive);
    }
    expect(csp).not.toContain('unsafe-inline');
    expect(csp).not.toContain('unsafe-eval');
  });

  test('bank API responses are never cached, signed in or not', async ({ request }) => {
    expect((await request.get('/bank/api/me')).headers()['cache-control']).toBe('no-store');
    await request.post('/bank/api/login', { data: { username: 'demo_user', password: 'demo_pass' } });
    const res = await request.get('/bank/api/accounts');
    expect(res.status()).toBe(200);
    expect(res.headers()['cache-control']).toBe('no-store');
  });
});
