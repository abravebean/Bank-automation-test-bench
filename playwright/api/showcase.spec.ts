// The public showcase (SHOWCASE=true): the animated Bug Lab at /showcase/ and its live API.
// Starts the real server.js the way the public site runs it, and checks that the live runs
// are real (a planted bug is caught, the clean bank passes), that the race keeps the ledger
// whole, and that the showcase, which names the seeded bugs, is never served next to them.
import { test, expect } from '@playwright/test';
import { spawn, type ChildProcess } from 'child_process';
import path from 'path';
import fs from 'fs';

const ROOT = path.join(__dirname, '..', '..');
const freePort = () => 3000 + Math.floor(Math.random() * 1000) + 5000;

type Server = { base: string; child: ChildProcess };

async function startServer(env: Record<string, string>): Promise<Server> {
  const port = freePort();
  const child = spawn(process.execPath, ['server.js'], { cwd: ROOT, env: { ...process.env, DATABASE_URL: '', PORT: String(port), ...env } });
  child.stdout?.resume();
  child.stderr?.resume();
  const base = `http://127.0.0.1:${port}`;
  for (let i = 0; i < 100; i++) {
    try {
      if ((await fetch(`${base}/bank/`)).ok) return { base, child };
    } catch {
      /* not up yet */
    }
    await new Promise((r) => setTimeout(r, 100));
  }
  child.kill();
  throw new Error('server did not start');
}

type Event = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

async function events(url: string): Promise<Event[]> {
  const res = await fetch(url);
  expect(res.status).toBe(200);
  expect(res.headers.get('content-type')).toContain('text/event-stream');
  return (await res.text())
    .split('\n\n')
    .map((c) => c.split('\n').find((l) => l.startsWith('data: ')))
    .filter(Boolean)
    .map((l) => JSON.parse((l as string).slice(6)));
}

test.describe('Public showcase', { tag: '@R38' }, () => {
  test.describe.configure({ mode: 'serial' });
  let server: Server;

  test.beforeAll(async () => {
    // As on the public site: bank-only mode plus the showcase.
    server = await startServer({ SHOWCASE: 'true', LEDGERLINE_ONLY: 'true', BUG_PROFILE: '' });
  });
  test.afterAll(() => server?.child.kill());

  test('the home page is the showcase, and the bank is still at /bank/', async () => {
    const home = await fetch(`${server.base}/`, { redirect: 'manual' });
    expect(home.status).toBe(302);
    expect(home.headers.get('location')).toBe('/showcase/');
    expect(await (await fetch(`${server.base}/showcase/`)).text()).toContain('We break a bank on purpose');
    expect(await (await fetch(`${server.base}/showcase/engineers.html`)).text()).toContain("Don't trust the animation. Check it.");
    expect((await fetch(`${server.base}/bank/`)).status).toBe(200);
  });

  test('bank-only mode still hides the dashboard and its run APIs', async () => {
    for (const p of ['/index.html', '/bug-hunt.html', '/api/bug-hunt/runs', '/api/tests']) {
      expect((await fetch(`${server.base}${p}`)).status, p).toBe(404);
    }
  });

  test('the catalog lists all 20 bugs, each with its probe and the real code it changes', async () => {
    const { bugs } = await (await fetch(`${server.base}/api/showcase/catalog`)).json();
    expect(bugs).toHaveLength(20);
    for (const b of bugs) {
      expect(b.check, b.id).toMatch(/\w/);
      expect(b.sites.length, b.id).toBeGreaterThan(0);
    }
    const f06 = bugs.find((b: Event) => b.id === 'F06');
    expect(f06.sites[0].code.find((l: Event) => l.hit).text).toContain('BUG.NEGATIVE_AMOUNT');
    // The engineers page links each bug to its probe on GitHub by line number.
    const probes = fs.readFileSync(path.join(ROOT, 'lib', 'showcase', 'probes.js'), 'utf8').split('\n');
    for (const b of bugs) expect(probes[b.probe.line - 1], b.id).toBe(`  ${b.id}: {`);
  });

  test('planting F06 live: the clean bank passes, the mutant is caught', async () => {
    const ev = await events(`${server.base}/api/showcase/lab/F06`);
    expect(ev[0]).toMatchObject({ type: 'plant', bug: 'F06' });
    const verdict = (lane: string) => ev.find((e) => e.type === 'verdict' && e.lane === lane) as Event;
    expect(verdict('clean').caught).toBe(false);
    expect(verdict('mutant').caught).toBe(true);
    const mutantTransfer = ev.find((e) => e.lane === 'mutant' && e.type === 'response' && e.path === '/bank/api/transfers') as Event;
    expect(mutantTransfer.status).toBe(201);
    expect(ev.at(-1)).toMatchObject({ type: 'done', cleanPasses: true, mutantCaught: true });
  });

  test('time travel (F02) streams the clock jump and an expired session on the clean bank', async () => {
    const ev = await events(`${server.base}/api/showcase/lab/F02`);
    expect(ev.filter((e) => e.type === 'clock')).toHaveLength(2);
    const last = (lane: string) => ev.filter((e) => e.lane === lane && e.type === 'response' && e.path === '/bank/api/accounts').at(-1) as Event;
    expect(last('clean').status).toBe(401);
    expect(last('mutant').status).toBe(200);
  });

  test('the double-spend race: exactly 10 of 20 go through, the balance ends at $0.00, no money is made', async () => {
    const ev = await events(`${server.base}/api/showcase/race`);
    const lands = ev.filter((e) => e.type === 'land');
    expect(lands).toHaveLength(20);
    expect(lands.filter((e) => e.status === 201)).toHaveLength(10);
    expect(lands.filter((e) => e.status === 422)).toHaveLength(10);
    const done = ev.find((e) => e.type === 'done') as Event;
    expect(done.finalBalanceCents).toBe(0);
    expect(done.holdingsAfter).toBe(done.holdingsBefore);
    expect(done.ledgerMismatches).toEqual([]);
  });

  test('live runs never touch the public bank', async () => {
    const login = await fetch(`${server.base}/bank/api/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'demo_user', password: 'demo_pass' }),
    });
    const cookie = (login.headers.get('set-cookie') ?? '').split(';')[0];
    const { accounts } = await (await fetch(`${server.base}/bank/api/accounts`, { headers: { Cookie: cookie } })).json();
    expect(accounts[0].balance).toBe('$3,250.00');
  });

  test('replays: the recorded QA and red-team runs, with their scores', async () => {
    const { replays } = await (await fetch(`${server.base}/api/showcase/replays`)).json();
    expect(replays.map((r: Event) => r.agent)).toEqual(['functional', 'redteam']);
    for (const r of replays) {
      expect(r.model).toBe('scripted');
      expect(r.trace.length).toBeGreaterThan(0);
      expect(r.scores.matches.length).toBe(r.scores.found);
    }
  });

  test('stats count the runs, and an unknown bug is a 404', async () => {
    const s = await (await fetch(`${server.base}/api/showcase/stats`)).json();
    expect(s.labRuns).toBeGreaterThanOrEqual(2);
    expect(s.bugsCaught).toBeGreaterThanOrEqual(2);
    expect(s.races).toBeGreaterThanOrEqual(1);
    expect((await fetch(`${server.base}/api/showcase/lab/F99`)).status).toBe(404);
  });
});

test.describe('The showcase is never served where it could leak the answer key', { tag: '@R38' }, () => {
  for (const [name, env] of [
    ['without SHOWCASE=true', { LEDGERLINE_ONLY: 'true', BUG_PROFILE: '' }],
    ['on a server running seeded bugs, even with SHOWCASE=true', { SHOWCASE: 'true', LEDGERLINE_ONLY: 'true', BUG_PROFILE: 'all' }],
  ] as const) {
    test(name, async () => {
      const server = await startServer(env);
      try {
        for (const p of ['/showcase/', '/api/showcase/catalog', '/api/showcase/lab/F06']) {
          expect((await fetch(`${server.base}${p}`)).status, p).toBe(404);
        }
      } finally {
        server.child.kill();
      }
    });
  }

  test('agent runs always switch the showcase off', async () => {
    expect(fs.readFileSync(path.join(ROOT, 'lib', 'bug-hunt', 'target.js'), 'utf8')).toContain("SHOWCASE: 'false'");
  });
});
