// Ledgerline: a fictional demo bank used as the system under test.
//
// Business rules live here, separate from HTTP, so they can be unit-tested directly.
// All money is stored as integer cents. Floating point is never used for amounts
// (0.1 + 0.2 !== 0.3 in JavaScript), which is also how real ledgers avoid rounding drift.
const crypto = require('crypto');
const { BUG, NO_BUGS } = require('./bugs');
const { NO_GENERATED } = require('./generated-bugs');

const RULES = Object.freeze({
  maxFailedLogins: 3,
  lockMinutes: 15,
  dailyTransferLimitCents: 250_000, // $2,500.00 per customer per day
  maxAmountCents: 100_000_000, // $1,000,000.00: anything larger is rejected as invalid input
  maxMemoLength: 80,
  sessionIdleMinutes: 15, // signed out after 15 minutes with no requests
  sessionMaxHours: 8, // and after 8 hours no matter what
});

class BankError extends Error {
  constructor(status, message, field) {
    super(message);
    this.status = status;
    this.field = field;
  }
}

/**
 * "12.34" -> 1234. Accepts up to two decimal places; rejects anything else.
 * `bugs` (BUG_PROFILE) can seed two defects here: F05 converts through floating point and
 * truncates, so "0.29" becomes 28 cents; F06 lets a leading minus sign through.
 * `gen` (GENERATED_BUGS, see generated-bugs.js) can plant arena variants of the same kind.
 */
function parseAmountToCents(input, bugs = NO_BUGS, gen = NO_GENERATED) {
  let text = String(input ?? '').trim().replace(/,/g, '');
  let negativeAllowed = bugs.has(BUG.NEGATIVE_AMOUNT);
  const unicodeMinus = gen.get('unicode-minus');
  if (unicodeMinus && text.startsWith(String.fromCodePoint(parseInt(unicodeMinus.codePoint, 16)))) {
    text = `-${Array.from(text).slice(1).join('')}`;
    negativeAllowed = true;
  }
  const format = negativeAllowed ? /^-?\d+(\.\d{1,2})?$/ : /^\d+(\.\d{1,2})?$/;
  if (!format.test(text)) {
    throw new BankError(400, 'Enter an amount like 25 or 25.50 (up to two decimal places)', 'amount');
  }
  let cents;
  const floatFrom = gen.get('float-above-threshold')?.minDollars;
  if (bugs.has(BUG.FLOAT_ROUNDING) || (floatFrom !== undefined && Number(text) >= floatFrom)) {
    cents = Math.trunc(Number(text) * 100);
  } else {
    const negative = text.startsWith('-');
    const [whole, fraction = ''] = text.replace('-', '').split('.');
    cents = (Number(whole) * 100 + Number(fraction.padEnd(2, '0'))) * (negative ? -1 : 1);
  }
  if ((cents === 0 && !gen.has('zero-amount-accepted')) || (cents < 0 && !negativeAllowed)) {
    throw new BankError(400, 'Amount must be more than $0.00', 'amount');
  }
  if (cents > RULES.maxAmountCents) throw new BankError(400, 'Amount is too large', 'amount');
  return cents;
}

function formatCents(cents) {
  const sign = cents < 0 ? '-' : '';
  const abs = Math.abs(cents);
  return `${sign}$${Math.floor(abs / 100).toLocaleString('en-US')}.${String(abs % 100).padStart(2, '0')}`;
}

function hashPassword(password, salt) {
  return crypto.scryptSync(password, salt, 32).toString('hex');
}

/** Constant-time comparison, so response timing can't reveal how much of a hash matched. */
function sameHash(a, b) {
  const x = Buffer.from(a, 'hex');
  const y = Buffer.from(b, 'hex');
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}

/** Opening balances must be whole, non-negative cents, like every other amount in the ledger. */
function assertCents(value, field) {
  if (!Number.isSafeInteger(value) || value < 0 || value > RULES.maxAmountCents) {
    throw new BankError(400, `${field} must be a whole number of cents from 0 to ${RULES.maxAmountCents}`, field);
  }
  return value;
}

/**
 * The first `max` characters of text, counting by code point rather than UTF-16 unit, so an
 * emoji or other character outside the Basic Multilingual Plane is never cut in half.
 */
function truncateChars(text, max) {
  const chars = Array.from(text);
  return chars.length <= max ? text : chars.slice(0, max).join('');
}

function utcDay(date) {
  return date.toISOString().slice(0, 10);
}

class Bank {
  /** `bugs`: the seeded defects to switch on (see bugs.js). Default: none, the correct bank. */
  constructor({ now = () => new Date(), bugs = NO_BUGS, generated = NO_GENERATED } = {}) {
    this.now = now;
    this.bugs = bugs;
    this.gen = generated; // arena-planted bugs (GENERATED_BUGS); none by default
    this.reset();
  }

  reset() {
    this.customers = new Map(); // username -> customer
    this.accounts = new Map(); // id -> account
    this.transactions = []; // ledger entries
    this.transfers = new Map(); // id -> transfer
    this.idempotency = new Map(); // `${username}:${key}` -> { fingerprint, result }
    this.loginAttempts = new Map(); // username -> { failures, lockedUntil }
    this.sessions = new Map(); // token -> { username, createdAt, lastSeenAt } (epoch ms)
    this.clockOffsets = new Map(); // username -> ms this customer's clock runs ahead (test hook only)
    this.seq = 1000;

    this.createCustomer({ username: 'demo_user', password: 'demo_pass', name: 'Alex Rivera', checkingCents: 325_000, savingsCents: 1_240_000 });
    this.createCustomer({ username: 'jordan', password: 'jordan_pass', name: 'Jordan Lee', checkingCents: 98_000, savingsCents: 410_000 });
  }

  /**
   * The current time as one customer sees it. Normally just now(); a test can move one
   * customer's clock forward (advanceClock) to check lockout expiry, session timeouts and the
   * daily limit without waiting, and without affecting any other customer or test.
   */
  nowFor(username) {
    return new Date(this.now().getTime() + (this.clockOffsets.get(username) ?? 0));
  }

  /** Moves one customer's clock forward. Only reachable through the test hooks. */
  advanceClock(username, minutes) {
    if (!this.customers.has(username)) throw new BankError(404, 'Customer not found');
    if (!Number.isFinite(minutes) || minutes <= 0 || minutes > 7 * 24 * 60) {
      throw new BankError(400, 'minutes must be a number from more than 0 up to 10080 (7 days)', 'minutes');
    }
    this.clockOffsets.set(username, (this.clockOffsets.get(username) ?? 0) + minutes * 60_000);
    return this.nowFor(username);
  }

  nextId(prefix) {
    this.seq += 1;
    return `${prefix}${this.seq}`;
  }

  createCustomer({ username, password, name, checkingCents = 100_000, savingsCents = 500_000 }) {
    if (this.customers.has(username)) throw new BankError(409, 'Username already exists');
    assertCents(checkingCents, 'checkingCents');
    assertCents(savingsCents, 'savingsCents');
    const salt = crypto.randomBytes(8).toString('hex');
    const customer = { username, name, salt, passwordHash: hashPassword(password, salt), accountIds: [] };
    for (const [type, cents] of [['checking', checkingCents], ['savings', savingsCents]]) {
      const id = this.nextId('acc_');
      const number = String(crypto.randomInt(1000, 9999));
      this.accounts.set(id, { id, owner: username, type, name: type === 'checking' ? 'Everyday Checking' : 'High-Yield Savings', number, balanceCents: cents });
      customer.accountIds.push(id);
      this.post(id, cents, 'Opening deposit');
    }
    this.customers.set(username, customer);
    return customer;
  }

  /** Appends a ledger entry and returns it. */
  post(accountId, amountCents, description, transferId = null) {
    const account = this.accounts.get(accountId);
    const entry = {
      id: this.nextId('txn_'),
      accountId,
      amountCents,
      balanceAfterCents: account.balanceCents,
      description,
      transferId,
      createdAt: this.nowFor(account.owner).toISOString(),
    };
    this.transactions.push(entry);
    return entry;
  }

  // ---------------------------------------------------------------- authentication

  /**
   * Same message for an unknown username and a wrong password, so the login form can't be
   * used to discover which usernames exist. Lockout counts attempts per username string,
   * known or not, for the same reason.
   */
  login(username, password) {
    // Only strings count. String(["pw"]) === "pw", so coercing let a JSON array holding the
    // password sign in (found by playwright/security/auth-and-idor.spec.ts).
    const key = typeof username === 'string' ? username : '';
    const state = this.loginAttempts.get(key) ?? { failures: 0, lockedUntil: 0 };
    const nowMs = this.nowFor(key).getTime();
    if (state.lockedUntil > nowMs) {
      throw new BankError(423, `Too many failed attempts. Try again in ${RULES.lockMinutes} minutes.`);
    }
    const customer = this.customers.get(key);
    // No NUL bytes either: scrypt's HMAC zero-pads short keys, so "pw" and "pw\0" hash the same.
    const ok = customer && typeof password === 'string' && !password.includes('\u0000') && sameHash(hashPassword(password, customer.salt), customer.passwordHash);
    if (!ok) {
      state.failures += 1;
      const maxFailures = this.gen.get('lockout-threshold')?.threshold ?? RULES.maxFailedLogins;
      const neverLock = this.bugs.has(BUG.LOCKOUT_NOT_ENFORCED) || (!customer && this.gen.has('enumeration-lockout'));
      if (state.failures >= maxFailures && !neverLock) {
        state.lockedUntil = nowMs + RULES.lockMinutes * 60_000;
        state.failures = 0;
        this.loginAttempts.set(key, state);
        throw new BankError(423, `Too many failed attempts. Try again in ${RULES.lockMinutes} minutes.`);
      }
      this.loginAttempts.set(key, state);
      if (this.bugs.has(BUG.USERNAME_ENUMERATION)) {
        throw new BankError(401, customer ? 'Incorrect password' : 'No account found with that username');
      }
      throw new BankError((!customer && this.gen.get('enumeration-status')?.status) || 401, 'Invalid username or password');
    }
    this.loginAttempts.delete(key);
    const token = crypto.randomBytes(24).toString('hex');
    this.sessions.set(token, { username: key, createdAt: nowMs, lastSeenAt: nowMs });
    return { token, customer };
  }

  logout(token) {
    if (this.gen.has('session-survives-logout')) return;
    this.sessions.delete(token);
  }

  /**
   * The customer for a session token, or null. A session ends after RULES.sessionIdleMinutes
   * without a request, or RULES.sessionMaxHours after sign-in, whichever comes first.
   * Each valid request refreshes the idle timer.
   */
  customerForSession(token) {
    const session = token ? this.sessions.get(token) : undefined;
    if (!session) return null;
    const nowMs = this.nowFor(session.username).getTime();
    const idleExpired = nowMs - session.lastSeenAt >= RULES.sessionIdleMinutes * 60_000;
    const maxExpired = nowMs - session.createdAt >= RULES.sessionMaxHours * 3_600_000;
    if ((idleExpired || maxExpired) && !this.bugs.has(BUG.SESSION_NEVER_EXPIRES)) {
      this.sessions.delete(token);
      return null;
    }
    session.lastSeenAt = nowMs;
    return this.customers.get(session.username) ?? null;
  }

  // ---------------------------------------------------------------- accounts

  accountsFor(customer) {
    return customer.accountIds.map((id) => this.accounts.get(id));
  }

  /** Any account by id (404 if none). Only the arena's transfer-to-foreign-account bug uses it. */
  anyAccount(accountId) {
    const account = this.accounts.get(accountId);
    if (!account) throw new BankError(404, 'Account not found');
    return account;
  }

  /** 404, not 403, for someone else's account: don't confirm that it exists. */
  ownedAccount(customer, accountId) {
    const account = this.accounts.get(accountId);
    if (!account || account.owner !== customer.username) throw new BankError(404, 'Account not found');
    return account;
  }

  /**
   * The account whose history the customer may read: their own (ownedAccount). F04 skips the
   * ownership check here, so any signed-in customer can read any account's history by id.
   */
  viewableAccount(customer, accountId) {
    if (!this.bugs.has(BUG.OTHER_CUSTOMERS_HISTORY)) return this.ownedAccount(customer, accountId);
    const account = this.accounts.get(accountId);
    if (!account) throw new BankError(404, 'Account not found');
    return account;
  }

  history(customer, accountId) {
    this.viewableAccount(customer, accountId);
    return this.transactions.filter((t) => t.accountId === accountId).reverse();
  }

  transferredToday(customer) {
    const today = utcDay(this.nowFor(customer.username));
    let total = 0;
    for (const t of this.transfers.values()) {
      if (t.owner === customer.username && utcDay(new Date(t.createdAt)) === today) total += t.amountCents;
    }
    return total;
  }

  // ---------------------------------------------------------------- transfers

  /**
   * Moves money between two of the customer's own accounts.
   * Validation order: input format (amount, memo) -> ownership -> same account -> funds -> daily limit.
   * The debit and credit happen together (no await in between), so concurrent requests
   * can't both spend the same balance.
   */
  transfer(customer, { fromAccountId, toAccountId, amount, memo }, idempotencyKey) {
    const fingerprint = JSON.stringify([fromAccountId, toAccountId, String(amount), memo ?? '']);
    // F07: the Idempotency-Key is ignored, so a retried or double-clicked transfer posts twice.
    const honourKey = idempotencyKey && !this.bugs.has(BUG.DOUBLE_SUBMIT);
    const idemKey = honourKey ? `${customer.username}:${idempotencyKey}` : null;
    if (idemKey && this.idempotency.has(idemKey)) {
      const saved = this.idempotency.get(idemKey);
      if (saved.fingerprint !== fingerprint) {
        throw new BankError(409, 'This Idempotency-Key was already used for a different transfer');
      }
      return { ...saved.result, replayed: true };
    }

    const amountCents = parseAmountToCents(amount, this.bugs, this.gen);
    if (memo !== undefined && memo !== null && typeof memo !== 'string') {
      throw new BankError(400, 'Memo must be text', 'memo');
    }
    const from = this.ownedAccount(customer, fromAccountId);
    const to = this.gen.has('transfer-to-foreign-account') ? this.anyAccount(toAccountId) : this.ownedAccount(customer, toAccountId);
    if (from.id === to.id) throw new BankError(400, 'Choose two different accounts', 'toAccountId');
    // F09: ">=" instead of ">" refuses a transfer of exactly the available balance.
    const available = from.balanceCents + (this.gen.get('overdraft-margin')?.marginCents ?? 0);
    const overdrawn = this.bugs.has(BUG.EXACT_BALANCE_REJECTED) ? amountCents >= available : amountCents > available;
    if (overdrawn) {
      throw new BankError(422, `Insufficient funds: ${from.name} has ${formatCents(from.balanceCents)} available`, 'amount');
    }
    // F08: the daily limit is checked against this transfer alone, not today's running total.
    const usedToday = this.bugs.has(BUG.DAILY_LIMIT_PER_TRANSFER) ? 0 : this.transferredToday(customer);
    const enforcedLimit = (this.gen.get('daily-limit-raised')?.limitDollars ?? RULES.dailyTransferLimitCents / 100) * 100;
    if (usedToday + amountCents > enforcedLimit) {
      const left = RULES.dailyTransferLimitCents - usedToday;
      throw new BankError(422, `Daily transfer limit is ${formatCents(RULES.dailyTransferLimitCents)}. You can transfer ${formatCents(left)} more today.`, 'amount');
    }

    const id = this.nextId('trf_');
    const note = truncateChars(String(memo ?? ''), this.gen.get('memo-truncated')?.maxChars ?? RULES.maxMemoLength);
    from.balanceCents -= amountCents;
    to.balanceCents += amountCents;
    const transfer = {
      id,
      reference: `LL-${id.slice(4)}`,
      owner: customer.username,
      fromAccountId: from.id,
      toAccountId: to.id,
      amountCents,
      memo: note,
      createdAt: this.nowFor(customer.username).toISOString(),
    };
    this.transfers.set(id, transfer);
    this.post(from.id, -amountCents, `Transfer to ${to.name}${note ? `: ${note}` : ''}`, id);
    this.post(to.id, amountCents, `Transfer from ${from.name}${note ? `: ${note}` : ''}`, id);

    const result = { transfer, balances: { [from.id]: from.balanceCents, [to.id]: to.balanceCents } };
    if (idemKey) this.idempotency.set(idemKey, { fingerprint, result });
    return { ...result, replayed: false };
  }

  /** Sum of every balance. Internal transfers must never change it. */
  totalHoldingsCents() {
    let total = 0;
    for (const a of this.accounts.values()) total += a.balanceCents;
    return total;
  }

  /** Each account's balance must equal the sum of its ledger entries. */
  ledgerMismatches() {
    const sums = new Map();
    for (const t of this.transactions) sums.set(t.accountId, (sums.get(t.accountId) ?? 0) + t.amountCents);
    return [...this.accounts.values()]
      .filter((a) => (sums.get(a.id) ?? 0) !== a.balanceCents)
      .map((a) => a.id);
  }
}

module.exports = { Bank, BankError, RULES, parseAmountToCents, formatCents, truncateChars };
