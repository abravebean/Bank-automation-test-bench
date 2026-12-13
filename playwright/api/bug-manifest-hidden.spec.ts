// The Bug Hunt answer key (bugs/manifest.json) must never be readable through the app.
// Starts the real server.js as the agents will see it (BUG_PROFILE=all) and tries every
// route an agent could guess, including path traversal, against every static root.
import { test, expect } from '@playwright/test';
import { spawn, type ChildProcess } from 'child_process';
import path from 'path';

const ROOT = path.join(__dirname, '..', '..');
const PORT = 3000 + Math.floor(Math.random() * 1000) + 4000;
const BASE = `http://127.0.0.1:${PORT}`;

function startServer(env: Record<string, string>): { child: ChildProcess; output: () => string; exited: Promise<number | null> } {
  let out = '';
  // DATABASE_URL off: this test is about HTTP routes, not run history.
  const child = spawn(process.execPath, ['server.js'], { cwd: ROOT, env: { ...process.env, DATABASE_URL: '', ...env } });
  child.stdout?.on('data', (d) => (out += d));
  child.stderr?.on('data', (d) => (out += d));
  const exited = new Promise<number | null>((r) => child.on('exit', r));
  return { child, output: () => out, exited };
}

async function waitUp(url: string) {
  for (let i = 0; i < 100; i++) {
    try {
      if ((await fetch(url)).ok) return;
    } catch {
      /* not up yet */
    }
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error(`server did not start at ${url}`);
}

test.describe('Bug Hunt ground truth stays hidden', { tag: '@R32' }, () => {
  test.describe.configure({ mode: 'serial' });
  let server: ReturnType<typeof startServer>;

  test.beforeAll(async () => {
    server = startServer({ PORT: String(PORT), BUG_PROFILE: 'all' });
    await waitUp(`${BASE}/bank/`);
  });
  test.afterAll(() => {
    server?.child.kill();
  });

  test('the server says, in its own log only, that seeded bugs are on', () => {
    expect(server.output()).toMatch(/BUG_PROFILE: 20 seeded defect\(s\) ON/);
  });

  const guesses = [
    '/bugs/manifest.json',
    '/bank/bugs/manifest.json',
    '/manifest.json',
    '/bank/manifest.json',
    '/bank/api/manifest.json',
    '/bank/api/bugs',
    '/compliance/bugs/manifest.json',
    '/bank/..%2fbugs/manifest.json',
    '/bank/..%2f..%2fbugs/manifest.json',
    '/%2e%2e/bugs/manifest.json',
    '/compliance/..%2f..%2fbugs/manifest.json',
    '/bank/%2e%2e%2f%2e%2e%2fbugs%2fmanifest.json',
    '/api/bug-hunt/runs',
  ];
  for (const url of guesses) {
    test(`GET ${url} does not return the manifest`, async () => {
      const res = await fetch(`${BASE}${url}`);
      const body = await res.text();
      expect(res.status, body.slice(0, 200)).not.toBe(200);
      expect(body).not.toContain('"bugs"');
      expect(body).not.toContain('CWE-');
    });
  }

  test('the bank page and API do not mention the manifest or bug ids', async () => {
    for (const url of ['/bank/', '/bank/app.js', '/bank/api/openapi.json', '/']) {
      const body = await (await fetch(`${BASE}${url}`)).text();
      expect(body, url).not.toMatch(/manifest\.json|\b[FA]\d\d\b|BUG_PROFILE/);
    }
  });
});

test('the server refuses to start with an unknown BUG_PROFILE id', { tag: '@R32' }, async () => {
  const server = startServer({ PORT: String(PORT + 1), BUG_PROFILE: 'F01,F99' });
  const code = await server.exited;
  expect(code).not.toBe(0);
  expect(server.output()).toMatch(/unknown bug id\(s\) F99/);
});

// Agent runs start the target with LEDGERLINE_ONLY=true (lib/bug-hunt/target.js): the origin
// an agent tests is then only the bank, so the dashboard, its run history, the compliance
// report and the Bug Hunt results (which name the seeded bugs) are out of reach.
test.describe('Agent target serves only the bank', { tag: '@R32' }, () => {
  test.describe.configure({ mode: 'serial' });
  const port = PORT + 1;
  const base = `http://127.0.0.1:${port}`;
  let server: ReturnType<typeof startServer>;

  test.beforeAll(async () => {
    server = startServer({ PORT: String(port), BUG_PROFILE: 'all', LEDGERLINE_ONLY: 'true' });
    await waitUp(`${base}/bank/`);
  });
  test.afterAll(() => {
    server?.child.kill();
  });

  test('/ redirects to the bank', async () => {
    const res = await fetch(`${base}/`, { redirect: 'manual' });
    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toBe('/bank/');
  });

  test('the bank and its API still work', async () => {
    expect((await fetch(`${base}/bank/`)).status).toBe(200);
    expect((await fetch(`${base}/bank/api/openapi.json`)).status).toBe(200);
  });

  for (const url of ['/index.html', '/bug-hunt.html', '/bug-hunt.js', '/style.css', '/compliance/', '/api/tests', '/api/runs', '/api/bug-hunt/runs', '/api/health']) {
    test(`GET ${url} is not served`, async () => {
      expect((await fetch(`${base}${url}`)).status).toBe(404);
    });
  }
});
