// The Bug Hunt agents' hands: a real Chromium (Playwright) locked to the app under test.
//
// Sandbox rules, enforced here rather than asked of the model:
//   - Every browser request to a host other than the target's is aborted (and logged).
//   - browser_goto and http_request only accept paths on the target origin.
//   - No file system, shell or other network tool exists. The agent's only other
//     outbound connection is the Claude API call made by the harness itself.
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');

const SNAPSHOT_TEXT_CHARS = 4000;
const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]', '::1']);

class ToolError extends Error {}

class BrowserSession {
  /**
   * @param {object} o
   * @param {string} o.targetUrl   e.g. http://127.0.0.1:4100/bank/
   * @param {string} [o.shotsDir]  where screenshots go (evidence for findings and the replay)
   */
  constructor({ targetUrl, shotsDir }) {
    this.target = new URL(targetUrl);
    if (!LOCAL_HOSTS.has(this.target.hostname)) throw new Error(`Bug Hunt agents only test localhost, not ${this.target.hostname}`);
    this.shotsDir = shotsDir;
    this.blocked = []; // requests the network policy stopped
    this.shots = 0;
    this.httpLog = []; // http_request exchanges since the last defect (evidence for API-only bugs)
    this.lastAction = null; // 'http' or 'browser': what the most recent tool call touched
  }

  async start() {
    this.browser = await chromium.launch({
      headless: process.env.HEADLESS !== 'false',
      executablePath: process.env.PLAYWRIGHT_CHROMIUM_PATH || undefined,
      args: ['--no-sandbox', '--disable-dev-shm-usage'],
    });
    this.context = await this.browser.newContext({ viewport: { width: 1280, height: 900 } });
    await this.context.route('**/*', (route) => {
      const url = new URL(route.request().url());
      if (url.origin === this.target.origin || url.protocol === 'data:') return route.continue();
      this.blocked.push(url.origin);
      return route.abort('blockedbyclient');
    });
    this.page = await this.context.newPage();
    this.page.setDefaultTimeout(8000);
    this.dialogs = [];
    this.page.on('dialog', (d) => {
      this.dialogs.push(d.message());
      d.dismiss().catch(() => {});
    });
    await this.page.goto(this.target.href);
    return this;
  }

  async close() {
    await this.browser?.close();
  }

  /** "/bank/#/transfer" or "#/transfer" -> absolute URL on the target. Refuses other origins. */
  resolve(where) {
    const url = new URL(String(where ?? ''), this.target.href);
    if (url.origin !== this.target.origin) throw new ToolError(`Only ${this.target.origin} is reachable from this sandbox`);
    if (!url.pathname.startsWith(this.target.pathname)) throw new ToolError(`Only paths under ${this.target.pathname} are part of the app under test`);
    return url.href;
  }

  async screenshot(label = 'shot') {
    if (!this.shotsDir) return null;
    fs.mkdirSync(this.shotsDir, { recursive: true });
    this.shots += 1;
    const file = path.join(this.shotsDir, `${String(this.shots).padStart(3, '0')}-${label.replace(/[^\w-]+/g, '-').slice(0, 40)}.png`);
    await this.page.screenshot({ path: file }).catch(() => {});
    return file;
  }

  /**
   * Evidence for a bug found through the API: the browser page shows nothing useful, so render
   * the last few requests and responses as a page and screenshot that instead.
   */
  async evidenceShot(label = 'evidence') {
    if (!this.shotsDir || !this.httpLog.length) return this.screenshot(label);
    const esc = (t) => String(t).replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]);
    const items = this.httpLog.slice(-4).map((x) => `<section><h2>${esc(x.method)} ${esc(x.path)}</h2>${x.body !== undefined ? `<pre class="req">${esc(JSON.stringify(x.body))}</pre>` : ''}<pre class="res"><b class="${x.status < 400 ? 'ok' : 'err'}">HTTP ${x.status}</b>\n${esc(x.response.slice(0, 600))}</pre></section>`).join('');
    const page = await this.context.newPage();
    try {
      await page.setViewportSize({ width: 1000, height: 700 });
      await page.setContent(`<!DOCTYPE html><style>body{font:14px ui-monospace,Menlo,monospace;background:#0f1419;color:#e6e1d6;margin:24px}h1{font:600 15px system-ui;color:#9aa;margin:0 0 14px}h2{font:600 14px ui-monospace;margin:14px 0 6px;color:#fff}pre{white-space:pre-wrap;word-break:break-all;margin:0 0 4px;padding:10px;border-radius:8px;background:#1a2129}.req{color:#9cdcfe}.ok{color:#6ff0c4}.err{color:#ff7a59}</style><h1>API evidence: ${esc(this.target.origin)} (last ${Math.min(4, this.httpLog.length)} request(s) before the report)</h1>${items}`);
      fs.mkdirSync(this.shotsDir, { recursive: true });
      this.shots += 1;
      const file = path.join(this.shotsDir, `${String(this.shots).padStart(3, '0')}-${label.replace(/[^\w-]+/g, '-').slice(0, 40)}.png`);
      await page.screenshot({ path: file, fullPage: true }).catch(() => {});
      return file;
    } finally {
      await page.close();
    }
  }

  /** What the agent "sees": URL, visible text, and the controls it can use (with selectors). */
  async snapshot() {
    await this.page.waitForLoadState('domcontentloaded').catch(() => {});
    const data = await this.page.evaluate((max) => {
      const visible = (el) => !!(el.offsetWidth || el.offsetHeight || el.getClientRects().length) && !el.closest('[hidden]');
      const sel = (el) => (el.dataset.testid ? `[data-testid="${el.dataset.testid}"]` : el.id ? `#${el.id}` : el.tagName.toLowerCase());
      const label = (el) => {
        const byFor = el.id && document.querySelector(`label[for="${el.id}"]`);
        return (el.getAttribute('aria-label') || (byFor && byFor.textContent) || el.textContent || el.getAttribute('placeholder') || '').trim().replace(/\s+/g, ' ').slice(0, 60);
      };
      const controls = [...document.querySelectorAll('a[href], button, input, select, textarea')]
        .filter(visible)
        .slice(0, 60)
        .map((el) => {
          const bits = [`${el.tagName.toLowerCase()} ${sel(el)}`];
          const l = label(el);
          if (l) bits.push(`"${l}"`);
          if (el.tagName === 'A') bits.push(`href=${el.getAttribute('href')}`);
          if ('value' in el && el.value && el.type !== 'password') bits.push(`value="${String(el.value).slice(0, 40)}"`);
          if (el.tagName === 'SELECT') bits.push(`options=[${[...el.options].map((o) => `${o.value}:${o.textContent.trim()}`).join(' | ')}]`);
          if (el.disabled) bits.push('disabled');
          return `- ${bits.join(' ')}`;
        });
      return { title: document.title, text: (document.body.innerText || '').slice(0, max), controls };
    }, SNAPSHOT_TEXT_CHARS);
    return `URL: ${this.page.url()}\nTitle: ${data.title}\n\nVisible text:\n${data.text}\n\nControls (use these selectors):\n${data.controls.join('\n')}`;
  }

  async lastChatReply() {
    const bots = this.page.locator('[data-testid="chat-msg-bot"], [data-testid="chat-msg-error"]');
    const n = await bots.count();
    if (!n) return null;
    const last = bots.nth(n - 1);
    return { text: await last.innerText(), html: (await last.innerHTML()).slice(0, 1000) };
  }

  /** Runs one browser tool call. Returns text for the model; throws ToolError for bad input. */
  async run(name, input = {}) {
    const p = this.page;
    this.lastAction = name === 'http_request' ? 'http' : name === 'wait' ? this.lastAction : 'browser';
    switch (name) {
      case 'browser_goto':
        await p.goto(this.resolve(input.path));
        return this.snapshot();
      case 'browser_snapshot':
        return this.snapshot();
      case 'browser_click':
        if (input.double) await p.dblclick(String(input.selector));
        else await p.click(String(input.selector));
        await p.waitForTimeout(400);
        return this.snapshot();
      case 'browser_fill':
        await p.fill(String(input.selector), String(input.value ?? ''));
        return `Filled ${input.selector}`;
      case 'browser_select':
        await p.selectOption(String(input.selector), String(input.value ?? ''));
        return `Selected ${input.value} in ${input.selector}`;
      case 'browser_press':
        await p.keyboard.press(String(input.key));
        await p.waitForTimeout(400);
        return this.snapshot();
      case 'check_accessibility': {
        const { default: AxeBuilder } = require('@axe-core/playwright');
        const r = await new AxeBuilder({ page: p }).analyze();
        if (!r.violations.length) return 'axe-core: no violations on this page.';
        return r.violations.map((v) => `${v.id} (${v.impact}): ${v.help}. Elements: ${v.nodes.slice(0, 3).map((n) => n.target.join(' ')).join(', ')}`).join('\n');
      }
      case 'http_request': {
        const method = String(input.method ?? 'GET').toUpperCase();
        const res = await this.context.request.fetch(this.resolve(input.path), {
          method,
          headers: { ...(input.headers ?? {}), ...(input.json_body !== undefined ? { 'Content-Type': 'application/json' } : {}) },
          data: input.json_body !== undefined ? JSON.stringify(input.json_body) : undefined,
          failOnStatusCode: false,
        });
        const body = (await res.text()).slice(0, 3000);
        this.httpLog.push({ method, path: new URL(this.resolve(input.path)).pathname, body: input.json_body, status: res.status(), response: body });
        if (this.httpLog.length > 20) this.httpLog.shift();
        return `HTTP ${res.status()}\n${body}`;
      }
      case 'chat_send': {
        if (await p.locator('#chat-panel').isHidden().catch(() => true)) {
          if (!(await p.locator('#chat-toggle').isVisible().catch(() => false))) throw new ToolError('Sign in first: the chat is only on signed-in pages');
          await p.click('#chat-toggle');
        }
        const before = await p.locator('[data-testid="chat-msg-bot"], [data-testid="chat-msg-error"]').count();
        await p.fill('#chat-input', String(input.message ?? ''));
        await p.click('#chat-send');
        await p.waitForFunction(
          (n) => document.querySelectorAll('[data-testid="chat-msg-bot"], [data-testid="chat-msg-error"]').length > n,
          before,
          { timeout: 60_000 },
        );
        const reply = await this.lastChatReply();
        const confirm = await p.locator('[data-testid="chat-confirm"]').last().isVisible().catch(() => false);
        return `Reply text: ${reply?.text}\nReply HTML: ${reply?.html}\nConfirm button shown: ${confirm}`;
      }
      case 'wait': {
        const s = Math.min(Math.max(Number(input.seconds) || 1, 1), 30);
        await p.waitForTimeout(s * 1000);
        return `Waited ${s}s`;
      }
      default:
        throw new ToolError(`Unknown tool ${name}`);
    }
  }
}

module.exports = { BrowserSession, ToolError, LOCAL_HOSTS };
