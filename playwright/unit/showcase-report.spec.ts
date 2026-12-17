// "Try it on your site" (lib/showcase/report.js): the URL guard rails and the grading.
import { test, expect } from '@playwright/test';
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { checkUrl, isPublicAddress, gradePage, overall } = require('../../lib/showcase/report');

test('only public addresses pass', () => {
  for (const ip of ['127.0.0.1', '10.1.2.3', '172.16.0.1', '192.168.1.1', '169.254.169.254', '100.64.0.1', '0.0.0.0', '::1', 'fd00::1', 'fe80::1', '::ffff:127.0.0.1']) {
    expect(isPublicAddress(ip), ip).toBe(false);
  }
  for (const ip of ['93.184.216.34', '8.8.8.8', '2606:4700::1111']) expect(isPublicAddress(ip), ip).toBe(true);
});

test('the URL check refuses IPs, odd ports, credentials and other schemes', () => {
  expect(checkUrl('example.com').href).toBe('https://example.com/');
  for (const bad of ['http://127.0.0.1', 'http://[::1]/', 'https://example.com:8080', 'https://u:p@example.com', 'ftp://example.com', 'localhost', 'not a url']) {
    expect(() => checkUrl(bad), bad).toThrow();
  }
});

test('grades a page from its headers and HTML', () => {
  const page = {
    url: new URL('https://example.com/'),
    ms: 120,
    bytes: 20_000,
    headers: { 'strict-transport-security': 'max-age=1', 'content-security-policy': "frame-ancestors 'none'", 'x-content-type-options': 'nosniff', 'content-encoding': 'br' },
    body: '<html lang="en"><head><title>Hi there</title><meta name="viewport" content="x"><meta name="description" content="d"></head><body><h1>Hi</h1><img src="a" alt="a"></body></html>',
  };
  const cats = gradePage(page);
  expect(cats.map((c: { grade: string }) => c.grade)).toEqual(['A', 'A', 'A', 'A']);
  expect(overall(cats)).toBe('A');
  const bare = gradePage({ ...page, url: new URL('http://example.com/'), headers: { 'x-powered-by': 'Express' }, body: '<img src=a>' });
  expect(bare[0].grade).toBe('F');
  expect(bare[2].findings.some((f: { text: string }) => f.text.includes('1 of 1 images'))).toBe(true);
});

test('no images reads as nothing to fix, not "All 0 images"', () => {
  const cats = gradePage({ url: new URL('https://example.com/'), ms: 100, bytes: 1000, headers: {}, body: '<html lang="en"><h1>x</h1></html>' });
  const texts = cats[2].findings.map((f: { text: string }) => f.text);
  expect(texts).toContain('No images, so nothing needs alt text');
  expect(texts.join(' ')).not.toContain('All 0');
});

test('a CSP in a meta tag counts, but its frame-ancestors does not stop framing', () => {
  const body = `<html lang="en"><head><meta http-equiv="Content-Security-Policy" content="default-src 'self'; frame-ancestors 'none'"></head></html>`;
  const sec = gradePage({ url: new URL('https://example.com/'), ms: 100, bytes: 1000, headers: {}, body })[0].findings.map((f: { text: string }) => f.text);
  expect(sec).toContain('Has a Content Security Policy against injected scripts (in a meta tag)');
  expect(sec).toContain('Other sites can frame this page (clickjacking risk)');
});

test('compressed pages are decoded, so size and HTML checks see the real page', async () => {
  const zlib = require('zlib');
  const { decode } = require('../../lib/showcase/report');
  const html = '<html lang="en"><title>t</title></html>'.repeat(50);
  expect((await decode(zlib.brotliCompressSync(html), 'br')).toString()).toBe(html);
  expect((await decode(zlib.gzipSync(html), 'gzip')).toString()).toBe(html);
  expect((await decode(zlib.deflateSync(html), 'deflate')).toString()).toBe(html);
  expect((await decode(zlib.deflateRawSync(html), 'deflate')).toString()).toBe(html);
  expect((await decode(Buffer.from(html), undefined)).toString()).toBe(html);
  expect((await decode(Buffer.from('not gzip'), 'gzip')).length).toBe(0);
  // A page bigger than the cap keeps its first part, not nothing.
  const big = await decode(zlib.gzipSync('<html lang="en">' + 'a'.repeat(50_000)), 'gzip', 1000);
  expect(big.length).toBe(1000);
  expect(big.toString().startsWith('<html lang="en">')).toBe(true);
  // A cut-off stream keeps what decoded.
  const cut = zlib.gzipSync('<title>x</title>' + 'b'.repeat(100_000)).subarray(0, 200);
  expect((await decode(cut, 'gzip')).toString().startsWith('<title>x</title>')).toBe(true);
});

test.describe('owner sites skip the token step', () => {
  const { isTrustedHost } = require('../../lib/showcase/report');
  test('the domain and its subdomains are trusted; look-alikes are not', () => {
    const d = ['kevinvtran.dev'];
    expect(isTrustedHost('kevinvtran.dev', d)).toBe(true);
    expect(isTrustedHost('applypilot.kevinvtran.dev', d)).toBe(true);
    expect(isTrustedHost('ApplyPilot.KevinVTran.dev.', d)).toBe(true);
    expect(isTrustedHost('evilkevinvtran.dev', d)).toBe(false);
    expect(isTrustedHost('kevinvtran.dev.evil.com', d)).toBe(false);
    expect(isTrustedHost('example.com', d)).toBe(false);
    expect(isTrustedHost('kevinvtran.dev', [])).toBe(false);
  });
});

test('a trusted site goes straight to the check (no token lookup, no crash)', async () => {
  const express = require('express');
  const { createReportRouter } = require('../../lib/showcase/report');
  const app = express();
  // .invalid never resolves, so the check fails at "reach the site", never at the token step.
  app.use('/r', createReportRouter({ trustedDomains: ['owner.invalid'] }));
  const srv = app.listen(0);
  try {
    const port = (srv.address() as { port: number }).port;
    const own = await (await fetch(`http://127.0.0.1:${port}/r?url=owner.invalid`)).json();
    expect(own.needsToken).toBeUndefined();
    expect(own.error).not.toContain('Cannot read');
    const other = await fetch(`http://127.0.0.1:${port}/r?url=stranger.invalid`);
    expect(other.status).toBe(403);
    expect((await other.json()).needsToken).toBe(true);
    // The real-browser bug scan is open to any public site, so a name that does not resolve is a plain 400.
    const scan = await fetch(`http://127.0.0.1:${port}/r/scan?url=stranger.invalid`);
    expect(scan.status).toBe(400);
  } finally {
    srv.close();
  }
});

// Regression: the /scan handler read report.findings, but scanSite keeps findings per page
// (report.pages[].findings), so every scan came back with zero bugs.
test('the bug scan lists findings from every scanned page, worst first, with steps', () => {
  const { bugList } = require('../../lib/showcase/report');
  const f = (severity: string, title: string) => ({ severity, category: 'ui', title, where: 'button#go', steps: ['Open the page', 'Click Go'], expected: 'It works', actual: 'Nothing happens', impact: 'Visitors cannot buy.', fix: 'Wire the button to a handler. '.repeat(20) });
  const report = {
    summary: { findings: 3 },
    pages: [{ target: 'https://a.test/', findings: [f('low', 'Small tap target'), f('high', 'Dead button')] }, { target: 'https://a.test/b', findings: [f('medium', 'Missing alt text')] }],
  };
  const { bugs, total } = bugList(report);
  expect(total).toBe(3);
  expect(bugs.map((b: { title: string }) => b.title)).toEqual(['Dead button', 'Missing alt text', 'Small tap target']);
  expect(bugs[0]).toMatchObject({ severity: 'high', area: 'ui', where: 'button#go', steps: ['Open the page', 'Click Go'], expected: 'It works', actual: 'Nothing happens', impact: 'Visitors cannot buy.', fix: 'Wire the button to a handler. '.repeat(20).slice(0, 300) });
  expect(bugs[1].fix).toHaveLength(300);
  expect(bugList({ pages: [] })).toEqual({ bugs: [], total: 0, counts: { high: 0, medium: 0, low: 0 } });
});

// Shared report links: finished scans are kept for a day, at most 40.
test.describe('shared report store', () => {
  const express = require('express');
  const { createReportRouter } = require('../../lib/showcase/report');
  const fakeScan = async () => ({ summary: { high: 0, medium: 1, low: 0, findings: 1 }, ms: 5, pages: [{ target: 'https://example.com/', metrics: { finalUrl: 'https://example.com/' }, findings: [{ severity: 'medium', category: 'ui', title: 'Dead button' }] }] });
  async function setup(opts: { t: { v: number } }) {
    const app = express();
    app.use('/r', createReportRouter({ scan: fakeScan, lookup: (_h: string, _o: object, cb: (e: null) => void) => cb(null), perHour: 1000, now: () => opts.t.v }));
    const srv = app.listen(0);
    const base = `http://127.0.0.1:${(srv.address() as { port: number }).port}/r`;
    const run = async () => {
      const text = await (await fetch(`${base}/scan?url=example.com`)).text();
      return JSON.parse(text.split('\n').filter((l: string) => l.startsWith('data:')).pop()!.slice(5));
    };
    return { srv, base, run };
  }

  test('done carries a reportId that serves the same result until it expires', async () => {
    const t = { v: 1_000_000 };
    const { srv, base, run } = await setup({ t });
    try {
      const done = await run();
      expect(done.reportId).toMatch(/^[A-Za-z0-9_-]{12}$/);
      const got = await fetch(`${base}/scan/r/${done.reportId}`);
      expect(got.status).toBe(200);
      expect((await got.json()).bugs[0].title).toBe('Dead button');
      t.v += 24 * 3_600_000 - 1;
      expect((await fetch(`${base}/scan/r/${done.reportId}`)).status).toBe(200);
      t.v += 1;
      const gone = await fetch(`${base}/scan/r/${done.reportId}`);
      expect(gone.status).toBe(404);
      expect((await gone.json()).error).toBe('This report has expired. Scan the site again to get a fresh one.');
    } finally { srv.close(); }
  });

  test('only the newest 40 reports are kept', async () => {
    const t = { v: 1 };
    const { srv, base, run } = await setup({ t });
    try {
      const ids: string[] = [];
      for (let i = 0; i < 41; i++) ids.push((await run()).reportId);
      expect((await fetch(`${base}/scan/r/${ids[0]}`)).status).toBe(404);
      expect((await fetch(`${base}/scan/r/${ids[1]}`)).status).toBe(200);
      expect((await fetch(`${base}/scan/r/${ids[40]}`)).status).toBe(200);
    } finally { srv.close(); }
  });

  test('a malformed or unknown id is refused', async () => {
    const { srv, base } = await setup({ t: { v: 1 } });
    try {
      expect((await fetch(`${base}/scan/r/short`)).status).toBe(400);
      expect((await fetch(`${base}/scan/r/${'a'.repeat(13)}`)).status).toBe(400);
      expect((await fetch(`${base}/scan/r/abcdefghijkl`)).status).toBe(404);
    } finally { srv.close(); }
  });
});

// Deeper scans: ?pages=1..3 goes to scanSite, the deadline grows with each extra page.
test.describe('multi-page scan', () => {
  const express = require('express');
  const { createReportRouter } = require('../../lib/showcase/report');
  const pageOf = (url: string) => ({ target: url, metrics: { finalUrl: url, buttonsClicked: 2 }, findings: [{ severity: 'low', category: 'ui', title: 'Small tap target' }] });
  async function setup(scan: (t: { pages: number }) => Promise<unknown>, extra: object = {}) {
    const app = express();
    app.use('/r', createReportRouter({ scan, lookup: (_h: string, _o: object, cb: (e: null) => void) => cb(null), perHour: 1000, ...extra }));
    const srv = app.listen(0);
    const base = `http://127.0.0.1:${(srv.address() as { port: number }).port}/r`;
    const events = async (q: string) => (await (await fetch(`${base}/scan?url=example.com${q}`)).text()).split('\n').filter((l: string) => l.startsWith('data:')).map((l: string) => JSON.parse(l.slice(5)));
    return { srv, base, events };
  }
  const scanOf = (n: number, delay = 0) => async (t: { pages: number }) => {
    if (delay) await new Promise((r) => setTimeout(r, delay));
    const pages = ['/', '/a', '/b'].slice(0, Math.min(n, t.pages)).map((p) => pageOf(`https://example.com${p}`));
    return { summary: { high: 0, medium: 0, low: pages.length, findings: pages.length }, ms: 5, pages };
  };

  for (const bad of ['0', '4', 'x', '']) {
    test(`pages=${bad || '(empty)'} is a 400`, async () => {
      const { srv, base } = await setup(scanOf(3));
      try {
        const res = await fetch(`${base}/scan?url=example.com&pages=${bad}`);
        expect(res.status).toBe(400);
        expect((await res.json()).error).toBe('pages must be 1, 2 or 3.');
      } finally { srv.close(); }
    });
  }

  test('pages=3 reaches the scan and done reports the pages scanned; the default is 1', async () => {
    const seen: number[] = [];
    const { srv, events } = await setup((t) => { seen.push(t.pages); return scanOf(3)(t); });
    try {
      const deep = (await events('&pages=3')).pop();
      expect(deep).toMatchObject({ type: 'done', pages: 3, checked: { buttons: 6 } });
      // The same finding on every page is one bug that lists the pages.
      expect(deep.bugs.map((b: { pages?: string[] }) => b.pages)).toEqual([['https://example.com/', 'https://example.com/a', 'https://example.com/b']]);
      expect(deep).toMatchObject({ total: 1, counts: { high: 0, medium: 0, low: 1 } });
      expect((await events('')).pop()).toMatchObject({ type: 'done', pages: 1 });
      expect(seen).toEqual([3, 1]);
    } finally { srv.close(); }
  });

  test('the deadline grows by extraPageMs per extra page', async () => {
    const opts = { timeoutMs: 100, extraPageMs: 600 };
    const { srv, events } = await setup(scanOf(3, 400), opts);
    try {
      expect((await events('')).pop().type).toBe('error');
      await new Promise((r) => setTimeout(r, 400)); // the timed-out scan holds this visitor's slot until it really ends
      expect((await events('&pages=3')).pop().type).toBe('done');
    } finally { srv.close(); }
  });
});
