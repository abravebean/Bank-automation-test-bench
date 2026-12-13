// Defect tickets with proof (lib/tickets, scripts/audit.js, public/showcase/tickets.html).
import { test, expect } from '@playwright/test';
import { createServer, Server } from 'http';
import { AddressInfo } from 'net';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'fs';
import os from 'os';
import path from 'path';
/* eslint-disable @typescript-eslint/no-require-imports */
const { findingProblems } = require('../../lib/tickets/finding');
const { scoreSeverity } = require('../../lib/tickets/severity');
const { renderTicket } = require('../../lib/tickets/render');
const { verifyLive } = require('../../lib/tickets/verify-live');
const { parseArgs, auditPage, writeReport } = require('../../scripts/audit');
/* eslint-enable @typescript-eslint/no-require-imports */

test.use({ launchOptions: { executablePath: process.env.PLAYWRIGHT_CHROMIUM_PATH || undefined } });

const root = path.join(__dirname, '..', '..');
const showcase = path.join(root, 'public', 'showcase');
const finding = (over = {}) => ({
  id: 'T-1', title: 'Transfer of $0.29 moves $0.28', severity: 'high', area: 'Transfers',
  environment: { url: 'https://bank.example/transfer', browser: 'Chromium', viewport: '1280×800', date: '2026-12-13' },
  steps: ['Sign in as demo_user', 'Transfer 0.29 to savings'], expected: 'Balance drops by 0.29', actual: 'Balance drops by 0.28',
  evidence: [{ type: 'screenshot', path: 'T-1/screenshot.png' }],
  repro: { spec: 'playwright/explorer/candidates/t-1.spec.ts', command: 'npx playwright test t-1', verified: true, verified_at: '2026-12-13T10:00:00Z' },
  ...over,
});

test.describe('Defect tickets', { tag: '@R41' }, () => {
  test('a finding is checked for the fields a ticket needs', () => {
    expect(findingProblems(finding())).toEqual([]);
    expect(findingProblems(finding({ steps: [] }))).toContain('steps must be a non-empty list of text');
    expect(findingProblems(finding({ severity: 'urgent' })).join()).toContain('severity must be one of');
    expect(findingProblems(finding({ repro: { command: 'x', verified: true } })).join()).toContain('a verified repro needs its spec and verified_at');
    expect(findingProblems(finding({ evidence: [{ type: 'photo', path: 'a' }] })).join()).toContain('evidence[0]');
  });

  test('severity comes from impact and reach, with a reason', () => {
    expect(scoreSeverity({ impact: 'money', reach: 'all' }).severity).toBe('critical');
    expect(scoreSeverity({ impact: 'security', reach: 'few' }).severity).toBe('high');
    expect(scoreSeverity({ impact: 'broken', reach: 'many' }).severity).toBe('medium');
    expect(scoreSeverity({ impact: 'cosmetic', reach: 'few' })).toEqual({ severity: 'low', rationale: 'cosmetic impact, affects few users → low' });
    expect(() => scoreSeverity({ impact: 'bad' })).toThrow('Unknown impact');
  });

  test('a ticket renders for GitHub, Jira and plain text', () => {
    const gh = renderTicket(finding(), 'github', 'https://reports.example/run1/');
    expect(gh).toContain('## [High] Transfer of $0.29 moves $0.28');
    expect(gh).toContain('**Status:** Verified: the repro test failed on every run (2026-12-13T10:00:00Z)');
    expect(gh).toContain('1. Sign in as demo_user\n2. Transfer 0.29 to savings');
    expect(gh).toContain('- Screenshot: https://reports.example/run1/T-1/screenshot.png');
    expect(gh).toContain('```sh\nnpx playwright test t-1\n```');
    const jira = renderTicket(finding(), 'jira');
    expect(jira).toContain('h2. [High] Transfer of $0.29 moves $0.28');
    expect(jira).toContain('# Sign in as demo_user\n# Transfer 0.29 to savings');
    expect(jira).toContain('{code:bash}\nnpx playwright test t-1\n{code}');
    expect(renderTicket(finding({ repro: undefined }), 'plain')).toContain('Status: Needs confirmation: follow the steps by hand');
    expect(() => renderTicket(finding(), 'word')).toThrow('Unknown ticket format');
  });

  test('a bug counts as verified only if its repro fails on every run', async () => {
    const fake = (...statuses: string[]) => { let i = 0; return async () => ({ status: statuses[i++], error: null }); };
    expect((await verifyLive('x', 'u', { runs: 3, run: fake('failed', 'failed', 'failed') })).verdict).toBe('verified');
    expect((await verifyLive('x', 'u', { runs: 3, run: fake('failed', 'passed', 'failed') })).verdict).toBe('flaky');
    expect((await verifyLive('x', 'u', { runs: 2, run: fake('passed', 'passed') })).verdict).toBe('not-reproduced');
    expect((await verifyLive('x', 'u', { runs: 2, run: fake('failed', 'error') })).verdict).toBe('broken');
    // A site that is down fails every run too, but that is not proof of the bug.
    const down = async () => ({ status: 'failed', error: 'page.goto: net::ERR_NAME_NOT_RESOLVED' });
    expect((await verifyLive('x', 'u', { runs: 2, run: down })).verdict).toBe('broken');
  });

  test('the audit CLI takes only http(s) addresses without credentials', () => {
    expect(parseArgs(['example.com']).url).toBe('https://example.com/');
    expect(parseArgs(['http://localhost:3000/x', '--runs', '1', '--no-verify'])).toMatchObject({ runs: 1, verify: false });
    expect(() => parseArgs(['ftp://example.com'])).toThrow('Only http and https');
    expect(() => parseArgs(['https://u:p@example.com'])).toThrow('credentials');
    expect(() => parseArgs(['example.com', '--runs', '0'])).toThrow('--runs');
    expect(() => parseArgs([])).toThrow('Usage');
  });

  test('the tickets page script uses the same renderer as the CLI', () => {
    expect(readFileSync(path.join(showcase, 'render.js'), 'utf8')).toBe(readFileSync(path.join(root, 'lib', 'tickets', 'render.js'), 'utf8'));
  });

  test('every ApplyPilot ticket is valid and its repro spec exists', () => {
    const data = JSON.parse(readFileSync(path.join(showcase, 'data', 'applypilot-tickets.json'), 'utf8'));
    expect(data.findings).toHaveLength(10);
    for (const f of data.findings) {
      expect(findingProblems(f), f.id).toEqual([]);
      if (f.repro) expect(existsSync(path.join(root, f.repro.spec)), f.repro.spec).toBe(true);
      for (const e of f.evidence) expect(existsSync(path.join(showcase, 'data', e.path)), e.path).toBe(true);
    }
  });
});

// A small site with planted defects (broken) or without them (clean), to prove the audit end to end.
function site(mode: { broken: boolean }): Promise<{ server: Server; url: string }> {
  const page = (broken: boolean) => `<!DOCTYPE html><html${broken ? '' : ' lang="en"'}><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Shop</title></head>
<body><h1>Shop</h1>${broken ? '<img src="/logo.png"><input id="q"><div style="width:900px">wide</div><a href="/gone">Gone</a><script>throw new Error("boom")</script><img src="/missing.png" alt="x">' : '<img src="/logo.png" alt="Shop"><label>Search <input id="q"></label><a href="/about">About</a>'}</body></html>`;
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64');
  const server = createServer((req, res) => {
    if (req.url === '/') return res.writeHead(200, { 'content-type': 'text/html' }).end(page(mode.broken));
    if (req.url === '/logo.png') return res.writeHead(200, { 'content-type': 'image/png' }).end(png);
    if (req.url === '/about') return res.writeHead(200, { 'content-type': 'text/html' }).end('<!DOCTYPE html><title>About</title>');
    if (req.url === '/data.json') return res.writeHead(200, { 'content-type': 'application/json' }).end('{}');
    if (req.url === '/favicon.ico') return res.writeHead(204).end();
    if (req.url === '/gone') return res.writeHead(500).end('error');
    if (req.url === '/missing.png') return res.writeHead(404).end();
    res.writeHead(mode.broken ? 200 : 404, { 'content-type': 'text/html' }).end('not here');
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve({ server, url: `http://127.0.0.1:${(server.address() as AddressInfo).port}/` })));
}

test.describe('Audit CLI end to end', { tag: '@R41' }, () => {
  test.describe.configure({ mode: 'serial' });
  test.setTimeout(180_000);
  const mode = { broken: true };
  let s: { server: Server; url: string };
  let dir: string;
  let specDir: string;
  test.beforeAll(async () => {
    s = await site(mode);
    dir = mkdtempSync(path.join(os.tmpdir(), 'audit-report-'));
    specDir = path.join(root, 'playwright', 'explorer', 'candidates', `unit-audit-${process.pid}`);
    require('fs').mkdirSync(specDir, { recursive: true });
  });
  test.afterAll(() => {
    s?.server.close();
    rmSync(dir, { recursive: true, force: true });
    rmSync(specDir, { recursive: true, force: true });
  });

  test('every planted defect becomes a finding with evidence, and its repro proves it', async () => {
    mode.broken = true;
    const findings = await auditPage(s.url, dir, specDir);
    const titles = findings.map((f: { title: string }) => f.title);
    expect(titles).toEqual([
      'JavaScript errors in the console on load', 'Resources fail to load', 'Missing pages return 200 instead of 404',
      'Page is missing basic metadata', 'Images have no alt text', 'Controls have no accessible name', 'Links lead to error pages',
      'Page scrolls sideways on a phone',
    ]);
    for (const f of findings) {
      expect(findingProblems(f), f.id).toEqual([]);
      for (const e of f.evidence) expect(existsSync(path.join(dir, e.path)), e.path).toBe(true);
      expect(f.repro.command).toMatch(/^EXPLORER_TARGET='http:\/\/127\.0\.0\.1:\d+' npx playwright test/);
    }
    const alt = findings.find((f: { title: string }) => f.title === 'Images have no alt text');
    const spec = path.join(root, alt.repro.spec);
    expect((await verifyLive(spec, new URL(s.url).origin, { runs: 1 })).verdict).toBe('verified');
    mode.broken = false; // the fix ships: the same spec now passes
    expect((await verifyLive(spec, new URL(s.url).origin, { runs: 1 })).verdict).toBe('not-reproduced');

    writeReport(dir, { target: s.url, generated_at: new Date().toISOString(), evidence_base: '', findings });
    for (const f of ['index.html', 'findings.js', 'render.js', 'tickets.js', 'tickets.css', 'tickets.md', 'tickets-jira.txt', 'tickets.txt']) expect(existsSync(path.join(dir, f)), f).toBe(true);
    expect(readFileSync(path.join(dir, 'tickets.md'), 'utf8')).toContain('## [Medium] Images have no alt text');
  });

  test('a clean page produces no findings', async () => {
    mode.broken = false;
    expect(await auditPage(s.url, dir, specDir)).toEqual([]);
  });

  test('a URL that is not an HTML page gets no page checks', async () => {
    mode.broken = false; // with soft 404s on, that site-wide check would still (rightly) report
    expect(await auditPage(`${s.url}data.json`, dir, specDir)).toEqual([]);
  });
});

test.describe('Tickets page', { tag: '@R41' }, () => {
  test('shows every ticket and copies the exact ticket text', async ({ page, context }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: 'https://tickets.test' });
    await page.route('https://tickets.test/**', (route) => {
      const file = path.join(showcase, new URL(route.request().url()).pathname.replace(/^\/showcase\//, ''));
      return existsSync(file) ? route.fulfill({ path: file }) : route.fulfill({ status: 404 });
    });
    await page.goto('https://tickets.test/showcase/tickets.html');
    await expect(page.locator('article.ticket')).toHaveCount(10);
    await expect(page.locator('#AP-1 .badge.pending')).toHaveText('Needs confirmation');
    await expect(page.locator('#AP-1 img')).toHaveAttribute('src', 'https://tickets.test/showcase/applypilot/03-appian-950k-mexico.jpg');

    const data = JSON.parse(readFileSync(path.join(showcase, 'data', 'applypilot-tickets.json'), 'utf8'));
    const base = 'https://tickets.test/showcase/data/';
    await page.getByRole('button', { name: 'Jira' }).click();
    await page.getByRole('button', { name: 'Copy AP-1', exact: true }).click();
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(renderTicket(data.findings[0], 'jira', base));
    expect(renderTicket(data.findings[0], 'jira', base)).toContain('Screenshot: https://tickets.test/showcase/applypilot/03-appian-950k-mexico.jpg');
  });
});
