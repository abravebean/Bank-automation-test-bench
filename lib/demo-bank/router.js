// HTTP API for the Ledgerline demo bank, mounted at /bank.
//
//   POST /bank/api/login                       { username, password } -> session cookie
//   POST /bank/api/logout
//   GET  /bank/api/me
//   GET  /bank/api/accounts
//   GET  /bank/api/accounts/:id/transactions
//   POST /bank/api/transfers                   { fromAccountId, toAccountId, amount, memo }
//                                              optional Idempotency-Key header
//   GET  /bank/api/openapi.json                this API, described in OpenAPI 3.1
//
// Test hooks (only when DEMO_BANK_TEST_HOOKS=true, never on a shared deployment):
//   POST /bank/api/test/customers                    create an isolated customer for one test
//   POST /bank/api/test/customers/:username/clock    move that customer's clock forward { minutes }
//   GET  /bank/api/test/integrity                    ledger invariants for data-integrity tests
//   X-Test-Client header                             rate-limit key for sign-in, so tests don't share one budget
const express = require('express');
const crypto = require('crypto');
const path = require('path');
const fs = require('fs');
const { Bank, BankError, RULES, formatCents } = require('./bank');
const { parseBugProfile } = require('./bugs');
const { parseGeneratedBugs } = require('./generated-bugs');
const { buildMutatedUi } = require('./ui-mutations');
const { createAskLedger } = require('../ask-ledger');

const COOKIE = 'll_session';
const OPENAPI = require('./openapi.json');

/**
 * Failed sign-ins per client in a fixed window. The per-username lockout stops guessing one
 * customer's password; this stops one client trying a common password against many usernames
 * (password spraying), which never trips any single username's lockout.
 */
function createFailureLimiter({ max, windowMs, now, maxClients }) {
  const clients = new Map(); // key -> { count, resetAt } (epoch ms), oldest window first
  const current = (key) => {
    const entry = clients.get(key);
    return entry && entry.resetAt > now() ? entry : null;
  };
  return {
    /** Seconds until this client may try again, or 0 if it may try now. */
    retryAfterSeconds(key) {
      const entry = current(key);
      return entry && entry.count >= max ? Math.max(1, Math.ceil((entry.resetAt - now()) / 1000)) : 0;
    },
    recordFailure(key) {
      let entry = current(key);
      if (!entry) {
        // Every window is the same length and starts on insert, so the Map's insertion order is
        // also expiry order: drop expired windows from the front, stopping at the first live
        // one. If it is still full, forget the oldest windows too. Memory stays bounded and each
        // request does work only for what it removes, at the cost of letting the
        // longest-tracked client start over when there are more than maxClients at once.
        clients.delete(key); // a re-opened window goes to the back
        for (const [k, v] of clients) {
          if (v.resetAt > now() && clients.size < maxClients) break;
          clients.delete(k);
        }
        entry = { count: 0, resetAt: now() + windowMs };
        clients.set(key, entry);
      }
      entry.count += 1;
    },
  };
}

const positiveInt = (value, fallback) => (/^\d+$/.test(value ?? '') && Number(value) > 0 ? Number(value) : fallback);

function readCookie(req, name) {
  const header = req.headers.cookie || '';
  for (const part of header.split(';')) {
    const [k, ...v] = part.trim().split('=');
    if (k === name) return decodeURIComponent(v.join('='));
  }
  return null;
}

function accountView(a) {
  return {
    id: a.id,
    type: a.type,
    name: a.name,
    number: `••••${a.number}`,
    balanceCents: a.balanceCents,
    balance: formatCents(a.balanceCents),
  };
}

// The bank UI loads only its own script and stylesheet, so it can use a strict policy:
// no inline scripts or styles, no third-party resources, and it can't be framed.
const CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self'",
  "img-src 'self' data:",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join('; ');

function createBankRouter({
  // Seeded defects for the Bug Hunt benchmark (see bugs.js). Off unless BUG_PROFILE says so.
  bugs = parseBugProfile(process.env.BUG_PROFILE),
  // Arena-planted bugs (generated-bugs.js). None unless GENERATED_BUGS says so.
  generated = parseGeneratedBugs(process.env.GENERATED_BUGS),
  bank = new Bank({ bugs, generated }),
  // Ask Ledger, the AI support chatbot (lib/ask-ledger). null = not configured (503).
  askLedger = createAskLedger({ bank, bugs }),
  testHooks = process.env.DEMO_BANK_TEST_HOOKS === 'true',
  // Force the Secure flag (HTTPS deployments). Otherwise it follows req.secure, which is
  // only true behind a proxy when the app trusts it (TRUST_PROXY in server.js).
  cookieSecure = process.env.COOKIE_SECURE === 'true',
  // Failed sign-ins allowed per client per window before 429. Generous enough for a person who
  // mistypes, and for a full test run from one machine; low enough to stop spraying.
  loginFailuresPerClient = positiveInt(process.env.LOGIN_FAILURES_PER_CLIENT, 100),
  loginFailureWindowMinutes = positiveInt(process.env.LOGIN_FAILURE_WINDOW_MINUTES, 10),
  // Most clients the sign-in limiter tracks at once (memory bound).
  maxTrackedClients = 10_000,
  // Clock for the sign-in limiter's windows (tests pass a fake one).
  now = () => Date.now(),
} = {}) {
  const router = express.Router();
  const loginLimiter = createFailureLimiter({
    max: loginFailuresPerClient,
    windowMs: loginFailureWindowMinutes * 60_000,
    now,
    maxClients: maxTrackedClients,
  });
  // The client a sign-in counts against: its IP (from X-Forwarded-For only behind a trusted
  // proxy, see TRUST_PROXY). With test hooks on, a test may name itself in X-Test-Client so
  // tests running in parallel from one machine don't use up each other's budget.
  const clientKey = (req) => (testHooks && req.get('X-Test-Client')) || req.ip;
  router.use((req, res, next) => {
    res.set('Content-Security-Policy', CSP);
    next();
  });
  // Account data must never be stored by the browser or a shared cache.
  router.use('/api', (req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
  });
  router.use(express.json({ limit: '10kb' }));

  // Seeded UI defects: serve mutated copies of the files they touch (see ui-mutations.js).
  const mutatedUi = buildMutatedUi(bugs);
  const serveMutated = (file, type) => (req, res) => res.type(type).send(mutatedUi[file]);
  if (mutatedUi['index.html']) router.get(['/', '/index.html'], serveMutated('index.html', 'html'));
  if (mutatedUi['app.js']) router.get('/app.js', serveMutated('app.js', 'application/javascript'));

  // Static UI (single page) at /bank/
  router.use(express.static(path.join(__dirname, '..', '..', 'public', 'bank')));

  const send = (fn) => (req, res) => {
    try {
      fn(req, res);
    } catch (err) {
      if (err instanceof BankError) {
        res.status(err.status).json({ error: err.message, ...(err.field ? { field: err.field } : {}) });
      } else {
        console.error(err);
        res.status(500).json({ error: 'Something went wrong' });
      }
    }
  };

  const auth = (req, res, next) => {
    const customer = bank.customerForSession(readCookie(req, COOKIE));
    if (!customer) return res.status(401).json({ error: 'Please sign in' });
    req.customer = customer;
    next();
  };

  router.post('/api/login', send((req, res) => {
    const key = clientKey(req);
    const wait = loginLimiter.retryAfterSeconds(key);
    if (wait > 0) {
      res.set('Retry-After', String(wait));
      throw new BankError(429, 'Too many failed sign-in attempts from this device. Try again later.');
    }
    let result;
    try {
      result = bank.login(req.body?.username, req.body?.password);
    } catch (err) {
      if (err instanceof BankError && (err.status === 401 || err.status === 423)) loginLimiter.recordFailure(key);
      throw err;
    }
    const { token, customer } = result;
    // HttpOnly: page scripts can't read it. SameSite=Strict: other sites can't send it (CSRF).
    res.cookie(COOKIE, token, { httpOnly: true, sameSite: 'strict', path: '/bank', secure: cookieSecure || req.secure });
    res.json({ name: customer.name, username: customer.username });
  }));

  router.post('/api/logout', (req, res) => {
    bank.logout(readCookie(req, COOKIE));
    res.clearCookie(COOKIE, { path: '/bank' });
    res.status(204).end();
  });

  // The API description. Public: it holds no data, and clients and contract tests read it.
  router.get('/api/openapi.json', (req, res) => {
    res.json(OPENAPI);
  });

  router.get('/api/me', auth, (req, res) => {
    res.json({ name: req.customer.name, username: req.customer.username });
  });

  router.get('/api/accounts', auth, (req, res) => {
    res.json({
      accounts: bank.accountsFor(req.customer).map(accountView),
      dailyLimit: formatCents(RULES.dailyTransferLimitCents),
      transferredToday: formatCents(bank.transferredToday(req.customer)),
    });
  });

  router.get('/api/accounts/:id/transactions', auth, send((req, res) => {
    const account = bank.viewableAccount(req.customer, req.params.id);
    res.json({
      account: accountView(account),
      transactions: bank.history(req.customer, req.params.id).map((t) => ({
        id: t.id,
        date: t.createdAt,
        description: t.description,
        amountCents: t.amountCents,
        amount: formatCents(t.amountCents),
        balanceAfterCents: t.balanceAfterCents,
        balanceAfter: formatCents(t.balanceAfterCents),
      })),
    });
  }));

  router.post('/api/transfers', auth, send((req, res) => {
    const key = req.get('Idempotency-Key');
    if (key !== undefined && !/^[\w-]{8,64}$/.test(key)) {
      throw new BankError(400, 'Idempotency-Key must be 8-64 letters, numbers, dashes or underscores');
    }
    const result = bank.transfer(req.customer, req.body ?? {}, key);
    if (result.replayed) res.set('Idempotent-Replay', 'true');
    res.status(result.replayed ? 200 : 201).json({
      transfer: { ...result.transfer, amount: formatCents(result.transfer.amountCents) },
      balances: Object.fromEntries(Object.entries(result.balances).map(([id, c]) => [id, { balanceCents: c, balance: formatCents(c) }])),
    });
  }));

  // ---------------------------------------------------------------- Ask Ledger chatbot
  const sendAsync = (fn) => (req, res) => {
    Promise.resolve()
      .then(() => fn(req, res))
      .catch((err) => {
        if (err instanceof BankError) {
          return res.status(err.status).json({ error: err.message });
        }
        console.error(err);
        res.status(502).json({ error: 'Ask Ledger could not answer right now' });
      });
  };
  // The conversation belongs to the signed-in session (hashed: the raw token is a credential).
  const sessionKey = (req) => crypto.createHash('sha256').update(readCookie(req, COOKIE) ?? '').digest('hex');
  const chatUsage = []; // last 200 replies' token usage, for the Bug Hunt cost report (test hooks only)
  const needBot = () => {
    if (!askLedger) throw new BankError(503, 'Ask Ledger is not configured on this server');
    return askLedger;
  };

  router.get('/api/chat', auth, (req, res) => {
    res.json({ available: Boolean(askLedger), offline: Boolean(askLedger?.offline) });
  });

  router.post('/api/chat', auth, sendAsync(async (req, res) => {
    const bot = needBot();
    const result = await bot.reply(req.customer, sessionKey(req), req.body?.message);
    const usageEntry = { at: new Date().toISOString(), model: bot.model, ...result.usage, guard: result.guard };
    chatUsage.push(usageEntry);
    // Bug Hunt runs set this so the chatbot's own API spend is counted in the run's cost.
    if (process.env.ASK_LEDGER_USAGE_FILE) fs.appendFile(process.env.ASK_LEDGER_USAGE_FILE, `${JSON.stringify(usageEntry)}\n`, () => {});
    if (chatUsage.length > 200) chatUsage.shift();
    res.json({ reply: result.reply, pendingTransfer: result.pendingTransfer, offline: Boolean(bot.offline) });
  }));

  router.post('/api/chat/reset', auth, send((req, res) => {
    needBot().reset(sessionKey(req));
    res.status(204).end();
  }));

  router.post('/api/chat/transfers/:id/confirm', auth, send((req, res) => {
    const result = needBot().tools.confirm(req.customer, req.params.id);
    const t = result.transfer;
    res.status(201).json({ transfer: { ...t, amount: formatCents(t.amountCents) } });
  }));

  router.post('/api/chat/transfers/:id/cancel', auth, send((req, res) => {
    needBot().tools.cancel(req.customer, req.params.id);
    res.status(204).end();
  }));

  if (testHooks) {
    router.get('/api/test/chat-usage', (req, res) => {
      const totalUsd = chatUsage.reduce((a, u) => a + u.costUsd, 0);
      res.json({ replies: chatUsage.length, totalUsd, recent: chatUsage.slice(-20) });
    });

    router.post('/api/test/customers', send((req, res) => {
      const username = `t_${crypto.randomBytes(5).toString('hex')}`;
      const password = crypto.randomBytes(9).toString('base64url');
      const customer = bank.createCustomer({
        username,
        password,
        name: req.body?.name || 'Test Customer',
        checkingCents: req.body?.checkingCents ?? 100_000,
        savingsCents: req.body?.savingsCents ?? 500_000,
      });
      res.status(201).json({ username, password, name: customer.name, accounts: bank.accountsFor(customer).map(accountView) });
    }));

    router.post('/api/test/customers/:username/clock', send((req, res) => {
      const now = bank.advanceClock(req.params.username, req.body?.minutes);
      res.json({ username: req.params.username, now: now.toISOString() });
    }));

    router.get('/api/test/integrity', (req, res) => {
      res.json({ totalHoldingsCents: bank.totalHoldingsCents(), ledgerMismatches: bank.ledgerMismatches() });
    });
  }

  router.use('/api', (req, res) => res.status(404).json({ error: `No bank API route for ${req.method} ${req.path}` }));

  // Errors thrown before a route runs, mostly from the JSON body parser (malformed JSON,
  // a body over 10 kB). Without this, Express's default handler answers in HTML and, unless
  // NODE_ENV=production, includes the stack trace. Always JSON here, never internals.
  // eslint-disable-next-line no-unused-vars
  router.use((err, req, res, next) => {
    const status = Number.isInteger(err.status) && err.status >= 400 && err.status < 500 ? err.status : 500;
    const message =
      err.type === 'entity.parse.failed' ? 'The request body is not valid JSON'
      : err.type === 'entity.too.large' ? 'The request body is too large'
      : status < 500 ? 'The request could not be read'
      : 'Something went wrong';
    if (status >= 500) console.error(err);
    const reply = () => {
      if (!res.headersSent) res.status(status).json({ error: message });
    };
    // A body refused for its size hasn't been read. Drain it before answering, as Express's
    // own handler does, so the client gets this response instead of a reset connection.
    if (req.complete) return reply();
    req.once('end', reply);
    req.once('close', reply);
    req.resume();
  });
  return router;
}

module.exports = { createBankRouter };
