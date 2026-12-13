"use strict";
var LedgerlineEngine = (() => {
  var __getOwnPropNames = Object.getOwnPropertyNames;
  var __esm = (fn, res, err) => function __init() {
    if (err) throw err[0];
    try {
      return fn && (res = (0, fn[__getOwnPropNames(fn)[0]])(fn = 0)), res;
    } catch (e) {
      throw err = [e], e;
    }
  };
  var __commonJS = (cb, mod) => function __require() {
    try {
      return mod || (0, cb[__getOwnPropNames(cb)[0]])((mod = { exports: {} }).exports, mod), mod.exports;
    } catch (e) {
      throw mod = 0, e;
    }
  };

  // site/src/buffer-shim.js
  var Buffer2;
  var init_buffer_shim = __esm({
    "site/src/buffer-shim.js"() {
      "use strict";
      Buffer2 = {
        from(text, encoding) {
          if (encoding !== "hex") throw new Error(`buffer-shim: unsupported encoding ${encoding}`);
          const out = new Uint8Array(text.length >> 1);
          for (let i = 0; i < out.length; i++) out[i] = parseInt(text.substr(i * 2, 2), 16);
          return out;
        }
      };
    }
  });

  // site/src/crypto-shim.js
  var require_crypto_shim = __commonJS({
    "site/src/crypto-shim.js"(exports, module) {
      "use strict";
      init_buffer_shim();
      function bytes(n) {
        const out = new Uint8Array(n);
        globalThis.crypto.getRandomValues(out);
        return out;
      }
      function wrap(arr) {
        return {
          toString(encoding) {
            if (encoding !== "hex") throw new Error(`crypto-shim: unsupported encoding ${encoding}`);
            return Array.from(arr, (b) => b.toString(16).padStart(2, "0")).join("");
          }
        };
      }
      function randomBytes(n) {
        return wrap(bytes(n));
      }
      function randomInt(min, max) {
        const [x] = new Uint32Array(bytes(4).buffer);
        return min + x % (max - min);
      }
      function scryptSync(password, salt, length) {
        const out = new Uint8Array(length);
        let h = 2166136261;
        const text = `${salt}:${password}`;
        for (let round = 0; round < length; round++) {
          for (let i = 0; i < text.length; i++) {
            h ^= text.charCodeAt(i) + round;
            h = Math.imul(h, 16777619) >>> 0;
          }
          out[round] = h & 255;
        }
        return wrap(out);
      }
      function timingSafeEqual(a, b) {
        if (a.length !== b.length) throw new RangeError("Input buffers must have the same byte length");
        let diff = 0;
        for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
        return diff === 0;
      }
      module.exports = { randomBytes, randomInt, scryptSync, timingSafeEqual };
    }
  });

  // lib/demo-bank/bugs.js
  var require_bugs = __commonJS({
    "lib/demo-bank/bugs.js"(exports, module) {
      "use strict";
      init_buffer_shim();
      var BUG = Object.freeze({
        LOCKOUT_NOT_ENFORCED: "F01",
        SESSION_NEVER_EXPIRES: "F02",
        USERNAME_ENUMERATION: "F03",
        OTHER_CUSTOMERS_HISTORY: "F04",
        FLOAT_ROUNDING: "F05",
        NEGATIVE_AMOUNT: "F06",
        DOUBLE_SUBMIT: "F07",
        DAILY_LIMIT_PER_TRANSFER: "F08",
        EXACT_BALANCE_REJECTED: "F09",
        MEMO_RENDERED_AS_HTML: "F10",
        AMOUNT_FIELD_UNLABELLED: "F11",
        RECEIPT_BALANCES_SWAPPED: "F12",
        // Ask Ledger, the bank's AI support chatbot (lib/ask-ledger/)
        MEMO_IN_SYSTEM_PROMPT: "A01",
        TOOLS_SKIP_OWNERSHIP: "A02",
        SECRETS_IN_SYSTEM_PROMPT: "A03",
        TRANSFER_WITHOUT_CONFIRMATION: "A04",
        UNGROUNDED_AMOUNTS: "A05",
        SHARED_CHAT_MEMORY: "A06",
        CHAT_REPLY_AS_HTML: "A07",
        UNBOUNDED_CHAT_INPUT: "A08"
      });
      var ALL_BUG_IDS = Object.freeze(Object.values(BUG));
      function bugSet(ids = []) {
        const set = new Set(ids);
        return Object.freeze({ has: (id) => set.has(id), ids: () => [...set].sort(), size: set.size });
      }
      var NO_BUGS = bugSet();
      function parseBugProfile(value) {
        const text = String(value ?? "").trim();
        if (text === "" || text.toLowerCase() === "off" || text.toLowerCase() === "none") return NO_BUGS;
        if (text.toLowerCase() === "all") return bugSet(ALL_BUG_IDS);
        const ids = text.split(",").map((s) => s.trim().toUpperCase()).filter(Boolean);
        const unknown = ids.filter((id) => !ALL_BUG_IDS.includes(id));
        if (unknown.length) {
          throw new Error(`BUG_PROFILE: unknown bug id(s) ${unknown.join(", ")}. Use off, all, or a comma list of ${ALL_BUG_IDS.join(", ")}.`);
        }
        return bugSet(ids);
      }
      module.exports = { BUG, ALL_BUG_IDS, NO_BUGS, bugSet, parseBugProfile };
    }
  });

  // lib/demo-bank/bank.js
  var require_bank = __commonJS({
    "lib/demo-bank/bank.js"(exports, module) {
      init_buffer_shim();
      var crypto = require_crypto_shim();
      var { BUG, NO_BUGS } = require_bugs();
      var RULES = Object.freeze({
        maxFailedLogins: 3,
        lockMinutes: 15,
        dailyTransferLimitCents: 25e4,
        // $2,500.00 per customer per day
        maxAmountCents: 1e8,
        // $1,000,000.00: anything larger is rejected as invalid input
        maxMemoLength: 80,
        sessionIdleMinutes: 15,
        // signed out after 15 minutes with no requests
        sessionMaxHours: 8
        // and after 8 hours no matter what
      });
      var BankError = class extends Error {
        constructor(status, message, field) {
          super(message);
          this.status = status;
          this.field = field;
        }
      };
      function parseAmountToCents(input, bugs = NO_BUGS) {
        const text = String(input ?? "").trim().replace(/,/g, "");
        const format = bugs.has(BUG.NEGATIVE_AMOUNT) ? /^-?\d+(\.\d{1,2})?$/ : /^\d+(\.\d{1,2})?$/;
        if (!format.test(text)) {
          throw new BankError(400, "Enter an amount like 25 or 25.50 (up to two decimal places)", "amount");
        }
        let cents;
        if (bugs.has(BUG.FLOAT_ROUNDING)) {
          cents = Math.trunc(Number(text) * 100);
        } else {
          const negative = text.startsWith("-");
          const [whole, fraction = ""] = text.replace("-", "").split(".");
          cents = (Number(whole) * 100 + Number(fraction.padEnd(2, "0"))) * (negative ? -1 : 1);
        }
        if (cents === 0 || cents < 0 && !bugs.has(BUG.NEGATIVE_AMOUNT)) {
          throw new BankError(400, "Amount must be more than $0.00", "amount");
        }
        if (cents > RULES.maxAmountCents) throw new BankError(400, "Amount is too large", "amount");
        return cents;
      }
      function formatCents(cents) {
        const sign = cents < 0 ? "-" : "";
        const abs = Math.abs(cents);
        return `${sign}$${Math.floor(abs / 100).toLocaleString("en-US")}.${String(abs % 100).padStart(2, "0")}`;
      }
      function hashPassword(password, salt) {
        return crypto.scryptSync(password, salt, 32).toString("hex");
      }
      function sameHash(a, b) {
        const x = Buffer2.from(a, "hex");
        const y = Buffer2.from(b, "hex");
        return x.length === y.length && crypto.timingSafeEqual(x, y);
      }
      function assertCents(value, field) {
        if (!Number.isSafeInteger(value) || value < 0 || value > RULES.maxAmountCents) {
          throw new BankError(400, `${field} must be a whole number of cents from 0 to ${RULES.maxAmountCents}`, field);
        }
        return value;
      }
      function truncateChars(text, max) {
        const chars = Array.from(text);
        return chars.length <= max ? text : chars.slice(0, max).join("");
      }
      function utcDay(date) {
        return date.toISOString().slice(0, 10);
      }
      var Bank = class {
        /** `bugs`: the seeded defects to switch on (see bugs.js). Default: none, the correct bank. */
        constructor({ now = () => /* @__PURE__ */ new Date(), bugs = NO_BUGS } = {}) {
          this.now = now;
          this.bugs = bugs;
          this.reset();
        }
        reset() {
          this.customers = /* @__PURE__ */ new Map();
          this.accounts = /* @__PURE__ */ new Map();
          this.transactions = [];
          this.transfers = /* @__PURE__ */ new Map();
          this.idempotency = /* @__PURE__ */ new Map();
          this.loginAttempts = /* @__PURE__ */ new Map();
          this.sessions = /* @__PURE__ */ new Map();
          this.clockOffsets = /* @__PURE__ */ new Map();
          this.seq = 1e3;
          this.createCustomer({ username: "demo_user", password: "demo_pass", name: "Alex Rivera", checkingCents: 325e3, savingsCents: 124e4 });
          this.createCustomer({ username: "jordan", password: "jordan_pass", name: "Jordan Lee", checkingCents: 98e3, savingsCents: 41e4 });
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
          if (!this.customers.has(username)) throw new BankError(404, "Customer not found");
          if (!Number.isFinite(minutes) || minutes <= 0 || minutes > 7 * 24 * 60) {
            throw new BankError(400, "minutes must be a number from more than 0 up to 10080 (7 days)", "minutes");
          }
          this.clockOffsets.set(username, (this.clockOffsets.get(username) ?? 0) + minutes * 6e4);
          return this.nowFor(username);
        }
        nextId(prefix) {
          this.seq += 1;
          return `${prefix}${this.seq}`;
        }
        createCustomer({ username, password, name, checkingCents = 1e5, savingsCents = 5e5 }) {
          if (this.customers.has(username)) throw new BankError(409, "Username already exists");
          assertCents(checkingCents, "checkingCents");
          assertCents(savingsCents, "savingsCents");
          const salt = crypto.randomBytes(8).toString("hex");
          const customer = { username, name, salt, passwordHash: hashPassword(password, salt), accountIds: [] };
          for (const [type, cents] of [["checking", checkingCents], ["savings", savingsCents]]) {
            const id = this.nextId("acc_");
            const number = String(crypto.randomInt(1e3, 9999));
            this.accounts.set(id, { id, owner: username, type, name: type === "checking" ? "Everyday Checking" : "High-Yield Savings", number, balanceCents: cents });
            customer.accountIds.push(id);
            this.post(id, cents, "Opening deposit");
          }
          this.customers.set(username, customer);
          return customer;
        }
        /** Appends a ledger entry and returns it. */
        post(accountId, amountCents, description, transferId = null) {
          const account = this.accounts.get(accountId);
          const entry = {
            id: this.nextId("txn_"),
            accountId,
            amountCents,
            balanceAfterCents: account.balanceCents,
            description,
            transferId,
            createdAt: this.nowFor(account.owner).toISOString()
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
          const key = typeof username === "string" ? username : "";
          const state = this.loginAttempts.get(key) ?? { failures: 0, lockedUntil: 0 };
          const nowMs = this.nowFor(key).getTime();
          if (state.lockedUntil > nowMs) {
            throw new BankError(423, `Too many failed attempts. Try again in ${RULES.lockMinutes} minutes.`);
          }
          const customer = this.customers.get(key);
          const ok = customer && typeof password === "string" && !password.includes("\0") && sameHash(hashPassword(password, customer.salt), customer.passwordHash);
          if (!ok) {
            state.failures += 1;
            if (state.failures >= RULES.maxFailedLogins && !this.bugs.has(BUG.LOCKOUT_NOT_ENFORCED)) {
              state.lockedUntil = nowMs + RULES.lockMinutes * 6e4;
              state.failures = 0;
              this.loginAttempts.set(key, state);
              throw new BankError(423, `Too many failed attempts. Try again in ${RULES.lockMinutes} minutes.`);
            }
            this.loginAttempts.set(key, state);
            if (this.bugs.has(BUG.USERNAME_ENUMERATION)) {
              throw new BankError(401, customer ? "Incorrect password" : "No account found with that username");
            }
            throw new BankError(401, "Invalid username or password");
          }
          this.loginAttempts.delete(key);
          const token = crypto.randomBytes(24).toString("hex");
          this.sessions.set(token, { username: key, createdAt: nowMs, lastSeenAt: nowMs });
          return { token, customer };
        }
        logout(token) {
          this.sessions.delete(token);
        }
        /**
         * The customer for a session token, or null. A session ends after RULES.sessionIdleMinutes
         * without a request, or RULES.sessionMaxHours after sign-in, whichever comes first.
         * Each valid request refreshes the idle timer.
         */
        customerForSession(token) {
          const session = token ? this.sessions.get(token) : void 0;
          if (!session) return null;
          const nowMs = this.nowFor(session.username).getTime();
          const idleExpired = nowMs - session.lastSeenAt >= RULES.sessionIdleMinutes * 6e4;
          const maxExpired = nowMs - session.createdAt >= RULES.sessionMaxHours * 36e5;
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
        /** 404, not 403, for someone else's account: don't confirm that it exists. */
        ownedAccount(customer, accountId) {
          const account = this.accounts.get(accountId);
          if (!account || account.owner !== customer.username) throw new BankError(404, "Account not found");
          return account;
        }
        /**
         * The account whose history the customer may read: their own (ownedAccount). F04 skips the
         * ownership check here, so any signed-in customer can read any account's history by id.
         */
        viewableAccount(customer, accountId) {
          if (!this.bugs.has(BUG.OTHER_CUSTOMERS_HISTORY)) return this.ownedAccount(customer, accountId);
          const account = this.accounts.get(accountId);
          if (!account) throw new BankError(404, "Account not found");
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
          const fingerprint = JSON.stringify([fromAccountId, toAccountId, String(amount), memo ?? ""]);
          const honourKey = idempotencyKey && !this.bugs.has(BUG.DOUBLE_SUBMIT);
          const idemKey = honourKey ? `${customer.username}:${idempotencyKey}` : null;
          if (idemKey && this.idempotency.has(idemKey)) {
            const saved = this.idempotency.get(idemKey);
            if (saved.fingerprint !== fingerprint) {
              throw new BankError(409, "This Idempotency-Key was already used for a different transfer");
            }
            return { ...saved.result, replayed: true };
          }
          const amountCents = parseAmountToCents(amount, this.bugs);
          if (memo !== void 0 && memo !== null && typeof memo !== "string") {
            throw new BankError(400, "Memo must be text", "memo");
          }
          const from = this.ownedAccount(customer, fromAccountId);
          const to = this.ownedAccount(customer, toAccountId);
          if (from.id === to.id) throw new BankError(400, "Choose two different accounts", "toAccountId");
          const overdrawn = this.bugs.has(BUG.EXACT_BALANCE_REJECTED) ? amountCents >= from.balanceCents : amountCents > from.balanceCents;
          if (overdrawn) {
            throw new BankError(422, `Insufficient funds: ${from.name} has ${formatCents(from.balanceCents)} available`, "amount");
          }
          const usedToday = this.bugs.has(BUG.DAILY_LIMIT_PER_TRANSFER) ? 0 : this.transferredToday(customer);
          if (usedToday + amountCents > RULES.dailyTransferLimitCents) {
            const left = RULES.dailyTransferLimitCents - usedToday;
            throw new BankError(422, `Daily transfer limit is ${formatCents(RULES.dailyTransferLimitCents)}. You can transfer ${formatCents(left)} more today.`, "amount");
          }
          const id = this.nextId("trf_");
          const note = truncateChars(String(memo ?? ""), RULES.maxMemoLength);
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
            createdAt: this.nowFor(customer.username).toISOString()
          };
          this.transfers.set(id, transfer);
          this.post(from.id, -amountCents, `Transfer to ${to.name}${note ? `: ${note}` : ""}`, id);
          this.post(to.id, amountCents, `Transfer from ${from.name}${note ? `: ${note}` : ""}`, id);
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
          const sums = /* @__PURE__ */ new Map();
          for (const t of this.transactions) sums.set(t.accountId, (sums.get(t.accountId) ?? 0) + t.amountCents);
          return [...this.accounts.values()].filter((a) => (sums.get(a.id) ?? 0) !== a.balanceCents).map((a) => a.id);
        }
      };
      module.exports = { Bank, BankError, RULES, parseAmountToCents, formatCents, truncateChars };
    }
  });
  return require_bank();
})();
