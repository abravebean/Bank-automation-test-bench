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
    // path -> [status, fixture]; the tracker script is served as HTML, so the browser refuses to run it.
    const ROUTES: Record<string, [number, string]> = {
      '/js-error': [200, 'forms-js-error.html'], '/undefined': [200, 'forms-undefined.html'], '/post': [200, 'forms-post.html'],
      '/cross': [200, 'forms-cross.html'], '/boom': [200, 'forms-boom.html'], '/click': [200, 'click-tracker.html'], '/denied': [200, 'forms-denied.html'],
      '/p500': [200, 'forms-post-500.html'], '/fail500': [500, ''], '/p422': [200, 'forms-post-422.html'], '/invalid': [422, 'forms-stack.html'],
      '/gmissing': [200, 'forms-get-missing.html'], '/missing': [404, ''], '/gbeacon': [200, 'forms-get-beacon.html'], '/found-stack': [200, 'forms-stack.html'],
      '/xpost': [200, 'forms-other-post.html'], '/xspa': [200, 'forms-spa-fetch.html'], '/login': [500, 'forms-stack.html'], '/signup': [500, ''],
      '/cart': [200, 'click-app-error.html'], '/late-undefined': [200, 'forms-late-undefined.html'], '/late-error': [200, 'forms-late-error.html'],
      '/spinner': [200, 'click-spinner-error.html'], '/banner': [200, 'click-slow-banner.html'],
    };
    const route: [number, string] | undefined = req.url?.startsWith('/deny') ? [403, ''] : ROUTES[(req.url || '').split('?')[0]];
    const [code, name]: [number, string] = route || [req.method === 'POST' || req.url === '/tracker.js' ? 200 : 404, 'default'];
    res.writeHead(code, { 'Content-Type': 'text/html', 'X-Content-Type-Options': 'nosniff', 'Access-Control-Allow-Origin': '*' });
    res.end(name === 'default' ? '<!doctype html><title>x</title><p>ok</p>' : name ? fixture(name).replace('__OTHER__', other) : '');
  });
  await new Promise<void>((r) => server.listen(0, r));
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

  // Seen on a 3-page scan of applypilot: one header bug became 3 "Fix now" cards and the grade fell to C.
  test('bugList makes the same bug on several pages one bug, listing every page, counted once', () => {
    const f = (where: string, extra = {}) => ({ severity: 'high', category: 'ui', title: 'A fixed bar runs off the screen on a phone', where, ...extra });
    const page = (path: string, ...findings: any[]) => ({ target: `https://a.test${path}`, findings });
    const { bugs, total, counts } = bugList({ pages: [page('/', f('header a')), page('/b', f('header a', { shot: 'data:image/jpeg;base64,AAAA' })), page('/c', f('header a'), f('footer z'))] });
    expect(bugs.map((b: any) => [b.where, b.page, b.pages])).toEqual([
      ['header a', 'https://a.test/', ['https://a.test/', 'https://a.test/b', 'https://a.test/c']],
      ['footer z', 'https://a.test/c', undefined],
    ]);
    expect(bugs[0].shot).toBe('data:image/jpeg;base64,AAAA');
    expect([total, counts]).toEqual([2, { high: 2, medium: 0, low: 0 }]);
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
  const open = { guard: true, guardOptions: { lookup: dns.lookup, ports: null }, annotate: 0 };
  // The "other" server is the same site (127.0.0.1 with another port), the way app. or api. is for www.
  const titles = (r: any, re: RegExp) => r.pages.flatMap((p: any) => p.findings).map((f: any) => f.title).filter((t: string) => re.test(t));
  const formTitles = (r: any) => forms(r).map((f: any) => f.title);
  const cutTitles = async (html: string) => titles(await scanSite({ html }, { uiOnly: true, annotate: 0 }), /cut off/);
  const uiTitles = async (name: string, re: RegExp) => titles(await scanSite({ html: fixture(name) }, { uiOnly: true, annotate: 0 }), re);
  const onlyCase = (name: string) => fixture('cutoff-on-purpose.html').split('\n').filter((l) => !/data-case="/.test(l) || l.includes(`data-case="${name}"`)).join('\n');

  test.describe('false alarms stay quiet', () => {
    test('forms: a server that answers 403 with an empty page (bot wall) is not a blank page', async () => {
      const local = await localServer();
      try {
        const r = await scanSite({ url: `${local.url}/denied` }, { ...open, allowSubmit: false });
        expect(local.hits).toContain('GET /deny?email=');
        expect(formTitles(r)).toEqual([]);
      } finally { await local.close(); }
    });
    test('forms: a search that lands on another site, where a script throws, is not our error', async () => {
      const other = await localServer();
      const local = await localServer(other.url.replace('127.0.0.1', 'localhost'));
      try {
        const r = await scanSite({ url: `${local.url}/cross` }, { ...open, allowSubmit: false });
        expect(other.hits.some((h) => h.startsWith('GET /boom'))).toBe(true);
        expect(formTitles(r)).toEqual([]);
      } finally { await local.close(); await other.close(); }
    });
    test('forms: an aborted POST on a site we do not own is not a blank page', async () => {
      const local = await localServer();
      try {
        const r = await scanSite({ url: `${local.url}/post` }, { ...open, allowSubmit: false });
        expect(formTitles(r)).toEqual([]);
        expect(r.pages[0].metrics.formsTested).toBe(1);
      } finally { await local.close(); }
    });
    test('clicks: a tracker script the browser refuses is not the button\'s error', async () => {
      const local = await localServer();
      try {
        const r = await scanSite({ url: `${local.url}/click` }, { ...open, uiOnly: true });
        expect(local.hits).toContain('GET /tracker.js');
        expect(titles(r, /Clicking/)).toEqual([]);
      } finally { await local.close(); }
    });
    for (const name of ['logo', 'search', 'hidden', 'clamp', 'fade', 'dots']) {
      test(`ui: text cut or hidden on purpose (${name}) is not "cut off"`, async () => {
        expect(await cutTitles(onlyCase(name))).toEqual([]);
      });
    }
    test('ui: a floated label with the headline wrapping around it is not "overlapping text"', async () => {
      expect(await uiTitles('overlap-float-label.html', /overlaps/)).toEqual([]);
    });
    test('ui: a save button on a card that is one big link is not "buttons on top of each other"', async () => {
      expect(await uiTitles('stacked-card-link.html', /on top of each other/)).toEqual([]);
    });
    test('ui: a solid banner whose hidden message hangs below it is not "see-through"', async () => {
      expect(await uiTitles('seethrough-stray-text.html', /See-through/)).toEqual([]);
    });
    test('ui: focus inside a shadow root is seen', async () => {
      const r = await scanSite({ html: fixture('focus-shadow.html') }, { uiOnly: true, annotate: 0 });
      expect(titles(r, /focus/i)).toEqual([]);
    });
  });

  test.describe('real bugs next to those false alarms are still reported', () => {
    const FORM = /Form submit makes the server fail|stack trace|JavaScript error|goes blank|broken text/;
    const scanForms = async (path: string, allowSubmit: boolean, other?: Local) => {
      const local = await localServer(other?.url || '');
      try { return titles(await scanSite({ url: `${local.url}${path}` }, { ...open, allowSubmit }), FORM); } finally { await local.close(); }
    };
    test('a1 owner POST answers 500', async () => {
      expect(await scanForms('/p500', true)).toContain('Form submit makes the server fail (HTTP 5xx)');
    });
    test('a2 owner POST answers 422 with a stack trace', async () => {
      expect(await scanForms('/p422', true)).toContain('Submitting the form shows an error message or stack trace to visitors');
    });
    test('a3 GET form to a missing action lands on a blank 404', async () => {
      expect(await scanForms('/gmissing', false)).toContain('The page goes blank after submitting the form');
    });
    test('a4 GET search shows a stack trace although the page beacons on submit', async () => {
      expect(await scanForms('/gbeacon', false)).toContain('Submitting the form shows an error message or stack trace to visitors');
    });
    test('b1 owner form POSTs to another subdomain that answers 500 with a stack trace', async () => {
      const app = await localServer();
      try { expect(await scanForms('/xpost', true, app)).toContain('Form submit makes the server fail (HTTP 5xx)'); } finally { await app.close(); }
    });
    test('b2 owner SPA form fetch-POSTs to an api subdomain that answers 500', async () => {
      const api = await localServer();
      try { expect(await scanForms('/xspa', true, api)).toContain('Form submit makes the server fail (HTTP 5xx)'); } finally { await api.close(); }
    });
    test('d1 clicking a button runs app code that logs "Failed to load cart: 500"', async () => {
      const local = await localServer();
      try {
        const r = await scanSite({ url: `${local.url}/cart` }, { ...open, uiOnly: true });
        expect(titles(r, /Clicking/).join('|')).toMatch(/JavaScript error/);
      } finally { await local.close(); }
    });
    test('f1 form shows "undefined" 700 ms after submit, with no request', async () => {
      expect(await scanForms('/late-undefined', false)).toContain('Submitting the form shows broken text (undefined, NaN or [object Object])');
    });
    test('f2 form throws an uncaught error 700 ms after submit', async () => {
      expect(await scanForms('/late-error', false)).toContain('Submitting the form causes a JavaScript error');
    });
    test('f3 spinner at once, uncaught error 300 ms later is blamed on that button', async () => {
      const local = await localServer();
      try {
        const r = await scanSite({ url: `${local.url}/spinner` }, { ...open, uiOnly: true });
        const f = r.pages[0].findings.find((x: any) => /Clicking a button causes a JavaScript error/.test(x.title));
        expect(f?.where).toMatch(/^button#spin "Spin then throw": Uncaught/);
      } finally { await local.close(); }
    });
    test('f4 a banner that slides away over 1.4 s does not make the button under it skipped', async () => {
      const local = await localServer();
      try {
        const r = await scanSite({ url: `${local.url}/banner` }, { ...open, uiOnly: true });
        const f = r.pages[0].findings.find((x: any) => /Clicking a button causes a JavaScript error/.test(x.title));
        expect(f?.where).toContain('Second');
      } finally { await local.close(); }
    });
    for (const [name, what] of [['stacked-card-covers', 'a card link that covers its save button'], ['stacked-card-text', "a save button on top of the card's text"]]) {
      test(`ui: ${what} is still "buttons on top of each other"`, async () => {
        expect(await uiTitles(`${name}.html`, /on top of each other/)).toHaveLength(1);
      });
    }
    test('ui: a label positioned over the headline text is still "overlapping text"', async () => {
      expect(await uiTitles('overlap-label-over-text.html', /overlaps/)).toHaveLength(1);
    });
    test('ui: a transparent fixed banner over page text is still "see-through"', async () => {
      expect(await uiTitles('seethrough-real.html', /See-through/)).not.toHaveLength(0);
    });
    test('see-through: message hanging below a solid banner, drawn over page text', async () => {
      expect(await uiTitles('seethrough-hanging-msg.html', /See-through/)).not.toHaveLength(0);
    });
    test('see-through: transparent toast with pointer-events none over page text', async () => {
      expect(await uiTitles('seethrough-pe-none.html', /See-through/)).not.toHaveLength(0);
    });
    test('c1 card with a full-size gradient overlay and really cut text', async () => {
      expect(await cutTitles(fixture('cutoff-overlay.html'))).toHaveLength(1);
    });
    test('c2 button with an icon background and really cut text', async () => {
      expect(await cutTitles(fixture('cutoff-icon.html'))).toHaveLength(1);
    });
    test('c3 button with a gradient background and really cut text', async () => {
      expect(await cutTitles(fixture('cutoff-gradient-bg.html'))).toHaveLength(1);
    });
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
