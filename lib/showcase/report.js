// /api/showcase/report: "Try it on your site". A visitor gets a short report card (grades and
// one-line findings) for a site they own.
//
// Ownership is proven the usual way: we hand out a token for the host, the visitor puts it in
// https://<host>/.well-known/ledgerline-verify.txt, and we only check a site that serves it.
// The token is an HMAC of the host, so nothing is stored. Self-check (?self=1) audits this
// site's own showcase page (SHOWCASE_PUBLIC_URL), with no token, so anyone can see a report straight away.
// The owner's own domains (SHOWCASE_TRUSTED_DOMAINS, default kevinvtran.dev) skip the token step too.
//
// Guard rails: http(s) on ports 80/443 only, no credentials in the URL, every address the host
// resolves to must be public (checked inside the socket's own lookup, so DNS rebinding can't
// swap it after the check), 5 s timeouts, 1 MB cap, at most 3 same-host redirects, and a
// per-IP rate limit.
const crypto = require('crypto');
const dns = require('dns');
const http = require('http');
const https = require('https');
const net = require('net');
const zlib = require('zlib');
const express = require('express');
const { isPublicAddress, safeLookup } = require('../net-guard');

const VERIFY_PATH = '/.well-known/ledgerline-verify.txt';
const MAX_BYTES = 1_000_000;
const TIMEOUT_MS = 5000;

/** Parse and check a visitor's URL; returns a URL or throws a plain-English Error. */
function checkUrl(raw) {
  let u;
  try {
    u = new URL(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`);
  } catch {
    throw new Error('That does not look like a web address');
  }
  if (!['http:', 'https:'].includes(u.protocol)) throw new Error('Only http and https addresses');
  if (u.username || u.password) throw new Error('Leave the username and password out of the address');
  if (u.port && !['80', '443'].includes(u.port)) throw new Error('Only the normal web ports (80 and 443)');
  if (net.isIP(u.hostname.replace(/^\[|\]$/g, '')) || !u.hostname.includes('.')) throw new Error('Use a domain name, not an IP address');
  u.hash = '';
  return u;
}

/** Undo Content-Encoding, keeping at most maxBytes of output (a bigger or cut-off page keeps what decoded). */
function decode(raw, encoding = '', maxBytes = MAX_BYTES) {
  const enc = String(encoding).trim().toLowerCase();
  const make = {
    br: () => zlib.createBrotliDecompress(),
    gzip: () => zlib.createGunzip(),
    'x-gzip': () => zlib.createGunzip(),
    deflate: () => (raw.length && (raw[0] & 0x0f) === 8 ? zlib.createInflate() : zlib.createInflateRaw()),
  }[enc];
  if (!make) return Promise.resolve(raw);
  return new Promise((resolve) => {
    const out = [];
    let size = 0;
    let finished = false;
    const z = make();
    const finish = () => {
      if (finished) return;
      finished = true;
      resolve(Buffer.concat(out).subarray(0, maxBytes));
    };
    z.on('data', (c) => {
      out.push(c);
      size += c.length;
      if (size >= maxBytes) { z.destroy(); finish(); }
    });
    z.on('end', finish);
    z.on('error', finish);
    z.on('close', finish);
    z.end(raw);
  });
}

/** One GET with the safe lookup: { status, headers, body, ms, bytes }. */
function get(url, { lookup = safeLookup, maxBytes = MAX_BYTES } = {}) {
  return new Promise((resolve, reject) => {
    const lib = url.protocol === 'https:' ? https : http;
    const t0 = Date.now();
    const req = lib.get(url, { lookup, timeout: TIMEOUT_MS, headers: { 'User-Agent': 'LedgerlineReportCard/1.0', Accept: 'text/html,*/*', 'Accept-Encoding': 'br, gzip, deflate' } }, (res) => {
      const chunks = [];
      let bytes = 0;
      let firstByte = null;
      res.on('data', (c) => {
        firstByte ??= Date.now() - t0;
        bytes += c.length;
        if (bytes <= maxBytes) chunks.push(c);
        else res.destroy();
      });
      let settled = false;
      const done = () => {
        if (settled) return;
        settled = true;
        // Ask for compression like a browser does, so the Speed grade sees what visitors get.
        const ms = firstByte ?? Date.now() - t0;
        const total = Date.now() - t0;
        decode(Buffer.concat(chunks), res.headers['content-encoding'], maxBytes).then((body) =>
          // bytes = HTML size as the browser sees it (decoded), as before compression was requested.
          resolve({ status: res.statusCode, headers: res.headers, body: body.toString('utf8'), ms, total, bytes: res.headers['content-encoding'] ? body.length : bytes }));
      };
      res.on('end', done);
      res.on('close', done);
    });
    req.on('timeout', () => req.destroy(new Error('The site took longer than 5 seconds')));
    req.on('error', reject);
  });
}

/** GET that follows up to 3 redirects on the same host. */
async function getFollow(url, opts) {
  let cur = url;
  for (let i = 0; i < 4; i++) {
    const r = await get(cur, opts);
    if (r.status >= 300 && r.status < 400 && r.headers.location) {
      const next = new URL(r.headers.location, cur);
      if (next.hostname !== url.hostname || !['http:', 'https:'].includes(next.protocol)) return { ...r, url: cur, offHost: next.hostname };
      cur = next;
      continue;
    }
    return { ...r, url: cur };
  }
  throw new Error('Too many redirects');
}

const grade = (pct) => (pct >= 0.9 ? 'A' : pct >= 0.75 ? 'B' : pct >= 0.6 ? 'C' : pct >= 0.4 ? 'D' : 'F');

/** Turn one fetched page into graded categories of { ok, text } findings. Pure, for tests. */
function grade_(page) {
  const h = page.headers;
  const html = page.body;
  const has = (re) => re.test(html);
  const imgs = html.match(/<img\b[^>]*>/gi) || [];
  const noAlt = imgs.filter((t) => !/\balt\s*=/i.test(t)).length;
  const https_ = page.url.protocol === 'https:';
  // A CSP can also come in a <meta http-equiv> tag (static hosts such as GitHub Pages); browsers enforce it
  // the same way, except frame-ancestors, which only works as a header.
  const metaCsp = (html.match(/<meta[^>]+http-equiv\s*=\s*["']?content-security-policy["']?[^>]*>/i) || [''])[0];
  const csp = h['content-security-policy'] || (metaCsp.match(/\bcontent\s*=\s*("([^"]*)"|'([^']*)')/i) || [])[2] || '';
  const cats = [
    {
      name: 'Security',
      checks: [
        [https_, https_ ? 'Uses HTTPS, so traffic is encrypted' : 'No HTTPS: anyone on the Wi-Fi can read the traffic'],
        [Boolean(h['strict-transport-security']), h['strict-transport-security'] ? 'Tells browsers to always use HTTPS (HSTS)' : 'Missing HSTS: a first visit can be downgraded to plain HTTP'],
        [Boolean(csp), csp ? `Has a Content Security Policy against injected scripts${h['content-security-policy'] ? '' : ' (in a meta tag)'}` : 'No Content Security Policy: injected scripts would run freely'],
        [Boolean(h['x-frame-options'] || /frame-ancestors/i.test(h['content-security-policy'] || '')), (h['x-frame-options'] || /frame-ancestors/i.test(h['content-security-policy'] || '')) ? 'Blocks other sites from framing it (clickjacking)' : 'Other sites can frame this page (clickjacking risk)'],
        [/nosniff/i.test(h['x-content-type-options'] || ''), /nosniff/i.test(h['x-content-type-options'] || '') ? 'Stops browsers guessing file types (nosniff)' : 'Missing nosniff: browsers may guess file types'],
        [!h['x-powered-by'], h['x-powered-by'] ? `Announces its server software (${String(h['x-powered-by']).slice(0, 30)})` : 'Does not announce its server software'],
      ],
    },
    {
      name: 'Speed',
      checks: [
        [page.ms < 600, `First byte in ${page.ms} ms${page.ms < 600 ? '' : ': slow, aim for under 600 ms'}`],
        [page.bytes < 500_000, `Page HTML is ${Math.round(page.bytes / 1024)} KB${page.bytes < 500_000 ? '' : ': heavy, aim for under 500 KB'}`],
        [/gzip|br|zstd/i.test(h['content-encoding'] || ''), h['content-encoding'] ? `Compressed (${h['content-encoding']})` : 'Not compressed: turning on gzip or Brotli makes it faster'],
      ],
    },
    {
      name: 'Accessibility',
      checks: [
        [has(/<html[^>]*\blang\s*=/i), has(/<html[^>]*\blang\s*=/i) ? 'Declares its language, so screen readers pronounce it right' : 'No page language set: screen readers may mispronounce it'],
        [noAlt === 0, noAlt === 0 ? (imgs.length ? `All ${imgs.length} image${imgs.length === 1 ? ' has' : 's have'} alt text` : 'No images, so nothing needs alt text') : `${noAlt} of ${imgs.length} images have no alt text`],
        [has(/<meta[^>]+name=["']?viewport/i), has(/<meta[^>]+name=["']?viewport/i) ? 'Set up for phones (viewport)' : 'Not set up for phones: no viewport tag'],
      ],
    },
    {
      name: 'Basics',
      checks: [
        [has(/<title>[^<]{2,}<\/title>/i), has(/<title>[^<]{2,}<\/title>/i) ? 'Has a page title' : 'No page title'],
        [has(/<meta[^>]+name=["']?description/i), has(/<meta[^>]+name=["']?description/i) ? 'Has a search-result description' : 'No meta description for search results'],
        [has(/<h1[\s>]/i), has(/<h1[\s>]/i) ? 'Has a main heading' : 'No main heading (h1)'],
      ],
    },
  ];
  return cats.map((c) => {
    const passed = c.checks.filter(([ok]) => ok).length;
    return { name: c.name, grade: grade(passed / c.checks.length), passed, total: c.checks.length, findings: c.checks.map(([ok, text]) => ({ ok, text })) };
  });
}

function overall(cats) {
  const p = cats.reduce((s, c) => s + c.passed, 0);
  const t = cats.reduce((s, c) => s + c.total, 0);
  return grade(p / t);
}

/** Sites the owner runs (SHOWCASE_TRUSTED_DOMAINS, comma-separated) skip the token step. */
function isTrustedHost(host, domains) {
  const h = String(host).toLowerCase().replace(/\.$/, '');
  return domains.some((d) => h === d || h.endsWith(`.${d}`));
}

// scanSite's report keeps findings per page (report.pages[].findings), not at the top level.
// Worst first, capped at 30, each with what the visitor needs to recreate it.
function bugList(report) {
  const rank = { high: 0, medium: 1, low: 2 };
  const cut = (v, n) => String(v || '').slice(0, n);
  // One bug in a shared header shows on every page: same title at the same place is one bug
  // with a list of pages, so it gets one card and counts once in the grade.
  const groups = new Map();
  for (const p of report.pages || []) {
    for (const f of p.findings || []) {
      const key = `${f.category}|${f.severity}|${f.title}|${f.where}`;
      const page = p.metrics?.finalUrl || p.target;
      const g = groups.get(key);
      if (g) { if (!g.pages.includes(page)) g.pages.push(page); if (!g.f.shot && f.shot) g.f = f; } else groups.set(key, { f, pages: [page] });
    }
  }
  const all = [...groups.values()].sort((a, b) => (rank[a.f.severity] ?? 3) - (rank[b.f.severity] ?? 3));
  const counts = { high: 0, medium: 0, low: 0 };
  for (const { f } of all) if (f.severity in counts) counts[f.severity] += 1;
  const bugs = all.slice(0, 30).map(({ f, pages }, i) => ({
    id: i + 1,
    severity: f.severity,
    area: f.category,
    title: cut(f.title, 200),
    impact: cut(f.impact, 200),
    fix: cut(f.fix, 300),
    where: cut(f.where, 160),
    page: cut(pages[0], 300),
    ...(pages.length > 1 ? { pages: pages.slice(0, 5).map((u) => cut(u, 300)) } : {}),
    steps: (f.steps || []).slice(0, 6).map((st) => cut(st, 200)),
    expected: cut(f.expected, 240),
    actual: cut(f.actual, 240),
    ...(typeof f.shot === 'string' && f.shot.startsWith('data:image/') ? { shot: f.shot } : {}),
  }));
  return { bugs, total: all.length, counts };
}

/** The bug-scan grade: 100 minus 12 per high, 5 per medium and 1 per low bug, as a letter. */
function bugGrade({ high = 0, medium = 0, low = 0 }) {
  const score = Math.max(0, 100 - 12 * high - 5 * medium - low);
  return { letter: grade(score / 100), score };
}

// What a visitor reads while waiting: "/: opening the page on desktop" becomes "Opening the page on desktop".
// With several pages the path stays so the visitor sees which page is being checked ("/pricing: checking layout"); only the start page's "/: " goes.
const friendly = (m, multi) => {
  const t = String(m).replace(multi ? /^\/: / : /^(\/\S*|Pasted HTML): /, '');
  return t.charAt(0).toUpperCase() + t.slice(1);
};

function createReportRouter({ scan = (...args) => require('../site-scan').scanSite(...args), lookup = safeLookup, timeoutMs = 150_000, extraPageMs = 90_000, maxScans = Number(process.env.SCAN_MAX) || 2, trustedDomains = (process.env.SHOWCASE_TRUSTED_DOMAINS ?? 'kevinvtran.dev').split(',').map((d) => d.trim().toLowerCase()).filter(Boolean), secret = process.env.SHOWCASE_SECRET || crypto.randomBytes(32).toString('hex'), perHour = 6, now = Date.now, publicUrl = process.env.SHOWCASE_PUBLIC_URL } = {}) {
  const router = express.Router();
  const tokenFor = (host) => `ledgerline-verify=${crypto.createHmac('sha256', secret).update(host.toLowerCase()).digest('hex').slice(0, 32)}`;
  const hits = new Map();
  const limited = (ip) => {
    const t = now();
    const list = (hits.get(ip) || []).filter((x) => t - x < 3_600_000);
    if (list.length >= perHour) return true;
    list.push(t);
    hits.set(ip, list);
    if (hits.size > 10_000) hits.clear();
    return false;
  };

  router.get('/token', (req, res) => {
    try {
      const u = checkUrl(String(req.query.url || ''));
      if (isTrustedHost(u.hostname, trustedDomains)) return res.json({ host: u.hostname, trusted: true });
      res.json({ host: u.hostname, token: tokenFor(u.hostname), file: `${u.protocol}//${u.host}${VERIFY_PATH}` });
    } catch (err) {
      res.status(400).json({ error: err.message });
    }
  });

  // Bug scan in a real browser, for any public site. The browser reaches the internet only through
  // lib/site-scan/guard-proxy.js, so a page cannot steer it at a private network. One scan per
  // visitor and at most maxScans at once; forms are only really submitted on the owner's own sites.
  // Streams server-sent events: progress..., then one done (or error).
  const activeIps = new Set();
  let active = 0;

  // Finished scans stay in memory for a day so a link can be sent to whoever fixes the bugs.
  const REPORT_TTL_MS = 24 * 3_600_000;
  const MAX_REPORTS = 40;
  const reports = new Map(); // id -> { result, at }; Map order is oldest first
  const keepReport = (result) => {
    const id = crypto.randomBytes(9).toString('base64url');
    reports.set(id, { result, at: now() });
    while (reports.size > MAX_REPORTS) reports.delete(reports.keys().next().value);
    return id;
  };
  router.get('/scan/r/:id', (req, res) => {
    if (!/^[A-Za-z0-9_-]{12}$/.test(req.params.id)) return res.status(400).json({ error: 'That is not a report link.' });
    const hit = reports.get(req.params.id);
    if (!hit || now() - hit.at >= REPORT_TTL_MS) {
      reports.delete(req.params.id);
      return res.status(404).json({ error: 'This report has expired. Scan the site again to get a fresh one.' });
    }
    res.json(hit.result);
  });
  router.get('/scan', async (req, res) => {
    let target;
    try {
      target = checkUrl(String(req.query.url || ''));
    } catch (err) {
      return res.status(400).json({ error: err.message });
    }
    const rawPages = req.query.pages;
    if (rawPages !== undefined && !/^[123]$/.test(String(rawPages))) return res.status(400).json({ error: 'pages must be 1, 2 or 3.' });
    const pages = Number(rawPages ?? 1);
    const unresolved = await new Promise((done) => lookup(target.hostname, {}, (err) => done(err || null)));
    if (unresolved) {
      return res.status(400).json({ error: unresolved.code === 'EPRIVATE' ? 'That address points at a private or local network.' : 'We could not find that website. Check the address.' });
    }
    if (activeIps.has(req.ip)) return res.status(429).set('Retry-After', '30').json({ error: 'You already have a scan running. Wait for it to finish.' });
    if (active >= maxScans) return res.status(429).set('Retry-After', '30').json({ error: 'The scanner is busy right now. Try again in a minute.' });
    if (limited(req.ip)) return res.status(429).set('Retry-After', '3600').json({ error: 'That is a lot of scans. Try again in an hour.' });

    activeIps.add(req.ip);
    active += 1;
    let closed = false;
    let finished = false;
    const write = (chunk) => { if (!closed && !res.writableEnded) res.write(chunk); };
    const send = (event) => write(`data: ${JSON.stringify(event)}\n\n`);
    const ping = setInterval(() => write(': ping\n\n'), 10_000);
    const end = () => { if (!finished) { finished = true; clearInterval(ping); clearTimeout(deadline); if (!closed) res.end(); } };
    const deadline = setTimeout(() => {
      if (finished) return;
      send({ type: 'error', error: 'The scan took too long and was stopped. Try a smaller site or try again.' });
      end();
    }, timeoutMs + extraPageMs * (pages - 1));
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache, no-transform', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
    res.flushHeaders();
    res.on('close', () => { closed = true; });

    // The slot frees when the scan really ends, even after a timeout or a closed tab.
    Promise.resolve()
      .then(() => scan({ url: target.href, pages }, { annotate: 8, guard: true, allowSubmit: isTrustedHost(target.hostname, trustedDomains), onProgress: (m) => { if (!finished) send({ type: 'progress', msg: friendly(m, pages > 1) }); } }))
      .then((r) => {
        if (finished) return;
        const { bugs, total, counts } = bugList(r);
        const m = r.pages[0]?.metrics || {};
        const sum = (k) => r.pages.reduce((n, p) => n + (p.metrics?.[k] || 0), 0);
        const result = {
          site: target.hostname,
          url: m.finalUrl || target.href,
          grade: bugGrade(counts),
          counts,
          total,
          checked: { buttons: sum('buttonsClicked'), forms: sum('formsTested'), links: sum('linksChecked'), sizes: 3 },
          ms: r.ms,
          pages: r.pages.length,
          bugs,
        };
        send({ type: 'done', ...result, reportId: keepReport(result) });
        end();
      }, (err) => {
        if (finished) return;
        send({ type: 'error', error: String((err && err.message) || 'The scan failed').split('\n')[0].slice(0, 200) });
        end();
      })
      .finally(() => {
        activeIps.delete(req.ip);
        active -= 1;
      });
  });

  router.get('/', async (req, res) => {
    if (limited(req.ip)) return res.status(429).set('Retry-After', '3600').json({ error: 'That is a lot of reports. Try again in an hour.' });
    try {
      let page;
      let target;
      if (req.query.self === '1') {
        // This site's own showcase page. The URL is fixed, never from the visitor: the public
        // address when SHOWCASE_PUBLIC_URL is set (so HTTPS and proxy headers count), else loopback.
        if (publicUrl) {
          target = new URL('/showcase/', publicUrl);
          page = await getFollow(target);
          page.label = target.hostname;
        } else {
          target = new URL(`http://127.0.0.1:${req.socket.localPort}/showcase/`);
          page = await getFollow(target, { lookup: dns.lookup });
          page.label = 'this site (local copy)';
        }
      } else {
        target = checkUrl(String(req.query.url || ''));
        if (!isTrustedHost(target.hostname, trustedDomains)) {
          const proof = await get(new URL(VERIFY_PATH, target), { maxBytes: 4096 }).catch(() => null);
          if (!proof || proof.status !== 200 || !proof.body.includes(tokenFor(target.hostname))) {
            return res.status(403).json({ error: `We could not find your token at ${target.protocol}//${target.host}${VERIFY_PATH}. Add it and try again.`, needsToken: true });
          }
        }
        page = await getFollow(target);
        page.label = target.hostname;
      }
      if (page.status >= 400) return res.status(422).json({ error: `The site answered ${page.status}` });
      const categories = grade_(page);
      res.json({ site: page.label, overall: overall(categories), categories, ms: page.ms, checkedAt: new Date().toISOString() });
    } catch (err) {
      res.status(422).json({ error: err.code === 'EPRIVATE' ? 'That address points at a private or local network.' : err.message || 'Could not reach the site' });
    }
  });

  return router;
}

module.exports = { createReportRouter, bugList, bugGrade, isTrustedHost, checkUrl, isPublicAddress, gradePage: grade_, overall, VERIFY_PATH, decode };
