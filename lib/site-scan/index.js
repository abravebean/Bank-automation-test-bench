// Site scan: find bugs on any website from just a URL or pasted HTML. No source code
// and no API key needed. One headless Chromium visit per page collects:
//   ui           at desktop, tablet and phone size (see ./ui.js): sideways scrolling, cut-off
//                and overlapping text, stretched images, popups covering the page, small tap
//                targets, buttons that do nothing when clicked, a phone menu that won't open,
//                broken images, placeholder text ("lorem ipsum", "undefined", "[object Object]")
//   a11y         axe-core (missing alt text, labels, contrast, ARIA, duplicate ids…)
//   links        dead links (404/410/5xx) and empty links (href="#", javascript:)
//   console      JavaScript errors and uncaught exceptions
//   network      failed requests, insecure (http) content, oversized files
//   performance  load time, LCP, layout shift, page weight, request count
//   seo          missing title, description, lang, viewport, h1
//   spelling / grammar   see ./spelling.js
const fs = require('fs');
const { chromium } = require('playwright');
const { checkText } = require('./spelling');
const { repro } = require('./repro');
const ui = require('./ui');
const { annotate } = require('./annotate');
const { startGuardProxy } = require('./guard-proxy');
const { formChecks } = require('./forms');

const AXE = fs.readFileSync(require.resolve('axe-core/axe.min.js'), 'utf8');
const UA = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36 TestBenchSiteScan';
const SEVERITY_ORDER = { high: 0, medium: 1, low: 2 };
const AXE_SEVERITY = { critical: 'high', serious: 'medium', moderate: 'low', minor: 'low' };

function finding(category, severity, title, detail = '', where = '') {
  return { category, severity, title, detail, where };
}

function kb(bytes) {
  return bytes >= 1e6 ? `${(bytes / 1e6).toFixed(1)} MB` : `${Math.round(bytes / 1e3)} KB`;
}

function shortUrl(u) {
  return u.length > 110 ? `${u.slice(0, 107)}…` : u;
}

// Runs inside the page: DOM checks that need layout (computed sizes, image state).
function inPageChecks() {
  const out = { brokenImages: [], emptyLinks: [], placeholders: [], dupIds: [], meta: {}, links: [], skipText: [], text: '' };
  const visible = (el) => {
    const r = el.getBoundingClientRect();
    const s = getComputedStyle(el);
    return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none';
  };
  const desc = (el) => {
    let d = el.tagName.toLowerCase();
    if (el.id) d += `#${el.id}`;
    else if (el.classList.length) d += `.${[...el.classList].slice(0, 2).join('.')}`;
    return d;
  };
  for (const img of document.images) {
    if (img.complete && img.naturalWidth === 0 && (img.currentSrc || img.src)) {
      out.brokenImages.push(img.currentSrc || img.src);
      if (!out.brokenImageSel) out.brokenImageSel = img.id ? `#${img.id}` : `img[src="${img.getAttribute('src').replace(/"/g, '\\"')}"]`;
    }
  }
  for (const a of document.querySelectorAll('a')) {
    const href = (a.getAttribute('href') || '').trim();
    if (!visible(a)) continue;
    if (!href || href === '#' || /^javascript:/i.test(href)) {
      if (!a.getAttribute('role') && !a.onclick && !a.hasAttribute('aria-controls') && !a.hasAttribute('data-toggle') && !a.hasAttribute('data-bs-toggle')) {
        out.emptyLinks.push(`${desc(a)} "${(a.textContent || '').trim().slice(0, 40)}"`);
      }
    } else if (/^https?:/i.test(a.href)) out.links.push(a.href.split('#')[0]);
  }
  const ids = new Map();
  for (const el of document.querySelectorAll('[id]')) ids.set(el.id, (ids.get(el.id) || 0) + 1);
  out.dupIds = [...ids].filter(([, n]) => n > 1).map(([id, n]) => `#${id} ×${n}`);
  // Text the spell checker should ignore: non-English elements and link text (usernames, brands,
  // language lists). Read-only: dom.text stays the plain body.innerText.
  const isEn = (e) => { const l = (e.getAttribute('lang') || '').trim(); return !l || /^en([-_]|$)/i.test(l); };
  const nonEn = [...document.querySelectorAll('[lang]')].filter((e) => e !== document.documentElement && e !== document.body && !isEn(e));
  const outer = nonEn.filter((e) => !nonEn.some((o) => o !== e && o.contains(e)));
  const links = [...document.querySelectorAll('a')].filter(visible);
  out.skipText = [...outer, ...links].map((e) => (e.innerText || '').trim()).filter(Boolean);
  out.text = document.body ? document.body.innerText : '';
  const PH = /lorem ipsum|\bundefined\b|\bNaN\b|\[object Object\]|\{\{\s*[\w.]+\s*\}\}|\bTODO\b|\bnull\b(?! and)/g;
  let m;
  while ((m = PH.exec(out.text)) && out.placeholders.length < 10) {
    out.placeholders.push(out.text.slice(Math.max(0, m.index - 30), m.index + m[0].length + 30).replace(/\s+/g, ' ').trim());
  }
  const q = (s) => document.querySelector(s);
  out.meta = {
    title: document.title.trim(),
    description: (q('meta[name="description"]')?.getAttribute('content') || '').trim(),
    lang: document.documentElement.getAttribute('lang') || '',
    viewport: Boolean(q('meta[name="viewport"]')),
    h1: document.querySelectorAll('h1').length,
  };
  return out;
}

function inPagePerf() {
  const nav = performance.getEntriesByType('navigation')[0];
  const { lcp, cls } = window.__scan || { lcp: null, cls: 0 };
  const res = performance.getEntriesByType('resource');
  return {
    ttfb: nav ? Math.round(nav.responseStart) : null,
    domContentLoaded: nav ? Math.round(nav.domContentLoadedEventEnd) : null,
    load: nav ? Math.round(nav.loadEventEnd) : null,
    lcp: lcp ? Math.round(lcp) : null,
    cls: Math.round(cls * 1000) / 1000,
    requests: res.length + 1,
    bytes: res.reduce((s, r) => s + (r.transferSize || r.encodedBodySize || 0), nav ? nav.transferSize || 0 : 0),
  };
}

async function openPage(browser, viewport) {
  const context = await browser.newContext({ viewport, userAgent: UA, ignoreHTTPSErrors: false });
  // Make LCP and layout-shift entries readable later through getEntriesByType.
  // LCP and layout-shift entries are only handed to observers, so collect them from the start.
  await context.addInitScript(() => {
    window.__scan = { lcp: null, cls: 0 };
    try {
      new PerformanceObserver((l) => { for (const e of l.getEntries()) window.__scan.lcp = e.startTime; }).observe({ type: 'largest-contentful-paint', buffered: true });
      new PerformanceObserver((l) => { for (const e of l.getEntries()) if (!e.hadRecentInput) window.__scan.cls += e.value; }).observe({ type: 'layout-shift', buffered: true });
    } catch { /* old browser */ }
  });
  const page = await context.newPage();
  page.setDefaultTimeout(30_000);
  return { context, page };
}

async function load(page, target) {
  if (target.html != null) {
    let html = target.html;
    if (target.baseUrl && !/<base\s/i.test(html)) {
      const base = `<base href="${target.baseUrl.replace(/"/g, '&quot;')}">`;
      html = /<head[^>]*>/i.test(html) ? html.replace(/<head[^>]*>/i, (h) => h + base) : base + html;
    }
    await page.setContent(html, { waitUntil: 'load', timeout: 30_000 }).catch(() => {});
    return null;
  }
  const started = Date.now();
  const res = await page.goto(target.url, { waitUntil: 'load', timeout: 45_000 });
  await page.waitForLoadState('networkidle', { timeout: 8_000 }).catch(() => {});
  return { status: res ? res.status() : 0, finalUrl: page.url(), ms: Date.now() - started };
}

async function checkLinks(request, links, max) {
  const broken = [];
  const unchecked = [];
  const unique = [...new Set(links)].slice(0, max);
  let i = 0;
  async function worker() {
    while (i < unique.length) {
      const url = unique[i++];
      let status = 0;
      try {
        let r = await request.head(url, { timeout: 15_000, maxRedirects: 5, failOnStatusCode: false });
        if ([403, 404, 405, 410, 501].includes(r.status()) || r.status() >= 500) r = await request.get(url, { timeout: 15_000, maxRedirects: 5, failOnStatusCode: false });
        status = r.status();
      } catch (err) {
        status = String(err.message || err).split('\n')[0].slice(0, 80);
      }
      if (status === 404 || status === 410 || (typeof status === 'number' && status >= 500)) broken.push({ url, status });
      else if (typeof status === 'string') broken.push({ url, status });
      else if ([401, 403, 429, 999].includes(status)) unchecked.push({ url, status });
    }
  }
  await Promise.all(Array.from({ length: 6 }, worker));
  return { checked: unique.length, broken, unchecked };
}

// The same UI problem at several screen sizes becomes one finding: "… on desktop, a tablet and a phone".
const SIZE_RE = / on (desktop|a tablet|a phone)\b/;
function mergeSizes(findings) {
  const out = [];
  const byKey = new Map();
  for (const f of findings) {
    const m = f.title.match(SIZE_RE);
    if (!m) { out.push(f); continue; }
    const key = `${f.title.replace(SIZE_RE, '').replace(/\(\d+px too wide\)|\(\d+ places?\)/, '')}|${f.where.replace(/\d+px/g, '')}`;
    const first = byKey.get(key);
    if (!first) { const copy = { ...f, sizes: [m[1]] }; byKey.set(key, copy); out.push(copy); continue; }
    first.sizes.push(m[1]);
    if (!first.detail.includes(f.detail)) first.detail = `${first.detail}; ${m[1]}: ${f.detail}`;
  }
  for (const f of out) {
    if (!f.sizes) continue;
    if (f.sizes.length > 1) {
      const list = f.sizes.length === 2 ? f.sizes.join(' and ') : `${f.sizes.slice(0, -1).join(', ')} and ${f.sizes[f.sizes.length - 1]}`;
      f.title = f.title.replace(SIZE_RE, ` on ${list}`).replace(/ \(\d+px too wide\)/, '');
    }
    delete f.sizes;
  }
  return out;
}

/**
 * Scan one page. target: { url } or { html, baseUrl? }.
 * options: { checkLinks: true, maxLinks: 60, browser? }
 * Returns { target, findings, metrics, links }.
 */
async function scanPage(target, options = {}) {
  const { maxLinks = 60 } = options;
  const uiOnly = Boolean(options.uiOnly); // only what a visitor sees and clicks: no spelling, links, speed or SEO
  const say = (msg) => options.onProgress && options.onProgress(`${target.url ? new URL(target.url).pathname : 'Pasted HTML'}: ${msg}`);
  const ownBrowser = !options.browser;
  const browser = options.browser || await chromium.launch({
    executablePath: process.env.PLAYWRIGHT_CHROMIUM_PATH || undefined,
    args: ['--no-sandbox', '--disable-dev-shm-usage'],
  });
  let findings = [];
  const metrics = {};
  let sameOriginLinks = [];
  try {
    // Desktop visit: everything except the mobile layout check.
    const { context, page } = await openPage(browser, ui.VIEWPORTS.desktop);
    const consoleErrors = [];
    const failed = [];
    const big = [];
    const insecure = new Set();
    // "Failed to load resource" repeats a network failure, which is reported under network.
    page.on('console', (m) => { if (m.type() === 'error' && !m.text().startsWith('Failed to load resource')) consoleErrors.push(m.text()); });
    page.on('pageerror', (e) => consoleErrors.push(`Uncaught: ${e.message}`));
    page.on('requestfailed', (r) => {
      const why = r.failure()?.errorText || 'failed';
      if (!/ERR_ABORTED|ERR_BLOCKED_BY_CLIENT|ERR_BLOCKED_BY_ORB/.test(why)) failed.push({ url: r.url(), why });
    });
    page.on('response', async (r) => {
      const url = r.url();
      if (r.status() >= 400) failed.push({ url, why: `HTTP ${r.status()}` });
      const len = Number(r.headers()['content-length'] || 0);
      if (len > 1_000_000) big.push({ url, len });
    });
    page.on('request', (r) => { if (/^http:/i.test(r.url()) && /^https:/i.test(target.url || '')) insecure.add(r.url()); });

    say('opening the page on desktop');
    const nav = await load(page, target);
    if (nav) {
      metrics.status = nav.status;
      metrics.finalUrl = nav.finalUrl;
      if (nav.status >= 400) findings.push(finding('network', 'high', `Page returned HTTP ${nav.status}`, '', target.url));
    }

    // Dismiss nothing and click nothing: we look at the page as a first-time visitor sees it.
    const dom = await page.evaluate(inPageChecks);
    const perf = await page.evaluate(inPagePerf);
    Object.assign(metrics, perf, { title: dom.meta.title });

    for (const src of [...new Set(dom.brokenImages)].slice(0, 10)) findings.push({ ...finding('ui', 'medium', 'Broken image', 'The image did not load.', shortUrl(src)), sel: dom.brokenImageSel });
    const shots = {};
    shots.desktop = await ui.screenshot(page);
    findings.push(...ui.layoutFindings('desktop', await page.evaluate(ui.layoutChecks, 'desktop'), finding));
    for (const p of dom.placeholders) findings.push(finding('ui', 'medium', 'Placeholder or broken text on the page', '', p));
    if (dom.emptyLinks.length) findings.push(finding('links', 'low', `${dom.emptyLinks.length} link(s) go nowhere (href="#" or empty)`, dom.emptyLinks.slice(0, 5).join('; ')));
    if (dom.dupIds.length) findings.push(finding('a11y', 'low', `${dom.dupIds.length} duplicate id(s)`, dom.dupIds.slice(0, 8).join(', ')));

    const { meta } = dom;
    if (!uiOnly && !meta.title) findings.push(finding('seo', 'medium', 'Page has no <title>'));
    if (!uiOnly && !meta.description) findings.push(finding('seo', 'low', 'No meta description'));
    if (!meta.viewport) findings.push(finding('ui', 'medium', 'No viewport meta tag', 'The page will look zoomed-out on phones.'));
    if (uiOnly) { /* headings are SEO, skipped */ } else if (meta.h1 === 0) findings.push(finding('seo', 'low', 'No <h1> heading'));
    else if (meta.h1 > 1) findings.push(finding('seo', 'low', `${meta.h1} <h1> headings (expected 1)`));

    say('checking layout and accessibility');
    // Accessibility: axe-core, injected directly so no dev dependency is needed.
    try {
      // evaluate, not addScriptTag: an inline script tag is blocked by a strict CSP (script-src 'self'),
      // which made the scan report its own injection as the site's console error.
      await page.evaluate(AXE);
      const axe = await page.evaluate(() => window.axe.run(document, { resultTypes: ['violations'] }).then((r) => r.violations.map((v) => ({
        id: v.id, impact: v.impact, help: v.help, count: v.nodes.length, sample: v.nodes.slice(0, 3).map((n) => n.target.join(' ')), why: v.nodes[0]?.failureSummary || '', sel: typeof v.nodes[0]?.target?.[0] === 'string' && v.nodes[0].target.length === 1 ? v.nodes[0].target[0] : null,
      }))));
      for (const v of axe) {
        findings.push({ ...finding('a11y', AXE_SEVERITY[v.impact] || 'low', `${v.help} (${v.count} element${v.count > 1 ? 's' : ''})`, `axe rule: ${v.id}`, v.sample.join('; ')), why: v.why, sel: v.sel && v.sel !== 'html' ? v.sel : null });
      }
    } catch (err) {
      findings.push(finding('a11y', 'low', 'Accessibility check could not run', String(err.message).slice(0, 120)));
    }

    // Console errors (unique, first 10).
    for (const msg of [...new Set(consoleErrors)].slice(0, 10)) {
      findings.push(finding('console', msg.startsWith('Uncaught') ? 'high' : 'medium', 'JavaScript error in the console', '', msg.slice(0, 300)));
    }

    // Network.
    const seenFail = new Set([target.url, metrics.finalUrl]);
    for (const f of failed) {
      if (seenFail.has(f.url) || seenFail.size >= 17) continue;
      seenFail.add(f.url);
      findings.push(finding('network', 'medium', `Resource failed to load (${f.why})`, '', shortUrl(f.url)));
    }
    if (insecure.size) findings.push(finding('network', 'medium', `${insecure.size} insecure http:// request(s) on an https page`, '', [...insecure].slice(0, 3).map(shortUrl).join('; ')));
    for (const b of uiOnly ? [] : big.slice(0, 5)) findings.push(finding('performance', 'low', `Large file: ${kb(b.len)}`, '', shortUrl(b.url)));

    // Performance thresholds (Google's Core Web Vitals "needs improvement" / "poor" lines).
    if (nav && !uiOnly) {
      if (perf.ttfb > 1800) findings.push(finding('performance', 'medium', `Slow server response: ${perf.ttfb} ms to first byte`, 'Good is under 800 ms.'));
      if (perf.lcp > 4000) findings.push(finding('performance', 'medium', `Main content is slow to appear: LCP ${perf.lcp} ms`, 'Good is under 2500 ms.'));
      else if (perf.lcp > 2500) findings.push(finding('performance', 'low', `Main content appears a bit slowly: LCP ${perf.lcp} ms`, 'Good is under 2500 ms.'));
      if (perf.load > 8000) findings.push(finding('performance', 'medium', `Page takes ${(perf.load / 1000).toFixed(1)} s to fully load`));
    }
    if (uiOnly) { /* speed skipped */ } else if (perf.cls > 0.25) findings.push(finding('performance', 'medium', `Layout jumps around while loading (CLS ${perf.cls})`, 'Good is under 0.1.'));
    else if (perf.cls > 0.1) findings.push(finding('performance', 'low', `Some layout shift while loading (CLS ${perf.cls})`, 'Good is under 0.1.'));
    if (!uiOnly && perf.bytes > 5e6) findings.push(finding('performance', 'medium', `Heavy page: ${kb(perf.bytes)} downloaded`, 'Aim for under 2–3 MB.'));
    if (!uiOnly && perf.requests > 150) findings.push(finding('performance', 'low', `${perf.requests} network requests on one page`));

    // Spelling and grammar on the visible text.
    if (!uiOnly && /^en([-_]|$)/i.test(dom.meta.lang.trim() || 'en')) {
      let spell = dom.text;
      // Whole words only: blanking "re" inside "recieve" would leave a fake typo behind.
      for (const t of [...new Set(dom.skipText)].filter((x) => x.length > 2).sort((x, y) => y.length - x.length)) {
        spell = spell.replace(new RegExp(`(?<![\\w'])${t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\w'])`, 'g'), (m) => m.replace(/[^\n]/g, ' '));
      }
      findings.push(...checkText(spell));
    }
    metrics.words = (dom.text.match(/[A-Za-z]+/g) || []).length;

    // Links.
    say('pressing Tab through the page and clicking its buttons');
    // Tab through the page, then click every menu button and toggle.
    findings.push(...await ui.focusCheck(page, finding));
    const clicks = await ui.clickChecks(page, 'desktop', finding, consoleErrors);
    findings.push(...clicks.findings);
    metrics.buttonsClicked = clicks.tried;

    metrics.formsTested = 0;
    if (!uiOnly) {
      const forms = await formChecks(page, finding, { allowSubmit: Boolean(options.allowSubmit), reset: () => load(page, target).catch(() => null), onProgress: say });
      findings.push(...forms.findings);
      metrics.formsTested = forms.tried;
    }

    if (!uiOnly && options.checkLinks !== false && dom.links.length) {
      say(`checking ${Math.min(new Set(dom.links).size, maxLinks)} links`);
      const lr = await checkLinks(context.request, dom.links, maxLinks);
      metrics.linksChecked = lr.checked;
      metrics.linksFound = new Set(dom.links).size;
      for (const b of lr.broken) findings.push(finding('links', 'medium', `Broken link (${b.status})`, '', shortUrl(b.url)));
      if (lr.unchecked.length) metrics.linksBlocked = lr.unchecked.length;
    }
    if (target.url) {
      const origin = new URL(metrics.finalUrl || target.url).origin;
      sameOriginLinks = [...new Set(dom.links)].filter((l) => l.startsWith(origin));
    }
    await context.close();

    // Tablet and phone visits: layout, plus the phone menu.
    for (const size of ['tablet', 'phone']) {
      say(`checking the ${size} layout`);
      const v = await openPage(browser, ui.VIEWPORTS[size]);
      await load(v.page, target).catch(() => null);
      shots[size] = await ui.screenshot(v.page);
      findings.push(...ui.layoutFindings(size, await v.page.evaluate(ui.layoutChecks, size), finding));
      if (size === 'phone') findings.push(...await ui.phoneMenuCheck(v.page, finding).catch(() => []));
      await v.context.close();
    }
    metrics.shots = shots;
  } finally {
    if (ownBrowser) await browser.close();
  }
  findings = mergeSizes(findings);
  findings.sort((a, b) => SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity]);
  for (const f of findings) f.size = f.size || 'desktop';
  const pageName = target.url ? metrics.finalUrl || target.url : '(pasted HTML)';
  // Every finding doubles as a bug report: steps to recreate, expected, actual.
  return { target: target.url || '(pasted HTML)', findings: findings.map((f) => ({ ...f, ...repro(f, pageName) })), metrics, sameOriginLinks };
}

/**
 * Scan a site: the start page plus up to pages-1 same-site pages it links to.
 * target: { url, pages? } or { html, baseUrl? }.
 */
async function scanSite(target, options = {}) {
  // guard: every request the browser makes (pages, subresources, websockets, the link checker) goes
  // through a proxy that refuses private and local addresses.
  const guard = options.guard ? await startGuardProxy(options.guardOptions) : null;
  let browser;
  try {
    browser = await chromium.launch({
      executablePath: process.env.PLAYWRIGHT_CHROMIUM_PATH || undefined,
      args: ['--no-sandbox', '--disable-dev-shm-usage', ...(guard ? ['--force-webrtc-ip-handling-policy=disable_non_proxied_udp'] : [])],
      // Chromium skips the proxy for loopback unless told otherwise.
      ...(guard ? { proxy: { server: guard.server, bypass: '<-loopback>' } } : {}),
    });
  } catch (err) {
    if (guard) await guard.close();
    throw err;
  }
  const started = Date.now();
  const pages = [];
  const say = (m) => options.onProgress && options.onProgress(m);
  try {
    const first = await scanPage(target, { ...options, browser });
    pages.push(first);
    // "/", "/index.html" and "/?" are the same page: compare without index files, query or trailing slash.
    const same = (u) => { try { const x = new URL(u); return x.origin + x.pathname.replace(/\/(index|default)\.(html?|php|aspx?)$/i, '/').replace(/\/+$/, ''); } catch { return u; } };
    const seen = new Set([same(target.url || ''), same(first.metrics.finalUrl || '')]);
    const extra = target.url ? first.sameOriginLinks.filter((l) => !seen.has(same(l)) && seen.add(same(l))).slice(0, Math.max(0, (target.pages || 1) - 1)) : [];
    for (const url of extra) {
      try {
        pages.push(await scanPage({ url }, { ...options, browser }));
      } catch (err) {
        pages.push({ target: url, findings: [finding('network', 'high', 'Page could not be opened', String(err.message).split('\n')[0])], metrics: {} });
      }
    }
    // Screenshots with a box and an arrow on the worst bugs.
    const top = pages.flatMap((p, pi) => p.findings.map((f) => ({ f, pi })))
      .sort((a, b) => SEVERITY_ORDER[a.f.severity] - SEVERITY_ORDER[b.f.severity] || Number(Boolean(b.f.sel || b.f.text)) - Number(Boolean(a.f.sel || a.f.text)))
      .slice(0, options.annotate ?? 10);
    if (top.length) say(`drawing screenshots of the top ${top.length} bugs`);
    await annotate(browser, top, (pi) => (pi === 0 ? target : { url: pages[pi].metrics.finalUrl || pages[pi].target }), { openPage, load });
    top.forEach(({ f }, n) => { f.rank = n + 1; });
  } finally {
    await browser.close();
    if (guard) await guard.close();
  }
  const all = pages.flatMap((p) => p.findings.map((f) => ({ ...f, page: p.target })));
  const count = (k, v) => all.filter((f) => f[k] === v).length;
  return {
    scannedAt: new Date().toISOString(),
    ms: Date.now() - started,
    source: target.url ? 'url' : 'html',
    summary: {
      pages: pages.length,
      findings: all.length,
      high: count('severity', 'high'),
      medium: count('severity', 'medium'),
      low: count('severity', 'low'),
      byCategory: Object.fromEntries([...new Set(all.map((f) => f.category))].map((c) => [c, count('category', c)])),
    },
    pages: pages.map(({ sameOriginLinks, ...p }) => p),
  };
}

function toMarkdown(report) {
  const s = report.summary;
  const lines = [
    `# Site scan: ${report.pages[0]?.target}`,
    '',
    `${s.pages} page(s), ${s.findings} findings: ${s.high} high, ${s.medium} medium, ${s.low} low. Took ${(report.ms / 1000).toFixed(1)} s.`,
    '',
  ];
  for (const p of report.pages) {
    const m = p.metrics || {};
    lines.push(`## ${p.target}`, '');
    if (m.load != null) lines.push(`Load ${m.load} ms · LCP ${m.lcp ?? '–'} ms · CLS ${m.cls} · ${m.requests} requests · ${kb(m.bytes || 0)}${m.linksChecked ? ` · ${m.linksChecked} links checked` : ''}`, '');
    const files = Object.entries(m.shots || {}).filter(([, v]) => v && !v.startsWith('data:'));
    if (files.length) lines.push(`Screenshots: ${files.map(([size, f]) => `[${size}](${f})`).join(' · ')}`, '');
    if (!p.findings.length) lines.push('No problems found.', '');
    else {
      lines.push('| Severity | Type | Problem | Where |', '|---|---|---|---|');
      for (const f of p.findings) {
        const cell = (t) => String(t || '').replace(/\|/g, '\\|').replace(/\n/g, ' ');
        lines.push(`| ${f.severity} | ${f.category} | ${cell(f.title)}${f.detail ? ` — ${cell(f.detail)}` : ''} | ${cell(f.where)} |`);
      }
      lines.push('');
      lines.push('### Bug reports', '');
      p.findings.forEach((f, n) => {
        lines.push(`**${n + 1}. (${f.severity}) ${f.title}**`, '', 'Steps to recreate:');
        (f.steps || []).forEach((st, k) => lines.push(`${k + 1}. ${st}`));
        lines.push('', `Expected: ${f.expected}`, '', `Actual: ${f.actual}`, '');
        if (f.shot && !f.shot.startsWith('data:')) lines.push(`![Bug ${f.rank}](${f.shot})`, '');
      });
    }
  }
  return lines.join('\n');
}

module.exports = { scanSite, scanPage, toMarkdown };
