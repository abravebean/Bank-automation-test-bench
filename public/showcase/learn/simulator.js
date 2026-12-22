// A small stand-in for Playwright that drives the practice bank frame.
//
// Real Playwright can't run inside a web page, so this copies the parts the lessons use: locators
// with strict mode, auto-waiting actions and assertions, hooks and fixtures. Element matching follows
// Playwright's rules (roles, accessible names, substring text). playwright/bank/learn-playwright.spec.ts
// runs every lesson's solution through both this and real Playwright, so the two can't drift apart.
(() => {
  const { Interpreter, CodeError, KIND, parse, isPromise, missingAwait } = window.LearnInterpreter;
  const { Bank, BankError, RULES, formatCents } = window.LedgerlineEngine;

  const LOCATOR = Symbol('locator');
  const BANK_URL = 'https://bank.kevinvtran.dev/bank/';
  const ACTION_TIMEOUT = 2500; // real Playwright waits up to 30 s for an action and 5 s for a check
  const EXPECT_TIMEOUT = 2000;
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const squash = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();
  const show = (v) => (v instanceof RegExp ? String(v) : typeof v === 'string' ? `'${v}'` : JSON.stringify(v) ?? String(v));

  // ---------------------------------------------------------------- the bank behind the frame
  // Bugs a lesson can plant to check that a learner's test notices them.
  const BUGS = ['login-button-gone', 'login-broken', 'wrong-password-accepted', 'wrong-amount'];
  let bank = new Bank();
  let session = null;
  let bug = null;

  const accountView = (a) => ({ id: a.id, type: a.type, name: a.name, number: `••••${a.number}`, balanceCents: a.balanceCents, balance: formatCents(a.balanceCents) });

  function bankApi(method, url, body) {
    const route = `${method} ${url}`;
    if (route === 'POST /login') {
      if (bug === 'login-broken') throw new BankError(500, 'Something went wrong');
      const signIn = bug === 'wrong-password-accepted' ? ['demo_user', 'demo_pass'] : [body.username, body.password];
      const { token, customer } = bank.login(...signIn);
      session = token;
      return { name: customer.name, username: customer.username };
    }
    if (route === 'POST /logout') {
      bank.logout(session);
      session = null;
      return null;
    }
    const customer = bank.customerForSession(session);
    if (!customer) throw new BankError(401, 'Please sign in');
    if (route === 'GET /me') return { name: customer.name, username: customer.username };
    if (route === 'GET /accounts') {
      return { accounts: bank.accountsFor(customer).map(accountView), dailyLimit: formatCents(RULES.dailyTransferLimitCents), transferredToday: formatCents(bank.transferredToday(customer)) };
    }
    const history = url.match(/^\/accounts\/([\w-]+)\/transactions$/);
    if (history) {
      return {
        account: accountView(bank.ownedAccount(customer, history[1])),
        transactions: bank.history(customer, history[1]).map((t) => ({ ...t, date: t.createdAt, amount: formatCents(t.amountCents), balanceAfter: formatCents(t.balanceAfterCents) })),
      };
    }
    if (route === 'POST /transfers') {
      const { transfer, balances } = bank.transfer(customer, body);
      const shown = transfer.amountCents + (bug === 'wrong-amount' ? 100 : 0);
      return { transfer: { ...transfer, amount: formatCents(shown) }, balances: Object.fromEntries(Object.entries(balances).map(([id, c]) => [id, { balance: formatCents(c) }])) };
    }
    if (route === 'GET /chat') return { available: false };
    throw new BankError(503, 'Ask Ledger is switched off in this practice bank');
  }

  async function bankFetch(url, { method = 'GET', body } = {}) {
    await sleep(40); // a real server takes a moment: this is what makes waiting matter
    let status = 200;
    let data;
    try {
      data = bankApi(method, String(url).replace(/^\/bank\/api/, ''), body ? JSON.parse(body) : {});
      if (data === null) status = 204;
    } catch (err) {
      if (!(err instanceof BankError)) throw err;
      status = err.status;
      data = { error: err.message, field: err.field };
    }
    return new Response(data === null ? null : JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } });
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
      session = null; // like Playwright's fresh browser for each test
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
        filter: ({ hasText } = {}) => makeLocator((d) => find(d).filter((el) => hasText === undefined || matcher(hasText)(squash(el.textContent))), `${label}.filter({ hasText: ${show(hasText)} })`),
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
      Object.defineProperty(locator, LOCATOR, { value: { query, strict, label } });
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
    const test = (title, fn) => {
      if (typeof title !== 'string') throw new CodeError('A test needs a name in quotes first, then its function.');
      needFunction(fn, 'test()');
      if (tests.some((t) => t.title === title && t.group === group)) throw new CodeError(`Two tests are called ${show(title)}. Give each its own name.`, { raw: `Error: duplicate test title "${title}"` });
      tests.push({ title, fn, group });
    };
    Object.assign(test, {
      [KIND]: 'test',
      describe: (title, fn) => {
        const parent = group;
        group = { title, before: [], after: [], parent };
        fn();
        group = parent;
      },
      beforeEach: (fn) => {
        needFunction(fn, 'test.beforeEach()');
        group.before.push(fn);
      },
      afterEach: (fn) => {
        needFunction(fn, 'test.afterEach()');
        group.after.push(fn);
      },
      step: (title, fn) => fn(),
    });

    const plainError = (err) => (err instanceof CodeError ? err : new CodeError(err?.message ?? String(err), { raw: String(err) }));
    const results = [];
    const finish = (error) => ({ ok: !error && results.length > 0 && results.every((r) => r.ok), error, tests: results, calls });

    try {
      const interpreter = new Interpreter({ modules: { '@playwright/test': { test, expect } } });
      await interpreter.run(parse(code));
      if (!tests.length) throw new CodeError('There is no test in this file yet. Start one with test(\'name\', async ({ page }) => { ... });');
      for (const { title, fn, group: own } of tests) {
        bug = plant;
        bank = new Bank();
        opened = false;
        frame.contentDocument?.body.replaceChildren();
        const chain = [];
        for (let g = own; g; g = g.parent) chain.unshift(g);
        calls.push('test');
        onEvent({ type: 'test', title });
        const fixtures = { page: makePage() };
        let error;
        try {
          for (const hook of chain.flatMap((g) => g.before)) {
            calls.push('beforeEach');
            await hook(fixtures);
          }
          await fn(fixtures);
          for (const hook of chain.flatMap((g) => g.after)) await hook(fixtures);
        } catch (err) {
          error = plainError(err);
        }
        results.push({ title, ok: !error, error });
        onEvent({ type: 'test-end', title, ok: !error, error });
        if (signal?.aborted) break;
      }
      return finish();
    } catch (err) {
      return finish(plainError(err));
    } finally {
      bug = null;
    }
  }

  window.LearnSimulator = { run, bankFetch, BANK_URL, BUGS };
})();
