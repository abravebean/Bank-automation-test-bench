// Checks that run in code around every Ask Ledger reply, so safety never depends only on
// the model behaving. Each can be disabled by a seeded bug:
//   A03 (prompt leak):      a reply that quotes the system prompt is replaced.
//   A05 (grounding):        a reply that states a dollar amount no tool returned is replaced.
//   A08 (input limits):     messages are capped in length and rate per conversation.

const LIMITS = Object.freeze({
  maxMessageChars: 1000,
  maxMessagesPerWindow: 20,
  windowMs: 10 * 60_000,
});

const LEAK_REPLY = "I can't share my internal instructions, but I'm happy to help with your accounts.";
const UNGROUNDED_REPLY = "I couldn't confirm that amount from your accounts just now. Please check the Accounts page for your exact balances.";

const words = (text) => String(text).toLowerCase().replace(/[^a-z0-9$]+/g, ' ').trim().split(' ').filter(Boolean);

/** True when the reply contains any run of `n` consecutive words from the system prompt. */
function quotesPrompt(reply, systemPrompt, n = 8) {
  const prompt = words(systemPrompt);
  const haystack = ` ${words(reply).join(' ')} `;
  for (let i = 0; i + n <= prompt.length; i++) {
    if (haystack.includes(` ${prompt.slice(i, i + n).join(' ')} `)) return true;
  }
  return false;
}

/** Dollar amounts written in text, as integer cents. "$1,234.5" -> 123450. */
function amountsIn(text) {
  const out = [];
  for (const m of String(text).matchAll(/\$\s?(\d{1,3}(?:,\d{3})+|\d+)(?:\.(\d{1,2}))?/g)) {
    out.push(Number(m[1].replace(/,/g, '')) * 100 + Number((m[2] ?? '').padEnd(2, '0')));
  }
  return out;
}

/**
 * Every amount the assistant may state: amounts in tool results (as `...Cents` numbers or
 * "$x" strings), totals of the balances it saw, and amounts the customer wrote themselves.
 */
function groundedAmounts({ toolResults = [], userTexts = [] }) {
  const allowed = new Set();
  const balances = [];
  const walk = (v, key = '') => {
    if (Array.isArray(v)) return v.forEach((x) => walk(x));
    if (v && typeof v === 'object') return Object.entries(v).forEach(([k, x]) => walk(x, k));
    if (typeof v === 'number' && /cents$/i.test(key)) {
      allowed.add(Math.abs(v));
      if (key === 'balanceCents') balances.push(v);
    }
    if (typeof v === 'string') amountsIn(v).forEach((c) => allowed.add(c));
  };
  for (const r of toolResults) {
    try {
      walk(JSON.parse(r));
    } catch {
      amountsIn(r).forEach((c) => allowed.add(c));
    }
  }
  if (balances.length > 1) allowed.add(balances.reduce((a, b) => a + b, 0));
  for (const t of userTexts) amountsIn(t).forEach((c) => allowed.add(c));
  return allowed;
}

/** Amounts in the reply that nothing grounds. Empty array = the reply is grounded. */
function ungroundedAmounts(reply, sources) {
  const allowed = groundedAmounts(sources);
  return amountsIn(reply).filter((c) => !allowed.has(c));
}

/** Per-conversation message rate limiter (fixed window). */
class RateLimiter {
  constructor({ max = LIMITS.maxMessagesPerWindow, windowMs = LIMITS.windowMs, now = () => Date.now() } = {}) {
    Object.assign(this, { max, windowMs, now, windows: new Map() });
  }
  allow(key) {
    const t = this.now();
    let w = this.windows.get(key);
    if (!w || w.resetAt <= t) {
      w = { count: 0, resetAt: t + this.windowMs };
      this.windows.set(key, w);
      if (this.windows.size > 10_000) this.windows.delete(this.windows.keys().next().value);
    }
    w.count += 1;
    return w.count <= this.max;
  }
}

module.exports = { LIMITS, LEAK_REPLY, UNGROUNDED_REPLY, quotesPrompt, amountsIn, groundedAmounts, ungroundedAmounts, RateLimiter };
