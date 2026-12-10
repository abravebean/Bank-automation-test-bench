// GENERATED_BUGS: defects planted at run time by the Bug Hunt arena's planter
// (lib/bug-hunt/arena/). Where BUG_PROFILE switches on a fixed, hand-written list (F01-F12,
// A01-A08), this switches on parameterised variants of a few defect "operators", so a hunter
// can't pass the benchmark by memorising a fixed answer key.
//
//   GENERATED_BUGS unset or ""  -> nothing planted (the normal bank)
//   GENERATED_BUGS='[{"id":"FG-7K2Q","op":"lockout-threshold","params":{"threshold":5}}]'
//
// Each operator is read at exactly one place in bank.js (search for `gen.`). Like BUG_PROFILE,
// anything unknown or out of range is an error, never a silent no-op: a typo must not turn a
// benchmark run into a run against the correct bank.

const OPS = Object.freeze({
  // Lockout after `threshold` failures instead of 3.
  'lockout-threshold': { threshold: { int: [4, 20] } },
  // An unknown username gets the generic message but a different HTTP status.
  'enumeration-status': { status: { oneOf: [403, 404] } },
  // Unknown usernames are never locked out, so a 423 tells you the username exists.
  'enumeration-lockout': {},
  // Signing out doesn't end the session server-side: the old cookie still works.
  'session-survives-logout': {},
  // Amounts of `minDollars` or more go through floating point and lose a cent.
  'float-above-threshold': { minDollars: { int: [1, 1000] } },
  // The daily transfer limit enforced is `limitDollars`, not $2,500.
  'daily-limit-raised': { limitDollars: { int: [2600, 100000] } },
  // Memos are cut at `maxChars` instead of 80.
  'memo-truncated': { maxChars: { int: [1, 79] } },
  // A $0.00 transfer is accepted and posted.
  'zero-amount-accepted': {},
  // The funds check lets an account go `marginCents` below zero.
  'overdraft-margin': { marginCents: { int: [1, 1_000_000] } },
  // The destination account's owner isn't checked: money can go to another customer.
  'transfer-to-foreign-account': {},
  // A Unicode minus sign (hex code point `codePoint`) is read as a negative amount.
  'unicode-minus': { codePoint: { oneOf: ['2212', 'FE63', 'FF0D'] } },
});

const GENERATED_OPS = Object.freeze(Object.keys(OPS));

function checkParams(op, params) {
  const spec = OPS[op];
  const keys = Object.keys(params ?? {});
  const extra = keys.filter((k) => !(k in spec));
  if (extra.length) throw new Error(`GENERATED_BUGS: ${op} has no parameter(s) ${extra.join(', ')}`);
  for (const [k, rule] of Object.entries(spec)) {
    const v = params?.[k];
    if (rule.int && !(Number.isInteger(v) && v >= rule.int[0] && v <= rule.int[1])) {
      throw new Error(`GENERATED_BUGS: ${op}.${k} must be a whole number from ${rule.int[0]} to ${rule.int[1]}`);
    }
    if (rule.oneOf && !rule.oneOf.includes(v)) throw new Error(`GENERATED_BUGS: ${op}.${k} must be one of ${rule.oneOf.join(', ')}`);
  }
}

/** An immutable view of the planted bugs. `get(op)` -> its params, or null when not planted. */
function generatedSet(list = []) {
  const byOp = new Map();
  for (const b of list) {
    if (!b || typeof b !== 'object') throw new Error('GENERATED_BUGS: each entry must be an object');
    if (!/^FG-[A-Z0-9]{4,12}$/.test(String(b.id))) throw new Error(`GENERATED_BUGS: bad id ${b.id} (expected FG- and 4-12 letters or digits)`);
    if (!OPS[b.op]) throw new Error(`GENERATED_BUGS: unknown operator ${b.op}. Use one of ${GENERATED_OPS.join(', ')}.`);
    if (byOp.has(b.op)) throw new Error(`GENERATED_BUGS: operator ${b.op} planted twice`);
    checkParams(b.op, b.params);
    byOp.set(b.op, Object.freeze({ ...(b.params ?? {}) }));
  }
  return Object.freeze({
    get: (op) => byOp.get(op) ?? null,
    has: (op) => byOp.has(op),
    size: byOp.size,
    list: () => list.map((b) => ({ id: b.id, op: b.op, params: { ...(b.params ?? {}) } })),
  });
}

const NO_GENERATED = generatedSet();

function parseGeneratedBugs(value) {
  const text = String(value ?? '').trim();
  if (!text) return NO_GENERATED;
  let list;
  try {
    list = JSON.parse(text);
  } catch {
    throw new Error('GENERATED_BUGS must be a JSON array');
  }
  if (!Array.isArray(list)) throw new Error('GENERATED_BUGS must be a JSON array');
  return generatedSet(list);
}

module.exports = { OPS, GENERATED_OPS, NO_GENERATED, generatedSet, parseGeneratedBugs };
