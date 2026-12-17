import { test, expect } from '@playwright/test';
import * as dns from 'node:dns';
import * as fs from 'node:fs';
import * as http from 'node:http';
import * as net from 'node:net';
import * as path from 'node:path';
import type { AddressInfo } from 'node:net';
/* eslint-disable @typescript-eslint/no-var-requires */
const { scanSite } = require('../../lib/site-scan');
const { startGuardProxy } = require('../../lib/site-scan/guard-proxy');
const { bugGrade, bugList } = require('../../lib/showcase/report');
/* eslint-enable @typescript-eslint/no-var-requires */

const fixture = (name: string) => fs.readFileSync(path.join(__dirname, '../fixtures/site-scan', name), 'utf8');

type Local = { url: string; hits: string[]; posts: string[]; close: () => Promise<void> };
/** A local web server: serves the forms fixtures, records every request and every POST. */
async function localServer(other = ''): Promise<Local> {
  const hits: string[] = [];
  const posts: string[] = [];
  const server = http.createServer((req, res) => {
    hits.push(`${req.method} ${req.url}`);
    if (req.method === 'POST') posts.push(req.url || '');
    req.resume();
    const name = { '/js-error': 'forms-js-error.html', '/undefined': 'forms-undefined.html', '/post': 'forms-post.html', '/cross': 'forms-cross.html', '/boom': 'forms-boom.html', '/click': 'click-tracker.html', '/denied': 'forms-denied.html' }[req.url || ''];
    // The tracker script is served as HTML, so the browser refuses to run it.
    if (req.url?.startsWith('/deny')) { res.writeHead(403, { 'Content-Type': 'text/html' }); res.end(''); return; }
    res.writeHead(name || req.method === 'POST' || req.url === '/tracker.js' ? 200 : 404, { 'Content-Type': 'text/html', 'X-Content-Type-Options': 'nosniff' });
    res.end(name ? fixture(name).replace('__OTHER__', other) : '<!doctype html><title>x</title><p>ok</p>');
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  const { port } = server.address() as AddressInfo;
  return { url: `http://127.0.0.1:${port}`, hits, posts, close: () => new Promise((r) => { server.close(() => r()); server.closeAllConnections(); }) };
}

const forms = (r: any) => r.pages.flatMap((p: any) => p.findings).filter((f: any) => f.category === 'forms');

test.describe('@site-scan Bugsight backend', () => {
  test('bugGrade: 100 minus 12 per high, 5 per medium, 1 per low, then a letter', () => {
    expect(bugGrade({ high: 0, medium: 0, low: 0 })).toEqual({ letter: 'A', score: 100 });
    expect(bugGrade({ high: 1, medium: 2, low: 3 })).toEqual({ letter: 'B', score: 75 });
    expect(bugGrade({ high: 2, medium: 1, low: 0 })).toEqual({ letter: 'C', score: 71 });
    expect(bugGrade({ high: 3, medium: 1, low: 0 })).toEqual({ letter: 'D', score: 59 });
    expect(bugGrade({ high: 9, medium: 9, low: 9 })).toEqual({ letter: 'F', score: 0 });
  });

  test('bugList numbers the bugs and carries page and screenshot', () => {
    const shot = 'data:image/jpeg;base64,AAAA';
    const f = (severity: string, title: string, extra = {}) => ({ severity, category: 'ui', title, where: 'w', steps: ['s'], expected: 'e', actual: 'a', ...extra });
    const { bugs, total } = bugList({
      summary: { findings: 3 },
      pages: [
        { target: 'https://a.test', metrics: { finalUrl: 'https://a.test/home' }, findings: [f('low', 'low one'), f('high', 'high one', { shot })] },
        { target: 'https://a.test/x', findings: [f('medium', 'mid one', { shot: '/tmp/file.jpg' })] },
      ],
    });
    expect(total).toBe(3);
    expect(bugs.map((b: any) => [b.id, b.title, b.page])).toEqual([[1, 'high one', 'https://a.test/home'], [2, 'mid one', 'https://a.test/x'], [3, 'low one', 'https://a.test/home']]);
    expect(bugs[0].shot).toBe(shot);
    expect(bugs[1]).not.toHaveProperty('shot'); // only inline images go to the browser
  });

  test('the guard proxy refuses private addresses, bad ports and rebinding names', async () => {
    const local = await localServer();
    const proxy = await startGuardProxy({ ports: null });
    try {
      const { port } = new URL(proxy.server);
      const viaProxy = (target: string) => new Promise<number>((resolve) => {
        const req = http.request({ host: '127.0.0.1', port: Number(port), path: target, headers: { Host: new URL(target).host } }, (res) => { res.resume(); resolve(res.statusCode || 0); });
        req.on('error', () => resolve(0));
        req.end();
      });
      const connect = (target: string) => new Promise<string>((resolve) => {
        const s = net.connect(Number(port), '127.0.0.1', () => s.write(`CONNECT ${target} HTTP/1.1\r\nHost: ${target}\r\n\r\n`));
        s.once('data', (d) => { resolve(d.toString().split('\r\n')[0]); s.destroy(); });
        s.on('error', () => resolve('error'));
      });
      expect(await viaProxy(`${local.url}/secret`)).toBe(403);
      expect(await viaProxy('http://localhost/')).toBe(403);
      expect(await viaProxy('http://[::1]/')).toBe(403);
      expect(await connect(`127.0.0.1:${new URL(local.url).port}`)).toMatch(/403/);
      expect(await connect('localhost:443')).toMatch(/403/);
      expect(local.hits).toEqual([]);
    } finally {
      await proxy.close();
      await local.close();
    }
  });

  test('the guard proxy only allows ports 80 and 443 by default', async () => {
    const local = await localServer();
    const proxy = await startGuardProxy({ lookup: dns.lookup });
    try {
      const { port } = new URL(proxy.server);
      const status = await new Promise<number>((resolve) => {
        const req = http.request({ host: '127.0.0.1', port: Number(port), path: `${local.url}/x` }, (res) => { res.resume(); resolve(res.statusCode || 0); });
        req.on('error', () => resolve(0));
        req.end();
      });
      expect(status).toBe(403);
      expect(local.hits).toEqual([]);
    } finally {
      await proxy.close();
      await local.close();
    }
  });

  test('guard: true keeps the browser and the link checker off a local server; a lenient lookup lets them in', async () => {
    const local = await localServer();
    const html = `<!doctype html><html lang="en"><head><title>Links</title></head><body><main><h1>Links</h1><p>A page that links to a server on this machine, and shows an image from it.</p><a href="${local.url}/linked">Linked page</a><img alt="Pixel" src="${local.url}/pixel.png"></main></body></html>`;
    try {
      const guarded = await scanSite({ html }, { guard: true, annotate: 0 });
      expect(local.hits, 'guarded: nothing reaches the server').toEqual([]);
      expect(guarded.pages[0].metrics.linksChecked).toBe(1);

      const guardedPage = await scanSite({ url: `${local.url}/js-error` }, { guard: true, annotate: 0 }).catch((e: Error) => e);
      expect(local.hits, 'guarded: a local page cannot be opened').toEqual([]);
      if (!(guardedPage instanceof Error)) expect(JSON.stringify(guardedPage.pages[0].findings)).toMatch(/403|failed/i);

      const open = await scanSite({ html }, { guard: true, guardOptions: { lookup: dns.lookup, ports: null }, annotate: 0 });
      expect(local.hits.join('\n'), 'lenient lookup: the link checker reaches it through the proxy').toMatch(/(HEAD|GET) \/linked/);
      expect(open.pages[0].metrics.linksChecked).toBe(1);

      local.hits.length = 0;
      await scanSite({ html }, { annotate: 0 });
      expect(local.hits.join('\n'), 'unguarded control: it was reachable all along').toMatch(/(HEAD|GET) \/linked/);
    } finally {
      await local.close();
    }
  });

  test('formChecks finds a form that throws a script error and one that prints "undefined"', async () => {
    const local = await localServer();
    const open = { guard: true, guardOptions: { lookup: dns.lookup, ports: null }, annotate: 0, allowSubmit: false };
    try {
      const err = await scanSite({ url: `${local.url}/js-error` }, open);
      expect(forms(err).map((f: any) => f.title)).toContain('Submitting the form causes a JavaScript error');
      expect(err.pages[0].metrics.formsTested).toBe(1);
      const bad = forms(err).find((f: any) => /JavaScript error/.test(f.title));
      expect(bad.severity).toBe('high');
      expect(bad.steps.length).toBeGreaterThan(2);
      expect(bad.expected).toBeTruthy();

      const undef = await scanSite({ url: `${local.url}/undefined` }, open);
      const f = forms(undef).find((x: any) => /undefined/.test(x.title));
      expect(f, 'undefined result found').toBeTruthy();
      expect(f.severity).toBe('medium');
      expect(f.detail).toContain('Your fee is undefined');
    } finally {
      await local.close();
    }
  });

  test('allowSubmit: false sends no POST; allowSubmit: true does', async () => {
    const local = await localServer();
    const open = { guard: true, guardOptions: { lookup: dns.lookup, ports: null }, annotate: 0 };
    try {
      await scanSite({ url: `${local.url}/post` }, { ...open, allowSubmit: false });
      expect(local.posts).toEqual([]);
      const r = await scanSite({ url: `${local.url}/post` }, { ...open, allowSubmit: true });
      expect(local.posts.length).toBeGreaterThanOrEqual(2);
      expect(r.pages[0].metrics.formsTested).toBe(1);
    } finally {
      await local.close();
    }
  });
  test('forms: no verdict on the server\'s answer when we aborted the POST; no blame for another site\'s errors', async () => {
    const other = await localServer();
    const local = await localServer(other.url);
    const open = { guard: true, guardOptions: { lookup: dns.lookup, ports: null }, annotate: 0, allowSubmit: false };
    try {
      // Aborted POST: Chromium shows a blank error page, which is ours, not the site's.
      const post = await scanSite({ url: `${local.url}/post` }, open);
      expect(forms(post).map((f: any) => f.title)).toEqual([]);
      expect(post.pages[0].metrics.formsTested).toBe(1);
      // A bot wall that answers 403 with an empty page is the server's answer, not a page that went blank.
      const denied = await scanSite({ url: `${local.url}/denied` }, open);
      expect(local.hits).toContain('GET /deny?email=');
      expect(forms(denied).map((f: any) => f.title)).toEqual([]);
      // A GET form that lands on a different origin, where a script throws.
      const cross = await scanSite({ url: `${local.url}/cross` }, open);
      expect(other.hits.some((h) => h.startsWith('GET /boom'))).toBe(true);
      expect(forms(cross).map((f: any) => f.title)).toEqual([]);
    } finally {
      await local.close();
      await other.close();
    }
  });

  test('clicks: a tracker script the browser refuses is not the button\'s error', async () => {
    const local = await localServer();
    try {
      const r = await scanSite({ url: `${local.url}/click` }, { guard: true, guardOptions: { lookup: dns.lookup, ports: null }, annotate: 0, uiOnly: true });
      expect(local.hits).toContain('GET /tracker.js');
      expect(r.pages[0].findings.map((f: any) => f.title).filter((t: string) => /JavaScript error/.test(t) && /Clicking/.test(t))).toEqual([]);
    } finally {
      await local.close();
    }
  });

  test('ui: text hidden or faded on purpose is not "cut off", and focus inside a shadow root is seen', async () => {
    const cut = await scanSite({ html: fixture('cutoff-on-purpose.html') }, { uiOnly: true, annotate: 0 });
    expect(cut.pages[0].findings.map((f: any) => f.title).filter((t: string) => /cut off/.test(t))).toEqual([]);
    const shadow = await scanSite({ html: fixture('focus-shadow.html') }, { uiOnly: true, annotate: 0 });
    expect(shadow.pages[0].findings.map((f: any) => f.title).filter((t: string) => /focus/i.test(t))).toEqual([]);
  });

  test('/scan streams progress then done; refuses private hosts, a second scan from the same visitor', async () => {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const express = require('express');
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const { createReportRouter } = require('../../lib/showcase/report');
    let release: () => void = () => {};
    const gate = new Promise<void>((r) => { release = r; });
    const calls: any[] = [];
    const report = {
      ms: 1234,
      summary: { findings: 2, high: 1, medium: 1, low: 0 },
      pages: [{ target: 'https://shop.example/', metrics: { finalUrl: 'https://shop.example/home', buttonsClicked: 4, formsTested: 1, linksChecked: 9 }, findings: [
        { severity: 'medium', category: 'ui', title: 'm', where: '', steps: ['s'], expected: 'e', actual: 'a' },
        { severity: 'high', category: 'forms', title: 'h', where: '', steps: ['s'], expected: 'e', actual: 'a', shot: 'data:image/jpeg;base64,AAAA' },
      ] }],
    };
    const scan = async (target: any, opts: any) => {
      calls.push({ target, opts: { ...opts, onProgress: undefined } });
      opts.onProgress('/: opening the page on desktop');
      await gate;
      return report;
    };
    const lookup = (host: string, _o: unknown, cb: (e: any, a?: string, f?: number) => void) => (host === 'private.example' ? cb(Object.assign(new Error('x'), { code: 'EPRIVATE' })) : cb(null, '93.184.216.34', 4));
    const app = express();
    app.use('/r', createReportRouter({ scan, lookup, trustedDomains: ['owner.example'], perHour: 50, maxScans: 1 }));
    const srv = app.listen(0);
    const base = `http://127.0.0.1:${(srv.address() as AddressInfo).port}/r/scan`;
    try {
      const priv = await fetch(`${base}?url=private.example`);
      expect([priv.status, (await priv.json()).error]).toEqual([400, 'That address points at a private or local network.']);
      expect((await fetch(`${base}?url=127.0.0.1`)).status).toBe(400);
      expect((await fetch(`${base}?url=localhost`)).status).toBe(400);

      const res = await fetch(`${base}?url=shop.example`);
      expect(res.headers.get('content-type')).toContain('text/event-stream');
      const reader = res.body!.getReader();
      const dec = new TextDecoder();
      let text = '';
      while (!/opening the page/i.test(text)) text += dec.decode((await reader.read()).value);
      // Same visitor again: 429. (Same IP here, so the per-visitor rule answers first.)
      const again = await fetch(`${base}?url=other.example`);
      expect([again.status, again.headers.get('retry-after')]).toEqual([429, '30']);
      release();
      for (let r = await reader.read(); !r.done; r = await reader.read()) text += dec.decode(r.value);
      const events = text.split('\n\n').filter((b) => b.startsWith('data: ')).map((b) => JSON.parse(b.slice(6)));
      expect(events.map((e) => e.type)).toEqual(['progress', 'done']);
      expect(events[0].msg).toBe('Opening the page on desktop');
      const done = events[1];
      expect(done).toMatchObject({ site: 'shop.example', url: 'https://shop.example/home', grade: { letter: 'B', score: 83 }, counts: { high: 1, medium: 1, low: 0 }, total: 2, checked: { buttons: 4, forms: 1, links: 9, sizes: 3 }, ms: 1234 });
      expect(done.bugs.map((b: any) => [b.id, b.severity, b.page, Boolean(b.shot)])).toEqual([[1, 'high', 'https://shop.example/home', true], [2, 'medium', 'https://shop.example/home', false]]);
      expect(calls[0].opts).toMatchObject({ annotate: 8, guard: true, allowSubmit: false });
      // The slot is free again once the scan has ended, and a trusted host may submit forms.
      const next = await fetch(`${base}?url=owner.example`);
      expect(next.status).toBe(200);
      await next.text();
      expect(calls[1].opts.allowSubmit).toBe(true);
    } finally {
      release();
      srv.close();
    }
  });
});
