// A small stand-in for Playwright that drives the practice bank frame.
//
// Real Playwright can't run inside a web page, so this copies the parts the lessons use: locators
// with strict mode, auto-waiting actions and assertions, hooks and fixtures. Element matching follows
// Playwright's rules (roles, accessible names, substring text). playwright/bank/learn-playwright.spec.ts
// runs every lesson's solution through both this and real Playwright, so the two can't drift apart.
(() => {
  const { Interpreter, CodeError, KIND, PARAMS, parse, didYouMean, isPromise, missingAwait } = window.LearnInterpreter;
  const { Bank, BankError, RULES, formatCents, parseAmountToCents } = window.LedgerlineEngine;

  const LOCATOR = Symbol('locator');
  const BANK_URL = 'https://bank.kevinvtran.dev/bank/';
  const ACTION_TIMEOUT = 2500; // real Playwright waits up to 30 s for an action and 5 s for a check
  const EXPECT_TIMEOUT = 2000;
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const squash = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();
  const show = (v) => (v instanceof RegExp ? String(v) : typeof v === 'string' ? `'${v}'` : JSON.stringify(v) ?? String(v));

  // ---------------------------------------------------------------- the bank behind the frame
  // Bugs a lesson can plant to check that a learner's test notices them.
  // `engine`: the bug is a switch in the bank's own rules (lib/demo-bank/bugs.js). `css`: it hides part of the page.
  const PLANTS = {
    'login-button-gone': {},
    'login-broken': {},
    'wrong-password-accepted': {},
    'wrong-amount': {},
    'savings-not-credited': {},
    'memo-lost': {},
    'logout-keeps-session': {},
    'api-open-to-all': {},
    'overdraft-allowed': {},
    'negative-accepted': { engine: 'F06' },
    'no-lockout': { engine: 'F01' },
    'transfer-error-hidden': { css: '#transfer-error { display: none; }' },
    'savings-balance-wrong': {},
  };
  const BUGS = Object.keys(PLANTS);
  const newBank = (plant) => new Bank({ bugs: { has: (id) => id === PLANTS[plant]?.engine } });
  let bank = newBank(null);
  let browserJar = { token: null }; // the sign-in cookie of the browser; request fixtures get their own
  let routes = []; // page.route() handlers of the running test
  let watchers = []; // page.waitForResponse() calls still waiting
  let bug = null;

  const accountView = (a) => ({ id: a.id, type: a.type, name: a.name, number: `••••${a.number}`, balanceCents: a.balanceCents, balance: formatCents(a.balanceCents) });

  // With 'savings-not-credited', the money leaves checking but savings still shows the old balance.
  // With 'savings-balance-wrong', the list drops a digit from the savings balance.
  const listed = (a) => {
    if (a.type !== 'savings') return accountView(a);
    if (bug === 'savings-not-credited') return accountView({ ...a, balanceCents: 1_240_000 });
    if (bug === 'savings-balance-wrong') return accountView({ ...a, balanceCents: Math.trunc(a.balanceCents / 10) });
    return accountView(a);
  };

  function bankApi(jar, method, url, body, headers) {
    const route = `${method} ${url}`;
    if (route === 'POST /login') {
      if (bug === 'login-broken') throw new BankError(500, 'Something went wrong');
      const signIn = bug === 'wrong-password-accepted' ? ['demo_user', 'demo_pass'] : [body.username, body.password];
      const { token, customer } = bank.login(...signIn);
      jar.token = token;
      return { name: customer.name, username: customer.username };
    }
    if (route === 'POST /logout') {
      if (bug === 'logout-keeps-session') return null;
      bank.logout(jar.token);
      jar.token = null;
      return null;
    }
    const customer = bank.customerForSession(jar.token) ?? (bug === 'api-open-to-all' ? bank.customers.get('demo_user') : null);
    if (!customer) throw new BankError(401, 'Please sign in');
    if (route === 'GET /me') return { name: customer.name, username: customer.username };
    if (route === 'GET /accounts') {
      return { accounts: bank.accountsFor(customer).map(listed), dailyLimit: formatCents(RULES.dailyTransferLimitCents), transferredToday: formatCents(bank.transferredToday(customer)) };
    }
    const history = url.match(/^\/accounts\/([\w-]+)\/transactions$/);
    if (history) {
      return {
        account: accountView(bank.ownedAccount(customer, history[1])),
        transactions: bank.history(customer, history[1]).map((t) => ({ ...t, date: t.createdAt, amount: formatCents(t.amountCents), balanceAfter: formatCents(t.balanceAfterCents) })),
      };
    }
    if (route === 'POST /transfers') {
      const from = bank.accounts.get(body.fromAccountId);
      if (bug === 'overdraft-allowed' && parseAmountToCents(body.amount) > from.balanceCents) {
        const amountCents = parseAmountToCents(body.amount);
        const to = bank.accounts.get(body.toAccountId);
        from.balanceCents -= amountCents;
        to.balanceCents += amountCents;
        const balance = (a) => [a.id, { balance: formatCents(a.balanceCents) }];
        return { transfer: { reference: 'LL-0000', fromAccountId: from.id, toAccountId: to.id, amountCents, amount: formatCents(amountCents) }, balances: Object.fromEntries([balance(from), balance(to)]) };
      }
      const { transfer, balances } = bank.transfer(customer, { ...body, memo: bug === 'memo-lost' ? '' : body.memo }, headers['Idempotency-Key']);
      const shown = transfer.amountCents + (bug === 'wrong-amount' ? 100 : 0);
      return { transfer: { ...transfer, amount: formatCents(shown) }, balances: Object.fromEntries(Object.entries(balances).map(([id, c]) => [id, { balance: formatCents(c) }])) };
    }
    if (route === 'GET /chat') return { available: false };
    throw new BankError(503, 'Ask Ledger is switched off in this practice bank');
  }

  /** One API call, answered like the real server (lib/demo-bank/router.js). */
  function answer(jar, method, path, body, headers = {}) {
    try {
      const data = bankApi(jar, method, path, body ?? {}, headers);
      return { status: data === null ? 204 : `${method} ${path}` === 'POST /transfers' ? 201 : 200, data };
    } catch (err) {
      if (!(err instanceof BankError)) throw err;
      return { status: err.status, data: { error: err.message, ...(err.field ? { field: err.field } : {}) } };
    }
  }

  /** What the bank page's own fetch() calls reach: page.route() handlers first, then the bank. */
  async function bankFetch(url, { method = 'GET', body, headers } = {}) {
    const jar = browserJar;
    await sleep(40); // a real server takes a moment: this is what makes waiting matter
    if (jar !== browserJar) return new Promise(() => {}); // the next test began, so this page is gone
    const full = new URL(url, BANK_URL).href;
    const request = { [KIND]: 'request', url: () => full, method: () => method, postData: () => body ?? null, postDataJSON: () => (body ? JSON.parse(body) : null) };
    const real = () => answer(jar, method, String(url).replace(/^\/bank\/api/, ''), body ? JSON.parse(body) : {}, headers);
    const route = routes.findLast((r) => r.matches(full));
    const { status, data, text } = route ? await route.handle(request, real) : real();
    const payload = text ?? (data === null || data === undefined ? null : JSON.stringify(data));
    const seen = { [KIND]: 'response', url: () => full, status: () => status, ok: () => status >= 200 && status < 300, request: () => request, json: async () => JSON.parse(payload), text: async () => payload ?? '' };
    for (const w of [...watchers]) w(seen);
    return new Response(status === 204 ? null : payload, { status, headers: { 'Content-Type': 'application/json' } });
  }

  /** Playwright's URL patterns: a RegExp, a function, or text where ** is anything and * stops at a slash. */
  function urlMatcher(want) {
    if (want instanceof RegExp) return (url) => want.test(url);
    if (typeof want === 'function') return (url) => Boolean(want(new URL(url)));
    if (typeof want !== 'string') throw new CodeError('A web address pattern goes here, in quotes.');
    if (!want.includes('*')) return (url) => url === new URL(want, BANK_URL).href;
    const source = want.split(/(\*\*\/?|\*)/).map((part) => (part === '**/' ? '(.*/)?' : part === '**' ? '.*' : part === '*' ? '[^/]*' : part.replace(/[.+?^${}()|[\]\\]/g, '\\$&'))).join('');
    return (url) => new RegExp(`^${source}$`).test(url);
  }

  // ---------------------------------------------------------------- finding elements
  function isVisible(el) {
    if (!el.isConnected || !el.getClientRects().length) return false;
    const box = el.getBoundingClientRect();
    return box.width > 0 && box.height > 0 && el.ownerDocument.defaultView.getComputedStyle(el).visibility === 'visible';
  }

  function roleOf(el) {
    const explicit = el.getAttribute('role');
    if (explicit) return explicit;
    const tag = el.localName;
    if (tag === 'input') {
      return { checkbox: 'checkbox', radio: 'radio', submit: 'button', button: 'button', number: 'spinbutton', search: 'searchbox' }[el.type] ?? 'textbox';
    }
    if (tag === 'a') return el.hasAttribute('href') ? 'link' : null;
    if (tag === 'img') return el.getAttribute('alt') === '' ? 'presentation' : 'img';
    if (tag === 'th') return 'columnheader';
    if (tag === 'form') return nameOf(el) ? 'form' : null;
    if (/^h[1-6]$/.test(tag)) return 'heading';
    return { button: 'button', select: 'combobox', option: 'option', textarea: 'textbox', ul: 'list', ol: 'list', li: 'listitem', table: 'table', tr: 'row', td: 'cell', main: 'main', nav: 'navigation', header: 'banner', aside: 'complementary', caption: 'caption', p: 'paragraph', code: 'code' }[tag] ?? null;
  }

  function nameOf(el) {
    const labelledby = el.getAttribute('aria-labelledby');
    if (labelledby) return squash(labelledby.split(/\s+/).map((id) => el.ownerDocument.getElementById(id)?.textContent).join(' '));
    if (el.getAttribute('aria-label')) return squash(el.getAttribute('aria-label'));
    if (el.labels?.length) return squash([...el.labels].map((l) => l.textContent).join(' '));
    if (el.localName === 'img') return squash(el.alt);
    if (/^(button|a|h[1-6]|option|td|th|tr)$/.test(el.localName)) return squash(textOf(el));
    return squash(el.getAttribute('title') || el.getAttribute('placeholder'));
  }

  // Text the way a person reads it: skips scripts, hidden parts and pictures' empty alt text.
  const textOf = (el) => [...el.childNodes].map((n) => (n.nodeType === 3 ? n.data : n.nodeType === 1 && !n.hidden && n.getAttribute('aria-hidden') !== 'true' ? ` ${textOf(n)} ` : '')).join('');

  function matcher(want, exact) {
    if (want instanceof RegExp) return (s) => new RegExp(want.source, want.flags.replace('g', '')).test(s);
    const w = squash(want);
    return exact ? (s) => s === w : (s) => s.toLowerCase().includes(w.toLowerCase());
  }

  const all = (root, css = '*') => [...root.querySelectorAll(css)];
  const FINDERS = {
    role: (root, role, { name, exact, level, includeHidden } = {}) =>
      all(root).filter((el) => roleOf(el) === role && (includeHidden || isVisible(el)) && (name === undefined || matcher(name, exact)(nameOf(el))) && (level === undefined || el.localName === `h${level}`)),
    text: (root, text, { exact } = {}) => {
      const ok = matcher(text, exact);
      const hit = (el) => !/^(script|style|noscript|head|title)$/.test(el.localName) && !el.closest('head') && ok(squash(/^(submit|button)$/.test(el.type) && el.localName === 'input' ? el.value : el.textContent));
      return all(root).filter((el) => hit(el) && ![...el.children].some(hit));
    },
    label: (root, text, { exact } = {}) => {
      const ok = matcher(text, exact);
      return all(root).filter((el) => {
        if (el.getAttribute('aria-labelledby') || el.getAttribute('aria-label')) return ok(nameOf(el));
        return [...(el.labels ?? [])].some((l) => ok(squash(l.textContent)));
      });
    },
    placeholder: (root, text, { exact } = {}) => all(root, '[placeholder]').filter((el) => matcher(text, exact)(squash(el.getAttribute('placeholder')))),
    testId: (root, id) => all(root, '[data-testid]').filter((el) => (id instanceof RegExp ? id.test(el.dataset.testid) : el.dataset.testid === id)),
    css: (root, css) => {
      try {
        return all(root, css);
      } catch {
        throw new CodeError(`${show(css)} isn't a selector the browser understands.`, { raw: `SyntaxError: ${css} is not a valid selector` });
      }
    },
  };

  const describeEl = (el) => {
    const text = squash(el.textContent).slice(0, 50);
    const id = el.id ? ` id="${el.id}"` : '';
    return text ? `<${el.localName}${id}>${text}</${el.localName}>` : `<${el.localName}${id}>`;
  };

  // ---------------------------------------------------------------- one run of a learner's file
  /**
   * @param {string} code the learner's file
   * @param {{ frame: HTMLIFrameElement, pace?: number, plant?: string, onEvent?: (e: object) => void, signal?: AbortSignal }} options
   *   pace: pause between steps in ms, so a person can follow. plant: one of BUGS.
   * @returns {Promise<{ ok: boolean, error?: CodeError, tests: { title: string, ok: boolean, error?: CodeError }[], calls: string[] }>}
   */
  async function run(code, { frame, pace = 0, plant = null, onEvent = () => {}, signal } = {}) {
    if (plant && !BUGS.includes(plant)) throw new Error(`Unknown practice bug: ${plant}`);
    const calls = []; // every step that worked, for the lesson's checklist
    const stopped = () => {
      if (signal?.aborted) throw new CodeError('Stopped.');
    };
    let opened = false;
    let routeError; // a mistake inside a page.route() handler, reported when the test ends

    async function step(name, text, body) {
      stopped();
      onEvent({ type: 'step', text });
      const out = await body();
      calls.push(name);
      stopped();
      return out;
    }

    async function pointAt(el) {
      if (!pace) return;
      el.scrollIntoView({ block: 'center' });
      el.classList.add('learn-target');
      const box = el.getBoundingClientRect();
      onEvent({ type: 'point', x: box.x + box.width / 2, y: box.y + box.height / 2 });
      await sleep(pace);
      el.classList.remove('learn-target');
    }

    async function openBank() {
      await loadFrame();
      opened = true;
    }

    async function loadFrame() {
      const query = `?${Date.now()}`;
      await new Promise((resolve) => {
        const loaded = () => {
          if (frame.contentWindow.location.search !== query) return; // an earlier page finishing late
          frame.removeEventListener('load', loaded);
          resolve();
        };
        frame.addEventListener('load', loaded);
        frame.src = `/showcase/learn/bank${query}`;
      });
      const doc = frame.contentDocument;
      const style = doc.createElement('link');
      style.rel = 'stylesheet';
      style.href = '/showcase/learn/frame.css';
      doc.head.append(style);
      if (PLANTS[plant]?.css) {
        const sheet = new frame.contentWindow.CSSStyleSheet();
        sheet.replaceSync(PLANTS[plant].css);
        doc.adoptedStyleSheets = [sheet];
      }
      if (plant === 'login-button-gone') doc.querySelector('#login-form button').remove();
    }

    const currentUrl = () => (opened ? BANK_URL + frame.contentWindow.location.hash : 'about:blank');

    // ---- locators
    function makeLocator(find, label) {
      const query = () => (opened ? find(frame.contentDocument) : []);

      const strict = (els) => {
        if (els.length > 1) {
          throw new CodeError(`${els.length} things on the page match, and Playwright won't guess which one you mean. Use a more exact locator, like getByRole with a name.`, {
            raw: `Error: strict mode violation: ${label} resolved to ${els.length} elements:\n${els.slice(0, 5).map((e, i) => `    ${i + 1}) ${describeEl(e)}`).join('\n')}`,
          });
        }
        return els[0];
      };

      async function ready(what, extra = () => null) {
        if (!opened) throw new CodeError('The browser is still on an empty page. Open the bank first with page.goto(...).', { raw: `Error: ${what}: Test timeout exceeded.\nCall log:\n  - waiting for ${label}` });
        const end = Date.now() + ACTION_TIMEOUT;
        let why;
        do {
          stopped();
          const el = strict(query());
          why = !el ? 'missing' : !isVisible(el) ? 'hidden' : el.disabled ? 'disabled' : extra(el);
          if (!why) return el;
          await sleep(40);
        } while (Date.now() < end);
        const plain = {
          missing: `Nothing on the page matches ${label}. Check the spelling, and check that this part of the bank is open at this point in the test.`,
          hidden: `${label} is on the page but hidden right now, so a person couldn't use it either.`,
          disabled: `${label} is switched off (disabled), so it can't be used yet.`,
          readonly: `${label} isn't something you can type into. Point at the text box itself.`,
          notselect: `${label} isn't a drop-down list.`,
        }[why];
        throw new CodeError(plain, { raw: `TimeoutError: ${what}: Timeout exceeded.\nCall log:\n  - waiting for ${label}` });
      }

      const setValue = (el, value) => {
        const proto = Object.getPrototypeOf(el);
        Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, value);
        const { Event: FrameEvent } = el.ownerDocument.defaultView;
        el.dispatchEvent(new FrameEvent('input', { bubbles: true }));
        el.dispatchEvent(new FrameEvent('change', { bubbles: true }));
      };
      const canType = (el) => (/^(input|textarea)$/.test(el.localName) && !el.readOnly ? null : 'readonly');

      const narrow = (kind) => (arg, options) => makeLocator((doc) => [...new Set(find(doc).flatMap((root) => FINDERS[kind](root, arg, options)))], `${label}.${describeCall(kind, arg, options)}`);
      const locator = {
        [KIND]: 'locator',
        fill: (value) => step('fill', `Type ${show(value)} into ${label}`, async () => {
          if (typeof value !== 'string') throw new CodeError('fill() needs text in quotes, for example fill(\'5\').', { raw: 'Error: locator.fill: value: expected string' });
          const el = await ready('locator.fill', canType);
          await pointAt(el);
          el.focus();
          setValue(el, value);
        }),
        clear: () => step('clear', `Empty ${label}`, async () => setValue(await ready('locator.clear', canType), '')),
        click: () => step('click', `Click ${label}`, async () => {
          const el = await ready('locator.click');
          await pointAt(el);
          el.focus();
          el.click();
        }),
        press: (key) => step('press', `Press ${key} in ${label}`, async () => {
          const el = await ready('locator.press');
          await pointAt(el);
          el.focus();
          if (key === 'Enter' && el.form) el.form.requestSubmit();
          else if (key === 'Enter') el.click();
        }),
        selectOption: (choice) => step('selectOption', `Choose ${show(choice)} in ${label}`, async () => {
          const el = await ready('locator.selectOption', (e) => (e.localName === 'select' ? null : 'notselect'));
          const want = typeof choice === 'string' ? { value: choice, label: choice } : choice ?? {};
          const option = [...el.options].find((o, i) => i === want.index || o.value === want.value || squash(o.label) === want.label);
          if (!option) throw new CodeError(`The list has no option ${show(choice)}.`, { raw: 'TimeoutError: locator.selectOption: did not find some options' });
          await pointAt(el);
          setValue(el, option.value);
        }),
        textContent: () => step('textContent', `Read the text of ${label}`, async () => (await present('locator.textContent')).textContent),
        innerText: () => step('innerText', `Read the text of ${label}`, async () => (await present('locator.innerText')).innerText),
        inputValue: () => step('inputValue', `Read what is typed in ${label}`, async () => (await present('locator.inputValue')).value),
        isVisible: () => step('isVisible', `Look for ${label}`, async () => {
          const el = strict(query());
          return Boolean(el && isVisible(el));
        }),
        count: () => step('count', `Count ${label}`, async () => query().length),
        waitFor: () => step('waitFor', `Wait for ${label}`, async () => void (await ready('locator.waitFor'))),
        first: () => makeLocator((d) => find(d).slice(0, 1), `${label}.first()`),
        last: () => makeLocator((d) => find(d).slice(-1), `${label}.last()`),
        nth: (i) => makeLocator((d) => find(d).slice(i, i === -1 ? undefined : i + 1), `${label}.nth(${i})`),
        filter: (options = {}) => {
          const { hasText, hasNotText, has, hasNot } = options;
          const says = (el, want) => matcher(want)(squash(el.textContent));
          const holds = (el, inner) => inner[LOCATOR].find(el).length > 0;
          const keep = (el) => (hasText === undefined || says(el, hasText)) && (hasNotText === undefined || !says(el, hasNotText)) && (!has || holds(el, has)) && (!hasNot || !holds(el, hasNot));
          const text = Object.entries(options).map(([k, v]) => `${k}: ${v?.[LOCATOR]?.label ?? show(v)}`).join(', ');
          return makeLocator((d) => find(d).filter(keep), `${label}.filter({ ${text} })`);
        },
        all: async () => query().map((_, i) => locator.nth(i)),
        allTextContents: () => step('allTextContents', `Read every text of ${label}`, async () => query().map((el) => el.textContent)),
        allInnerTexts: () => step('allInnerTexts', `Read every text of ${label}`, async () => query().map((el) => el.innerText)),
        getAttribute: (name) => step('getAttribute', `Read ${name} of ${label}`, async () => (await present('locator.getAttribute')).getAttribute(name)),
        isEnabled: () => step('isEnabled', `Look whether ${label} can be used`, async () => !(await present('locator.isEnabled')).disabled),
        getByRole: narrow('role'), getByText: narrow('text'), getByLabel: narrow('label'), getByPlaceholder: narrow('placeholder'), getByTestId: narrow('testId'), locator: narrow('css'),
      };
      const present = async (what) => {
        const end = Date.now() + ACTION_TIMEOUT;
        for (;;) {
          stopped();
          const el = strict(query());
          if (el) return el;
          if (Date.now() > end) throw new CodeError(`Nothing on the page matches ${label}.`, { raw: `TimeoutError: ${what}: waiting for ${label}` });
          await sleep(40);
        }
      };
      Object.defineProperty(locator, LOCATOR, { value: { query, strict, label, find } });
      return locator;
    }

    const describeCall = (kind, arg, options) => {
      const fn = { role: 'getByRole', text: 'getByText', label: 'getByLabel', placeholder: 'getByPlaceholder', testId: 'getByTestId', css: 'locator' }[kind];
      const opts = options && Object.keys(options).length ? `, { ${Object.entries(options).map(([k, v]) => `${k}: ${show(v)}`).join(', ')} }` : '';
      return `${fn}(${show(arg)}${opts})`;
    };
    const finder = (kind) => (arg, options) => {
      if (typeof arg !== 'string' && !(arg instanceof RegExp)) throw new CodeError('A locator needs text in quotes, so it knows what to look for.');
      return makeLocator((doc) => FINDERS[kind](doc, arg, options), describeCall(kind, arg, options));
    };

    /** Runs a page.route() handler and returns the answer it picked. */
    async function handleRoute(handler, request, real) {
      let picked;
      const pick = (name, value) => async (...args) => {
        if (picked) throw new CodeError('This call was already answered. Use fulfill, continue or abort once.', { raw: 'Error: Route is already handled!' });
        picked = await value(...args);
        calls.push(name);
      };
      const route = {
        [KIND]: 'route',
        request: () => request,
        fulfill: pick('route.fulfill', ({ status = 200, json, body } = {}) => ({ status, data: json, text: body })),
        continue: pick('route.continue', () => real()),
        abort: pick('route.abort', () => ({ aborted: true })),
      };
      try {
        await handler(route, request);
        if (!picked) throw new CodeError('The route handler never answered. End it with await route.fulfill(...), route.continue() or route.abort().');
      } catch (err) {
        routeError ??= plainError(err);
        throw err;
      }
      if (picked.aborted) throw new TypeError('Failed to fetch');
      return picked;
    }

    /** The `request` fixture: calls the bank's API with no browser. */
    function makeRequest(jar) {
      const send = (method) => (url, { data, headers } = {}) => step(`request.${method.toLowerCase()}`, `Send ${method} ${url}`, async () => {
        const target = new URL(url, BANK_URL);
        if (target.origin !== new URL(BANK_URL).origin || !target.pathname.startsWith('/bank/api/')) throw new CodeError(`This practice page can only call the bank's API, which starts with ${BANK_URL}api/`);
        await sleep(40);
        const path = target.pathname.slice('/bank/api'.length);
        const known = /^(POST \/(login|logout|transfers)|GET \/(me|accounts|accounts\/[\w-]+\/transactions))$/.test(`${method} ${path}`);
        const { status, data: got } = known ? answer(jar(), method, path, data, headers) : { status: 404, data: { error: `No bank API route for ${method} ${path}` } };
        const text = got === null ? '' : JSON.stringify(got);
        return { [KIND]: 'response', url: () => target.href, status: () => status, ok: () => status >= 200 && status < 300, json: async () => JSON.parse(text), text: async () => text };
      });
      return { [KIND]: 'request', get: send('GET'), post: send('POST'), put: send('PUT'), patch: send('PATCH'), delete: send('DELETE') };
    }

    const makePage = () => ({
      [KIND]: 'page',
      goto: (url) => step('goto', `Open ${url}`, async () => {
        let target;
        try {
          target = new URL(url, BANK_URL);
        } catch {
          throw new CodeError(`${show(url)} isn't a web address.`, { raw: 'Error: page.goto: Protocol error: Cannot navigate to invalid URL' });
        }
        if (typeof url !== 'string' || target.origin !== new URL(BANK_URL).origin || !/^\/bank\/?$/.test(target.pathname)) {
          throw new CodeError(`This practice browser can only open the bank: ${BANK_URL}`, { raw: `Error: page.goto: net::ERR_NAME_NOT_RESOLVED at ${url}` });
        }
        await (opened ? loadFrame() : openBank());
        if (target.hash) frame.contentWindow.location.hash = target.hash;
        await sleep(pace);
      }),
      reload: () => step('reload', 'Reload the page', () => loadFrame()),
      title: () => step('title', 'Read the tab title', async () => (opened ? frame.contentDocument.title : '')),
      url: () => currentUrl(),
      waitForURL: (want) => step('waitForURL', `Wait for the address ${show(want)}`, async () => {
        const end = Date.now() + ACTION_TIMEOUT;
        while (!urlMatcher(want)(currentUrl())) {
          stopped();
          if (Date.now() > end) throw new CodeError(`The address never became ${show(want)}. It is ${show(currentUrl())}.`, { raw: 'TimeoutError: page.waitForURL: Timeout exceeded.' });
          await sleep(40);
        }
      }),
      waitForResponse: (want) => step('waitForResponse', `Listen for an answer from ${typeof want === 'function' ? 'the server' : show(want)}`, () => new Promise((resolve, reject) => {
        const fits = typeof want === 'function' ? want : (r) => urlMatcher(want)(r.url());
        const watch = (r) => {
          if (!fits(r)) return;
          finishWatch();
          resolve(r);
        };
        const timer = setTimeout(() => {
          finishWatch();
          reject(new CodeError('The answer this test waits for never came. Start waiting before the click that causes it.', { raw: 'TimeoutError: page.waitForResponse: Timeout exceeded while waiting for event "response"' }));
        }, ACTION_TIMEOUT + 2 * pace);
        const finishWatch = () => {
          clearTimeout(timer);
          watchers = watchers.filter((w) => w !== watch);
        };
        watchers.push(watch);
      })),
      route: (want, handler) => step('route', `Answer calls to ${show(want)} myself`, async () => {
        if (typeof handler !== 'function') throw new CodeError('page.route() needs a pattern, then a function: async (route) => { ... }');
        routes.push({ matches: urlMatcher(want), handle: (request, real) => handleRoute(handler, request, real) });
      }),
      request: makeRequest(() => browserJar),
      waitForTimeout: (ms) => step('waitForTimeout', `Wait ${ms} ms`, () => sleep(Math.min(Number(ms) || 0, 5000))),
      getByRole: finder('role'), getByText: finder('text'), getByLabel: finder('label'), getByPlaceholder: finder('placeholder'), getByTestId: finder('testId'), locator: finder('css'),
    });

    // ---- expect
    /** Repeats `probe` until it returns { pass: true } (or false for .not), like Playwright's assertions. */
    async function settle(name, label, negate, probe, expected) {
      const end = Date.now() + EXPECT_TIMEOUT;
      let last;
      do {
        stopped();
        last = probe();
        if (last.pass !== negate) {
          if (last.el && !negate) await pointAt(last.el);
          return;
        }
        await sleep(40);
      } while (Date.now() < end);
      const wanted = expected === undefined ? '' : `\nExpected: ${negate ? 'not ' : ''}${show(expected)}`;
      const plain = !opened
        ? 'The browser is still on an empty page. Open the bank first with page.goto(...).'
        : negate ? `This check says it should NOT be true, but it is: ${label}.` : last.why;
      throw new CodeError(plain, { raw: `Error: expect(${label.startsWith('page') ? 'page' : 'locator'})${negate ? '.not' : ''}.${name}() failed\nLocator: ${label}${wanted}\nReceived: ${last.received}` });
    }

    function locatorMatchers(locator, negate) {
      const { query, strict, label } = locator[LOCATOR];
      const none = { pass: false, received: '<element(s) not found>', why: `Nothing on the page matches ${label}. Check the spelling, or whether the step before it worked.` };
      const one = (test) => () => {
        const el = strict(query());
        return el ? { el, ...test(el) } : none;
      };
      const check = (name, text, probe, expected) => step(`expect.${negate ? 'not.' : ''}${name}`, `Check ${label} ${negate ? 'not ' : ''}${text}`, () => settle(name, label, negate, probe, expected));
      const textCheck = (name, exact) => (want) => {
        if (Array.isArray(want)) {
          return check(name, `say ${show(want)}`, () => {
            const got = query().map((el) => squash(el.textContent));
            const fits = (text, w) => (w instanceof RegExp ? matcher(w)(text) : exact ? text === squash(w) : text.includes(squash(w)));
            return { pass: got.length === want.length && got.every((t, i) => fits(t, want[i])), received: show(got), why: `The texts on the page are ${show(got)}.` };
          }, want);
        }
        if (typeof want !== 'string' && !(want instanceof RegExp)) throw new CodeError(`${name}() needs the text you expect, in quotes.`);
        const ok = want instanceof RegExp ? matcher(want) : exact ? (s) => s === squash(want) : (s) => s.includes(squash(want));
        return check(name, `says ${show(want)}`, one((el) => {
          const got = squash(el.textContent);
          return { pass: ok(got), received: show(got), why: `The text on the page is ${show(got)}, not ${show(want)}.` };
        }), want);
      };
      return {
        toBeVisible: () => check('toBeVisible', 'is showing', one((el) => ({ pass: isVisible(el), received: isVisible(el) ? 'visible' : 'hidden', why: `${label} is on the page but hidden, so a person can't see it.` }))),
        toBeHidden: () => check('toBeHidden', 'is hidden', () => {
          const el = strict(query());
          const pass = !el || !isVisible(el);
          return { pass, received: pass ? 'hidden' : 'visible', why: `${label} is showing, but this check expects it to be hidden.` };
        }),
        toHaveText: textCheck('toHaveText', true),
        toContainText: textCheck('toContainText', false),
        toHaveValue: (want) => check('toHaveValue', `holds ${show(want)}`, one((el) => ({ pass: want instanceof RegExp ? want.test(el.value) : el.value === want, received: show(el.value), why: `The box holds ${show(el.value)}, not ${show(want)}.` })), want),
        toHaveCount: (want) => check('toHaveCount', `appears ${want} time(s)`, () => {
          const n = query().length;
          return { pass: n === want, received: n, why: `Found ${n} on the page, not ${want}.` };
        }, want),
        toHaveAttribute: (attr, want) => check('toHaveAttribute', `has ${attr} ${show(want)}`, one((el) => {
          const got = el.getAttribute(attr);
          return { pass: want === undefined ? got !== null : got !== null && matcher(want, true)(got), received: show(got), why: `${attr} is ${show(got)}, not ${show(want)}.` };
        }), want),
        toBeEnabled: () => check('toBeEnabled', 'can be used', one((el) => ({ pass: !el.disabled, received: 'disabled', why: `${label} is switched off (disabled).` }))),
        toBeDisabled: () => check('toBeDisabled', 'is switched off', one((el) => ({ pass: Boolean(el.disabled), received: 'enabled', why: `${label} can still be used.` }))),
      };
    }

    function pageMatchers(negate) {
      const check = (name, what, read) => (want) => {
        if (typeof want !== 'string' && !(want instanceof RegExp)) throw new CodeError(`${name}() needs text in quotes or a /pattern/.`);
        const wanted = name === 'toHaveURL' && typeof want === 'string' ? new URL(want, BANK_URL).href : want;
        const ok = matcher(wanted, true);
        return step(`expect.${negate ? 'not.' : ''}${name}`, `Check the ${what} ${negate ? 'isn\'t' : 'is'} ${show(want)}`, () =>
          settle(name, `page ${what}`, negate, () => ({ pass: ok(read()), received: show(read()), why: `The ${what} is ${show(read())}, not ${show(want)}.` }), want));
      };
      return {
        toHaveTitle: check('toHaveTitle', 'title', () => (opened ? squash(frame.contentDocument.title) : '')),
        toHaveURL: check('toHaveURL', 'address', currentUrl),
      };
    }

    function valueMatchers(got, negate) {
      const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
      const check = (name, test) => (want) => {
        if (test(want) === negate) {
          throw new CodeError(`The value is ${show(got)}, which doesn't fit ${negate ? 'not.' : ''}${name}(${want === undefined ? '' : show(want)}).`, { raw: `Error: expect(received)${negate ? '.not' : ''}.${name}(expected)\nExpected: ${show(want)}\nReceived: ${show(got)}` });
        }
        calls.push(`expect.${name}`);
      };
      return {
        toBe: check('toBe', (w) => Object.is(got, w)),
        toEqual: check('toEqual', (w) => same(got, w)),
        toContain: check('toContain', (w) => got.includes(w)),
        toMatch: check('toMatch', (w) => (w instanceof RegExp ? w.test(got) : got.includes(w))),
        toBeTruthy: check('toBeTruthy', () => Boolean(got)),
        toBeFalsy: check('toBeFalsy', () => !got),
        toHaveLength: check('toHaveLength', (w) => got?.length === w),
        toHaveProperty: check('toHaveProperty', (w) => got !== null && typeof got === 'object' && w in got),
        toBeDefined: check('toBeDefined', () => got !== undefined),
        toBeNull: check('toBeNull', () => got === null),
        toBeOK: async () => {
          if (got?.[KIND] !== 'response') throw new CodeError('toBeOK() checks a server response.');
          if (got.ok() === negate) throw new CodeError(`The server answered ${got.status()}, which ${got.ok() ? 'means it worked' : 'isn\'t a success code (200 to 299)'}.`, { raw: `Error: expect(response)${negate ? '.not' : ''}.toBeOK() failed\nResponse status: ${got.status()}` });
          calls.push('expect.toBeOK');
        },
        toBeGreaterThanOrEqual: check('toBeGreaterThanOrEqual', (w) => got >= w),
        toBeGreaterThan: check('toBeGreaterThan', (w) => got > w),
        toBeLessThan: check('toBeLessThan', (w) => got < w),
      };
    }

    const expect = (target) => {
      if (isPromise(target)) {
        target.catch(() => {});
        throw missingAwait();
      }
      const build = (negate) => (target?.[LOCATOR] ? locatorMatchers(target, negate) : target?.[KIND] === 'page' ? pageMatchers(negate) : valueMatchers(target, negate));
      return { [KIND]: 'expect(...)', ...build(false), not: { [KIND]: 'expect(...).not', ...build(true) } };
    };

    // ---- test(), describe(), hooks
    const tests = [];
    let group = { title: '', before: [], after: [], parent: null };
    const needFunction = (fn, what) => {
      if (typeof fn !== 'function') throw new CodeError(`${what} needs a function: async ({ page }) => { ... }`);
    };
    /** `layers`: fixtures added by test.extend(), oldest first. Every version of `test` shares one file's tests. */
    const makeTest = (layers) => {
      const add = (mode) => (title, fn) => {
        if (typeof title !== 'string') throw new CodeError('A test needs a name in quotes first, then its function.');
        needFunction(fn, 'test()');
        if (tests.some((t) => t.title === title && t.group === group)) throw new CodeError(`Two tests are called ${show(title)}. Give each its own name.`, { raw: `Error: duplicate test title "${title}"` });
        tests.push({ title, fn, group, layers, mode });
      };
      const hook = (list, name) => (fn) => {
        needFunction(fn, name);
        group[list].push({ fn, layers });
      };
      const describe = (title, fn) => {
        const parent = group;
        group = { title, before: [], after: [], parent };
        fn();
        group = parent;
      };
      describe.configure = () => {}; // tests always run one by one here
      return Object.assign(add('run'), {
        [KIND]: 'test',
        describe,
        beforeEach: hook('before', 'test.beforeEach()'),
        afterEach: hook('after', 'test.afterEach()'),
        only: add('only'),
        skip: add('skip'),
        fixme: add('skip'),
        step: (title, fn) => fn(),
        extend: (fixtures) => {
          if (!fixtures || typeof fixtures !== 'object') throw new CodeError('test.extend() needs an object of fixtures: test.extend({ name: async ({ page }, use) => { ... } })');
          calls.push('extend');
          return makeTest([...layers, fixtures]);
        },
      });
    };
    const test = makeTest([]);

    /** Builds the fixtures one test asks for, and tears them down in reverse. */
    function fixtureSet() {
      const ready = new Map();
      const closing = [];
      const builtIn = { page: () => makePage(), request: () => { const jar = { token: null }; return makeRequest(() => jar); } };

      async function get(name, layers) {
        let at = layers.length - 1;
        while (at >= 0 && !Object.hasOwn(layers[at], name)) at -= 1;
        const key = `${at}:${name}`;
        if (ready.has(key)) return ready.get(key);
        let value;
        if (at < 0) {
          if (!builtIn[name]) {
            const names = [...Object.keys(builtIn), ...layers.flatMap((l) => Object.keys(l))];
            throw new CodeError(`There is no fixture called \`${name}\`.${didYouMean(name, names)}`, { raw: `Error: Test has unknown parameter "${name}".` });
          }
          value = builtIn[name]();
        } else {
          const made = layers[at][name];
          const fn = Array.isArray(made) ? made[0] : made;
          value = typeof fn === 'function' ? await start(name, fn, layers, at) : fn;
        }
        ready.set(key, value);
        return value;
      }

      async function start(name, fn, layers, at) {
        // A fixture that asks for its own name gets the version underneath it.
        const needs = await args(fn, layers, (n) => (n === name ? layers.slice(0, at) : layers));
        let release;
        const held = new Promise((r) => (release = r));
        let done;
        const value = await new Promise((resolve, reject) => {
          done = fn(needs, (v) => {
            resolve(v);
            return held;
          });
          Promise.resolve(done).then(() => reject(new CodeError(`The fixture \`${name}\` never called \`await use(...)\`, so the test got nothing.`)), reject);
        });
        closing.unshift(async () => {
          release();
          await done;
        });
        return value;
      }

      async function args(fn, layers, layersFor = () => layers) {
        if (fn[PARAMS] === null) throw new CodeError('Put curly brackets around the first parameter: async ({ page }) => { ... }', { raw: 'Error: First argument must use the object destructuring pattern' });
        const out = {};
        for (const name of fn[PARAMS] ?? []) out[name] = await get(name, layersFor(name));
        return out;
      }

      return {
        call: async ({ fn, layers }) => fn(await args(fn, layers)),
        close: async () => {
          for (const end of closing) await end();
        },
      };
    }

    const plainError = (err) => (err instanceof CodeError ? err : new CodeError(err?.message ?? String(err), { raw: String(err) }));
    const results = [];
    const finish = (error) => ({ ok: !error && results.length > 0 && results.every((r) => r.ok), error, tests: results, calls });

    try {
      const interpreter = new Interpreter({ modules: { '@playwright/test': { [KIND]: '@playwright/test', test, expect } } });
      await interpreter.run(parse(code));
      if (!tests.length) throw new CodeError('There is no test in this file yet. Start one with test(\'name\', async ({ page }) => { ... });');
      const only = tests.some((t) => t.mode === 'only');
      for (const { title, fn, group: own, layers, mode } of tests) {
        if (only ? mode !== 'only' : mode === 'skip') continue;
        bug = plant;
        bank = newBank(plant);
        browserJar = { token: null }; // like Playwright's fresh browser for each test
        routes = [];
        watchers = [];
        routeError = undefined;
        opened = false;
        frame.contentDocument?.body.replaceChildren();
        const chain = [];
        for (let g = own; g; g = g.parent) chain.unshift(g);
        calls.push('test');
        onEvent({ type: 'test', title });
        const fixtures = fixtureSet();
        let error;
        const attempt = async (body) => {
          try {
            await body();
          } catch (err) {
            error ??= plainError(err);
          }
        };
        await attempt(async () => {
          for (const hook of chain.flatMap((g) => g.before)) {
            calls.push('beforeEach');
            await fixtures.call(hook);
          }
          await fixtures.call({ fn, layers });
        });
        // Clean-up runs even when the test failed, as in Playwright.
        for (const hook of chain.flatMap((g) => g.after)) await attempt(() => fixtures.call(hook));
        await attempt(() => fixtures.close());
        error = routeError ?? error;
        results.push({ title, ok: !error, error });
        onEvent({ type: 'test-end', title, ok: !error, error });
        if (signal?.aborted) break;
      }
      return finish();
    } catch (err) {
      return finish(plainError(err));
    } finally {
      bug = null;
      routes = [];
      watchers = [];
    }
  }

  window.LearnSimulator = { run, bankFetch, BANK_URL, BUGS };
})();
