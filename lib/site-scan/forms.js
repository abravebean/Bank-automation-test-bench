// Form testing: submit each visible form (at most 3) twice, once empty and once with odd but
// plausible values, and watch what the page does. Passwords are never filled.
//
// On sites we do not own (allowSubmit false) every request that is not a GET or HEAD is aborted
// while forms are tested, so a stranger's server never receives a POST from us.

const MAX_FORMS = 3;
const WAIT_MS = 1500;
const LONG = `${'Ünïcode "quoted" \'text\' <b>bold</b> 😀 '.repeat(10)}`.slice(0, 300);
const LEAK = /\bat [\w$.<>]+ \([^)]*:\d+:\d+\)|Traceback \(most recent|SQL syntax|Internal Server Error|Cannot read propert|\bSyntaxError\b|\bTypeError\b|\bReferenceError\b|Unhandled Exception|Stack trace:|Warning: .* on line \d+|ORA-\d{5}|SQLSTATE/gi;
const PLACEHOLDER = /\bundefined\b|\bNaN\b|\[object Object\]/g;
// Requests we abort on purpose come back to the page as network failures: not the site's bug.
const OUR_ABORT = /Failed to fetch|NetworkError|Load failed|net::ERR_FAILED|ERR_BLOCKED_BY_CLIENT/i;

/**
 * Wait until the page has stopped changing (no DOM change for 400 ms, no request in flight),
 * at most `max` ms: the old fixed 1.5 s wait, ended early on pages that settle at once.
 */
async function settle(page, inflight, max) {
  const end = Date.now() + max;
  while (Date.now() < end) {
    await page.waitForLoadState('domcontentloaded', { timeout: end - Date.now() }).catch(() => {});
    const left = Math.max(end - Date.now(), 0);
    // A navigation destroys the page context mid-wait: go round again on the new document.
    const done = await page.evaluate((cap) => new Promise((resolve) => {
      let t;
      const stop = (v) => { clearTimeout(t); clearTimeout(cut); mo.disconnect(); resolve(v); };
      const mo = new MutationObserver(() => { clearTimeout(t); t = setTimeout(() => stop(true), 400); });
      mo.observe(document, { subtree: true, childList: true, attributes: true, characterData: true });
      t = setTimeout(() => stop(true), 400);
      const cut = setTimeout(() => stop(false), cap);
    }), left).catch(() => null);
    if (done === null) continue;
    if (done === false || inflight() === 0) return;
    await new Promise((r) => setTimeout(r, 100));
  }
}

const oddValue = (type, name) => ({
  email: 'not-an-email',
  number: '-1e309',
  url: 'htp:/not a url',
  tel: 'abc-???-++',
  date: '9999-12-31',
  'datetime-local': '0001-01-01T00:00',
  time: '99:99',
  month: '0001-01',
  week: '9999-W53',
  color: '#zzzzzz',
  search: LONG,
  text: /mail/i.test(name) ? 'not-an-email' : /(phone|tel|zip|postal|amount|age|qty|quantity)/i.test(name) ? '-1e309' : LONG,
}[type] ?? LONG);

/** Visible forms worth testing: [{ index, desc, sel }]. */
function listForms() {
  const shown = (el) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== 'hidden'; };
  const out = [];
  [...document.forms].forEach((f, index) => {
    if (!shown(f)) return;
    const fields = [...f.querySelectorAll('input,textarea,select')].filter((e) => !['hidden', 'submit', 'button', 'image', 'reset'].includes(e.type) && shown(e));
    if (!fields.length) return;
    const id = f.id ? `#${CSS.escape(f.id)}` : '';
    const label = id || (f.getAttribute('name') ? `form[name="${f.getAttribute('name')}"]` : `form #${index + 1}`);
    const first = fields[0].getAttribute('name') || fields[0].getAttribute('aria-label') || fields[0].type;
    out.push({ index, desc: `${id ? `form${id}` : label} (${fields.length} field${fields.length > 1 ? 's' : ''}, starting with "${first}")`, sel: id ? `form${id}` : null });
  });
  return out;
}

async function fillOdd(form) {
  const fields = await form.locator('input, textarea, select').elementHandles();
  for (const h of fields) {
    const info = await h.evaluate((e) => {
      const r = e.getBoundingClientRect();
      return { tag: e.tagName.toLowerCase(), type: (e.type || '').toLowerCase(), name: e.name || e.id || '', shown: r.width > 0 && r.height > 0 && !e.disabled && !e.readOnly };
    }).catch(() => null);
    if (!info || !info.shown) continue;
    const { tag, type, name } = info;
    try {
      if (['hidden', 'submit', 'button', 'image', 'reset', 'file', 'password', 'range'].includes(type)) continue;
      if (type === 'checkbox' || type === 'radio') await h.check({ timeout: 800 });
      else if (tag === 'select') await h.evaluate((e) => { e.selectedIndex = e.options.length - 1; e.dispatchEvent(new Event('change', { bubbles: true })); });
      else await h.fill(oddValue(tag === 'textarea' ? 'text' : type || 'text', name), { timeout: 800 });
    } catch { /* a field that will not take the value is left as it is */ }
  }
}

async function submit(form) {
  const btn = form.locator('button[type=submit], input[type=submit], input[type=image], button:not([type])').first();
  if (await btn.count()) {
    await btn.click({ timeout: 2000, noWaitAfter: true }).catch(() => form.evaluate((f) => f.requestSubmit()).catch(() => {}));
  } else {
    await form.evaluate((f) => f.requestSubmit()).catch(() => {});
  }
}

const bodyText = (page) => page.evaluate(() => (document.body ? document.body.innerText : '')).catch(() => null);
const matches = (re, text) => new Set((text.match(re) || []).map((m) => m.trim()));
/** The words around the first match of `what` in text, for the bug report. */
const around = (text, what) => {
  const i = text.indexOf(what);
  return text.slice(Math.max(0, i - 30), i + what.length + 30).replace(/\s+/g, ' ').trim();
};

/**
 * Test the page's visible forms. reset() puts the page back as first loaded.
 * Returns { findings, tried } where tried is the number of forms submitted.
 */
async function formChecks(page, finding, { allowSubmit = false, reset, onProgress } = {}) {
  const findings = [];
  const seen = new Set();
  const add = (form, c, severity, title, detail) => {
    const key = `${form.index}|${title}`;
    if (seen.has(key)) return;
    seen.add(key);
    findings.push({ ...finding('forms', severity, title, `${detail} (${c.label})`, form.desc), sel: form.sel, formCase: c.name });
  };

  // Where nothing may be sent to the site, stop every request that could change something.
  // `aborted` tells the checks below that the server's answer was never seen.
  let aborted = false;
  const route = allowSubmit ? null : (r) => {
    if (['GET', 'HEAD', 'OPTIONS'].includes(r.request().method())) return r.continue();
    // A blocked beacon (ping) never carries an answer the page waits for; navigations, fetch and xhr do.
    if (['document', 'fetch', 'xhr'].includes(r.request().resourceType())) aborted = true;
    return r.abort('blockedbyclient');
  };
  if (route) await page.route('**/*', route);

  let errors = [];
  let serverFails = [];
  // "Failed to load resource" repeats a failed request: a 4xx on bad input is right, a 5xx is caught below.
  // Errors raised after the page moved to another site (a search form that goes to a partner) are that site's.
  // Subdomains (www, app, api) belong to the same site: compare the last two host labels.
  const site = (u) => { try { return new URL(u).hostname.split('.').slice(-2).join('.'); } catch { return ''; } };
  let startSite = '';
  const mine = () => site(page.url()) === startSite;
  const onConsole = (m) => { if (m.type() === 'error' && !m.text().startsWith('Failed to load resource') && mine()) errors.push(m.text()); };
  const onPageError = (e) => { if (mine()) errors.push(`Uncaught: ${e.message}`); };
  // A refusal (401/403 from a bot wall, 429) shows a blank or near-empty page: the server's answer, not a page that went blank.
  let refused = false;
  const onResponse = (r) => {
    if (r.request().isNavigationRequest() && r.request().frame() === page.mainFrame() && [401, 403, 429].includes(r.status())) refused = true;
    if (r.status() >= 500 && site(r.url()) === startSite) serverFails.push(`${r.status()} ${r.url().slice(0, 120)}`);
  };
  let inflight = 0;
  const onReq = () => { inflight++; };
  const onDone = () => { inflight = Math.max(0, inflight - 1); };
  page.on('console', onConsole);
  page.on('pageerror', onPageError);
  page.on('response', onResponse);
  page.on('request', onReq);
  page.on('requestfinished', onDone);
  page.on('requestfailed', onDone);

  let tried = 0;
  try {
    await reset();
    const forms = (await page.evaluate(listForms).catch(() => [])).slice(0, MAX_FORMS);
    for (const form of forms) {
      let submitted = false;
      for (const c of [{ name: 'empty', label: 'submitted empty' }, { name: 'odd', label: 'submitted with unusual values' }]) {
        onProgress && onProgress(`submitting form ${tried + 1} (${c.name === 'empty' ? 'empty' : 'unusual values'})`);
        await reset();
        const loc = page.locator('form').nth(form.index);
        if (!(await loc.count().catch(() => 0))) break;
        if (c.name === 'odd') await fillOdd(loc);
        const before = await bodyText(page);
        if (before == null) break;
        errors = [];
        serverFails = [];
        aborted = false;
        refused = false;
        inflight = 0;
        startSite = site(page.url());
        await submit(loc);
        submitted = true;
        await settle(page, () => inflight, WAIT_MS);
        const after = await bodyText(page);

        const realErrors = [...new Set(allowSubmit ? errors : errors.filter((e) => !OUR_ABORT.test(e)))];
        if (realErrors.length) add(form, c, 'high', 'Submitting the form causes a JavaScript error', realErrors[0].slice(0, 200));
        if (serverFails.length && !aborted) add(form, c, 'high', 'Form submit makes the server fail (HTTP 5xx)', serverFails[0]);
        if (after == null || aborted || !mine()) continue;
        const newLeak = [...matches(LEAK, after)].filter((m) => !matches(LEAK, before).has(m));
        if (newLeak.length) add(form, c, 'high', 'Submitting the form shows an error message or stack trace to visitors', `Page now shows: ${around(after, newLeak[0])}`);
        const newJunk = [...matches(PLACEHOLDER, after)].filter((m) => !matches(PLACEHOLDER, before).has(m));
        if (newJunk.length) add(form, c, 'medium', 'Submitting the form shows broken text (undefined, NaN or [object Object])', `Page now shows: ${around(after, newJunk[0])}`);
        if (!refused && before.trim().length >= 100 && after.trim().length < Math.min(20, before.trim().length * 0.1)) add(form, c, 'high', 'The page goes blank after submitting the form', `${before.trim().length} characters of text before, ${after.trim().length} after`);
      }
      if (submitted) tried += 1;
    }
    if (tried) await reset();
  } finally {
    page.off('console', onConsole);
    page.off('pageerror', onPageError);
    page.off('response', onResponse);
    page.off('request', onReq);
    page.off('requestfinished', onDone);
    page.off('requestfailed', onDone);
    if (route) await page.unroute('**/*', route).catch(() => {});
  }
  return { findings, tried };
}

module.exports = { formChecks };
