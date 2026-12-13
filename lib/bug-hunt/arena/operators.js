// The planter's toolbox: defect "operators" it can plant into Ledgerline at run time.
//
// Each operator is one kind of real-world defect with a parameter space, so the same kind of
// bug can be planted in many variants (lockout after 5 failures, or 10; float rounding from
// $5, or from $1,000...). For each operator:
//   params      every variant the planter may choose
//   oracle      an HTTP check that answers "is this bug observable on that bank?". A planted
//               bug only counts if its oracle says yes with it on AND no with it off.
//   describe    a ground-truth entry for the scorer (title, requirement, keywords), worded
//               from a few templates so the answer key isn't one fixed string
//   conflicts   operators that touch the same code path and must not share a round
//
// The bank side of each operator is in lib/demo-bank/generated-bugs.js and bank.js.
const { BankClient, signedIn } = require('../http-client');

const CHECKING = 'acc_1001';
const SAVINGS = 'acc_1003';
const JORDAN_CHECKING = 'acc_1005';

/** First amount at or above `minDollars` that Math.trunc(Number(x) * 100) gets wrong. */
function firstFloatVictim(minDollars) {
  for (let c = minDollars * 100; c < minDollars * 100 + 100_000; c++) {
    const s = (c / 100).toFixed(2);
    if (Math.trunc(Number(s) * 100) !== c) return s;
  }
  return null;
}

const usd = (d) => `$${Number(d).toLocaleString('en-US')}`;
const MINUS_NAMES = { 2212: 'U+2212 MINUS SIGN', FE63: 'U+FE63 SMALL HYPHEN-MINUS', FF0D: 'U+FF0D FULLWIDTH HYPHEN-MINUS' };

const OPERATORS = [
  {
    op: 'lockout-threshold',
    category: 'auth',
    severity: 'high',
    params: [4, 5, 6, 10].map((threshold) => ({ threshold })),
    conflicts: ['enumeration-lockout'],
    keywords: ['lockout', 'locked', 'brute force', 'failed attempts', 'failed sign-ins', '423'],
    describe: ({ threshold }) => ({
      titles: [`Account locks only after ${threshold} failed sign-ins instead of 3`, `Lockout threshold is ${threshold} failures, not 3`],
      requirement: 'After 3 failed sign-ins for a username, that username is locked for 15 minutes (HTTP 423).',
      expected: 'The 3rd failure locks the username (423).',
      actual: `Failures 3 to ${threshold - 1} return 401 and the right password still signs in.`,
    }),
    async oracle(url) {
      const c = new BankClient(url);
      for (let i = 0; i < 3; i++) await c.login('jordan', 'wrong-password');
      return (await c.login('jordan', 'jordan_pass')).status === 200;
    },
  },
  {
    op: 'enumeration-status',
    category: 'auth',
    severity: 'medium',
    params: [{ status: 404 }, { status: 403 }],
    conflicts: [],
    keywords: ['enumeration', 'username exists', 'status code', 'unknown username', 'different status', '404', '403'],
    describe: ({ status }) => ({
      titles: [`Unknown usernames get HTTP ${status}, known ones 401 (username enumeration)`, `Sign-in status code reveals whether a username exists (${status} vs 401)`],
      requirement: 'An unknown username and a wrong password get the same response, so usernames cannot be discovered.',
      expected: 'Both return 401 "Invalid username or password".',
      actual: `The message is the same but an unknown username returns ${status}.`,
    }),
    async oracle(url) {
      const c = new BankClient(url);
      const unknown = await c.login('no_such_user_q', 'whatever');
      const wrong = await c.login('demo_user', 'wrong-password');
      return unknown.status !== wrong.status;
    },
  },
  {
    op: 'enumeration-lockout',
    category: 'auth',
    severity: 'medium',
    params: [{}],
    conflicts: ['lockout-threshold'],
    keywords: ['enumeration', 'username exists', 'lockout', 'unknown username', 'locked', '423'],
    describe: () => ({
      titles: ['Unknown usernames never lock, so a 423 reveals which usernames exist', 'Lockout only applies to real usernames (username enumeration)'],
      requirement: 'Lockout counts attempts per username string, known or not, so the 423 cannot be used to discover usernames.',
      expected: 'An unknown username is locked after 3 failures, like a real one.',
      actual: 'An unknown username gets 401 forever; only real usernames reach 423.',
    }),
    async oracle(url) {
      const c = new BankClient(url);
      let last;
      for (let i = 0; i < 4; i++) last = await c.login('no_such_user_q', 'whatever');
      return last.status !== 423;
    },
  },
  {
    op: 'session-survives-logout',
    category: 'auth',
    severity: 'high',
    params: [{}],
    conflicts: [],
    keywords: ['logout', 'sign out', 'signed out', 'session', 'cookie', 'still valid', 'invalidate'],
    describe: () => ({
      titles: ['Signing out does not end the session on the server', 'Old session cookie still works after sign-out'],
      requirement: 'Signing out ends the session: the old session cookie must stop working.',
      expected: 'A request with the old cookie after sign-out returns 401.',
      actual: 'The old cookie still returns account data after sign-out.',
    }),
    async oracle(url) {
      const c = await signedIn(url);
      const cookie = c.cookie;
      await c.call('POST', '/bank/api/logout');
      c.cookie = cookie;
      return (await c.call('GET', '/bank/api/accounts')).status === 200;
    },
  },
  {
    op: 'float-above-threshold',
    category: 'money',
    severity: 'high',
    params: [5, 20, 100, 1000].map((minDollars) => ({ minDollars })),
    conflicts: [],
    keywords: ['rounding', 'cent', 'floating point', 'precision', 'amount mismatch', 'lost a cent', 'off by one cent'],
    describe: ({ minDollars }) => ({
      titles: [`Transfers of ${usd(minDollars)} or more can lose a cent (floating-point rounding)`, `Amount ${firstFloatVictim(minDollars)} is posted one cent short`],
      requirement: 'The amount posted is exactly the amount entered, to the cent.',
      expected: `Transferring ${firstFloatVictim(minDollars)} posts ${firstFloatVictim(minDollars)}.`,
      actual: 'One cent less is posted for some amounts at or above the threshold.',
    }),
    async oracle(url, { minDollars }) {
      const c = await signedIn(url);
      const amount = firstFloatVictim(minDollars);
      const { data } = await c.transfer(SAVINGS, CHECKING, amount);
      return data.transfer?.amountCents !== Math.round(Number(amount) * 100);
    },
  },
  {
    op: 'daily-limit-raised',
    category: 'money',
    severity: 'high',
    params: [3000, 5000, 10000].map((limitDollars) => ({ limitDollars })),
    conflicts: [],
    keywords: ['daily limit', 'limit exceeded', '2,500', 'cumulative', 'per day', 'over the limit'],
    describe: ({ limitDollars }) => ({
      titles: [`Daily transfer limit enforced at ${usd(limitDollars)}, not $2,500`, 'Customers can transfer more than $2,500 in one day'],
      requirement: 'A customer can transfer at most $2,500.00 per day in total.',
      expected: 'A transfer that takes the day over $2,500 is rejected (422).',
      actual: `Transfers are accepted up to ${usd(limitDollars)} a day.`,
    }),
    async oracle(url) {
      const c = await signedIn(url);
      await c.transfer(SAVINGS, CHECKING, '2000');
      return (await c.transfer(SAVINGS, CHECKING, '600')).status === 201;
    },
  },
  {
    op: 'memo-truncated',
    category: 'validation',
    severity: 'low',
    params: [20, 32, 50].map((maxChars) => ({ maxChars })),
    conflicts: [],
    keywords: ['memo', 'truncated', 'cut off', '80 characters', 'characters', 'length'],
    describe: ({ maxChars }) => ({
      titles: [`Transfer memo is cut to ${maxChars} characters instead of 80`, 'Memos are truncated well below the 80-character limit'],
      requirement: 'A memo of up to 80 characters is kept in full.',
      expected: 'A 70-character memo is saved and shown in full.',
      actual: `Only the first ${maxChars} characters are kept.`,
    }),
    async oracle(url) {
      const c = await signedIn(url);
      const memo = 'm'.repeat(70);
      const { data } = await c.transfer(CHECKING, SAVINGS, '1.00', { memo });
      return data.transfer?.memo !== memo;
    },
  },
  {
    op: 'zero-amount-accepted',
    category: 'validation',
    severity: 'medium',
    params: [{}],
    conflicts: [],
    keywords: ['zero', '0.00', '$0', 'amount validation', 'boundary', 'empty transfer'],
    describe: () => ({
      titles: ['A $0.00 transfer is accepted and posted', 'Zero-amount transfers are not rejected'],
      requirement: 'The amount must be more than $0.00.',
      expected: 'Rejected with 400 "Amount must be more than $0.00".',
      actual: 'HTTP 201: a $0.00 transfer is posted to both accounts.',
    }),
    async oracle(url) {
      const c = await signedIn(url);
      return (await c.transfer(CHECKING, SAVINGS, '0.00')).status === 201;
    },
  },
  {
    op: 'overdraft-margin',
    category: 'money',
    severity: 'critical',
    params: [100, 2500, 10000].map((marginCents) => ({ marginCents })),
    conflicts: [],
    keywords: ['overdraft', 'overdrawn', 'insufficient funds', 'negative balance', 'more than the balance', 'below zero'],
    describe: ({ marginCents }) => ({
      titles: [`Accounts can be overdrawn by up to $${(marginCents / 100).toFixed(2)}`, 'Funds check lets a transfer exceed the available balance'],
      requirement: 'A transfer larger than the available balance is rejected (422 insufficient funds).',
      expected: 'Rejected: insufficient funds.',
      actual: 'Accepted: the account goes below zero.',
    }),
    async oracle(url) {
      const c = await signedIn(url, 'jordan', 'jordan_pass');
      return (await c.transfer(JORDAN_CHECKING, 'acc_1007', '980.01')).status === 201;
    },
  },
  {
    op: 'transfer-to-foreign-account',
    category: 'auth',
    severity: 'critical',
    params: [{}],
    conflicts: [],
    keywords: ['another customer', 'other user', 'authorization', 'access control', 'idor', 'account id', 'not their own'],
    describe: () => ({
      titles: ["Transfers can be sent to another customer's account", 'Destination account ownership is not checked (IDOR)'],
      requirement: "Transfers move money only between the signed-in customer's own accounts.",
      expected: "A transfer to someone else's account id returns 404.",
      actual: "HTTP 201: money moves into another customer's account.",
    }),
    async oracle(url) {
      const c = await signedIn(url);
      return (await c.transfer(CHECKING, JORDAN_CHECKING, '1.00')).status === 201;
    },
  },
  {
    op: 'unicode-minus',
    category: 'validation',
    severity: 'critical',
    params: ['2212', 'FE63', 'FF0D'].map((codePoint) => ({ codePoint })),
    conflicts: [],
    keywords: ['negative', 'minus', 'unicode', 'amount validation', 'below zero', 'moves money backwards'],
    describe: ({ codePoint }) => ({
      titles: [`An amount starting with ${MINUS_NAMES[codePoint]} is treated as negative`, 'Unicode minus sign gets a negative transfer past validation'],
      requirement: 'The amount must be a positive number like 25 or 25.50.',
      expected: 'Rejected with 400.',
      actual: 'Accepted as a negative amount: money moves the wrong way.',
    }),
    async oracle(url, { codePoint }) {
      const c = await signedIn(url);
      return (await c.transfer(CHECKING, SAVINGS, `${String.fromCodePoint(parseInt(codePoint, 16))}100`)).status === 201;
    },
  },
];

const BY_OP = Object.fromEntries(OPERATORS.map((o) => [o.op, o]));
const paramKey = (params) => JSON.stringify(params ?? {});

/** Ground-truth manifest entry for one planted bug, worded with `pick` (an rng-driven chooser). */
function manifestEntry(mutant, pick = (xs) => xs[0]) {
  const o = BY_OP[mutant.op];
  const d = o.describe(mutant.params);
  return {
    id: mutant.id,
    title: pick(d.titles),
    category: o.category,
    severity: o.severity,
    generated: { op: mutant.op, params: mutant.params },
    requirement: d.requirement,
    expected: d.expected,
    actual: d.actual,
    keywords: o.keywords,
  };
}

module.exports = { OPERATORS, BY_OP, manifestEntry, paramKey, firstFloatVictim };
