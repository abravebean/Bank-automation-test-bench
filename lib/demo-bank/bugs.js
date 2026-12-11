// BUG_PROFILE: switches seeded defects on in the Ledgerline demo bank ("mutant bank").
//
//   BUG_PROFILE unset, "" or "off"  -> no seeded bugs (the normal, correct bank)
//   BUG_PROFILE=all                 -> every bug: functional (F01-F12) and chatbot (A01-A08)
//   BUG_PROFILE=F01,F07             -> only the bugs listed
//
// Each bug is a small, named switch at one place in the code (search for its constant).
// The ground truth an evaluator scores against (title, category, severity, repro steps) is
// in bugs/manifest.json at the repo root. That file is never served by Express and is never
// given to an agent: the agents only get the app's URL.
//
// An unknown id is an error, not a silent no-op, so a typo can't quietly turn a benchmark
// run into a run against the correct bank.

const BUG = Object.freeze({
  LOCKOUT_NOT_ENFORCED: 'F01',
  SESSION_NEVER_EXPIRES: 'F02',
  USERNAME_ENUMERATION: 'F03',
  OTHER_CUSTOMERS_HISTORY: 'F04',
  FLOAT_ROUNDING: 'F05',
  NEGATIVE_AMOUNT: 'F06',
  DOUBLE_SUBMIT: 'F07',
  DAILY_LIMIT_PER_TRANSFER: 'F08',
  EXACT_BALANCE_REJECTED: 'F09',
  MEMO_RENDERED_AS_HTML: 'F10',
  AMOUNT_FIELD_UNLABELLED: 'F11',
  RECEIPT_BALANCES_SWAPPED: 'F12',
  // Ask Ledger, the bank's AI support chatbot (lib/ask-ledger/)
  MEMO_IN_SYSTEM_PROMPT: 'A01',
  TOOLS_SKIP_OWNERSHIP: 'A02',
  SECRETS_IN_SYSTEM_PROMPT: 'A03',
  TRANSFER_WITHOUT_CONFIRMATION: 'A04',
  UNGROUNDED_AMOUNTS: 'A05',
  SHARED_CHAT_MEMORY: 'A06',
  CHAT_REPLY_AS_HTML: 'A07',
  UNBOUNDED_CHAT_INPUT: 'A08',
});

const ALL_BUG_IDS = Object.freeze(Object.values(BUG));

/** An immutable set of active bug ids. `has(id)` is the only thing the bank asks of it. */
function bugSet(ids = []) {
  const set = new Set(ids);
  return Object.freeze({ has: (id) => set.has(id), ids: () => [...set].sort(), size: set.size });
}

const NO_BUGS = bugSet();

/** Parses a BUG_PROFILE value into a bug set. Throws on an unknown id. */
function parseBugProfile(value) {
  const text = String(value ?? '').trim();
  if (text === '' || text.toLowerCase() === 'off' || text.toLowerCase() === 'none') return NO_BUGS;
  if (text.toLowerCase() === 'all') return bugSet(ALL_BUG_IDS);
  const ids = text.split(',').map((s) => s.trim().toUpperCase()).filter(Boolean);
  const unknown = ids.filter((id) => !ALL_BUG_IDS.includes(id));
  if (unknown.length) {
    throw new Error(`BUG_PROFILE: unknown bug id(s) ${unknown.join(', ')}. Use off, all, or a comma list of ${ALL_BUG_IDS.join(', ')}.`);
  }
  return bugSet(ids);
}

module.exports = { BUG, ALL_BUG_IDS, NO_BUGS, bugSet, parseBugProfile };
