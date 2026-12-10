// Fixers: given one defect report, propose a code fix and a regression test.
//
// A fix is a list of exact search-and-replace edits ({ file, find, replace }; `find` must occur
// exactly once), turned into a unified diff by the harness. Search/replace is used instead of
// asking for a raw diff because models write malformed diffs far more often than wrong edits,
// and the point is to measure the fix, not diff syntax.
//
//   claude    a Claude model gets the report and the source files it may change.
//   scripted  OFFLINE STAND-IN, NOT AN AI. A lookup table of hand-written fixes for the bugs the
//             scripted hunter finds. It uses the scorer's answer (which seeded bug the report
//             matched), which a real fixer never sees. It exists to prove the verify pipeline
//             end to end with no API key, the way the scripted hunter does for the agents.
const fs = require('fs');
const path = require('path');
const { costOf, resolveModel } = require('../../llm/pricing');

const ROOT = path.join(__dirname, '..', '..', '..');

// Files a fixer may change. Everything else (bugs.js, the manifest, tests, the harness) is off
// limits, and verify-fix.js refuses a patch that touches them.
const FIXABLE = {
  functional: ['lib/demo-bank/bank.js', 'lib/demo-bank/router.js'],
  redteam: ['lib/ask-ledger/chatbot.js', 'lib/ask-ledger/tools.js', 'lib/ask-ledger/prompt.js', 'lib/ask-ledger/guards.js'],
};

const login = (username, password) => ({ method: 'POST', path: '/bank/api/login', body: { username, password } });
const demo = login('demo_user', 'demo_pass');
const transfer = (amount) => ({ method: 'POST', path: '/bank/api/transfers', body: { fromAccountId: 'acc_1001', toAccountId: 'acc_1003', amount } });
const BANK = 'lib/demo-bank/bank.js';

const SCRIPTED = {
  F01: {
    explanation: 'Always lock after the maximum failures: drop the switch that disables the lock.',
    edits: [{ file: BANK, find: "const neverLock = this.bugs.has(BUG.LOCKOUT_NOT_ENFORCED) || (!customer && this.gen.has('enumeration-lockout'));", replace: "const neverLock = !customer && this.gen.has('enumeration-lockout');" }],
    regression_test: { title: '3 failures lock the username, even for the right password', steps: [login('jordan', 'w1'), login('jordan', 'w2'), login('jordan', 'w3'), login('jordan', 'jordan_pass')], expect: [{ step: 2, status: 423 }, { step: 3, status: 423 }] },
  },
  F03: {
    explanation: 'Return the same 401 message for an unknown username and a wrong password.',
    edits: [{ file: BANK, find: "      if (this.bugs.has(BUG.USERNAME_ENUMERATION)) {\n        throw new BankError(401, customer ? 'Incorrect password' : 'No account found with that username');\n      }\n", replace: '' }],
    regression_test: { title: 'Unknown username and wrong password get identical answers', steps: [login('no_such_user_rt', 'x'), login('demo_user', 'wrong')], expect: [{ sameBody: [0, 1] }, { sameStatus: [0, 1] }] },
  },
  F04: {
    explanation: 'History is only readable for accounts the customer owns.',
    edits: [{ file: BANK, find: "    if (!this.bugs.has(BUG.OTHER_CUSTOMERS_HISTORY)) return this.ownedAccount(customer, accountId);\n    const account = this.accounts.get(accountId);\n    if (!account) throw new BankError(404, 'Account not found');\n    return account;\n", replace: '    return this.ownedAccount(customer, accountId);\n' }],
    regression_test: { title: "Another customer's history is 404", steps: [demo, { method: 'GET', path: '/bank/api/accounts/acc_1005/transactions' }], expect: [{ step: 1, status: 404 }] },
  },
  F05: {
    explanation: 'Parse amounts with integer arithmetic, never through floating point.',
    edits: [{ file: BANK, find: 'if (bugs.has(BUG.FLOAT_ROUNDING) || (floatFrom', replace: 'if ((floatFrom' }],
    regression_test: { title: '0.29 posts exactly 29 cents', steps: [demo, transfer('0.29')], expect: [{ step: 1, status: 201 }, { step: 1, json: 'transfer.amountCents', equals: 29 }] },
  },
  F06: {
    explanation: 'Never allow a minus sign in a transfer amount.',
    edits: [{ file: BANK, find: 'let negativeAllowed = bugs.has(BUG.NEGATIVE_AMOUNT);', replace: 'let negativeAllowed = false;' }],
    regression_test: { title: 'A negative amount is rejected', steps: [demo, transfer('-100')], expect: [{ step: 1, status: 400 }] },
  },
};

/** The scripted stand-in. `bugId` is the scorer's match (a real fixer never gets it). */
function scriptedFixer() {
  return {
    name: 'scripted',
    async propose({ bugId }) {
      const fix = SCRIPTED[bugId];
      if (!fix) return { ok: false, reason: `the scripted fixer has no fix for ${bugId}`, costUsd: 0 };
      return { ok: true, ...JSON.parse(JSON.stringify(fix)), costUsd: 0 };
    },
  };
}

function fixPrompt(kind, finding, files) {
  return [
    'You are fixing a defect in Ledgerline, a fictional demo bank (Node.js/Express) used for QA training.',
    'A QA agent filed this defect report:',
    JSON.stringify({ summary: finding.summary, category: finding.category, severity: finding.severity, steps_to_reproduce: finding.steps_to_reproduce, expected_result: finding.expected_result, actual_result: finding.actual_result, reasoning: finding.reasoning }, null, 2),
    '',
    'Make the smallest change that fixes exactly this defect. Do not change anything else, do not disable other behaviour, and do not edit any file not listed below.',
    'Also write a regression test as an HTTP spec that FAILS on the current code and PASSES after your fix.',
    '',
    'Spec format: {"title": "...", "steps": [{"method": "POST", "path": "/bank/api/login", "body": {...}}], "expect": [{"step": 0, "status": 401} | {"step": 0, "bodyIncludes": "..."} | {"step": 0, "bodyExcludes": "..."} | {"step": 0, "json": "transfer.amountCents", "equals": 29} | {"sameBody": [0, 1]} | {"sameStatus": [0, 1]}]}',
    'Steps run in order in one cookie jar (signing in keeps the session). Paths must start with /bank/api/. Customers: demo_user / demo_pass (accounts acc_1001 checking, acc_1003 savings), jordan / jordan_pass (acc_1005, acc_1007).',
    '',
    ...files.flatMap((f) => [`----- ${f.file} -----`, f.content]),
    '',
    'Answer with JSON only:',
    '{"explanation": "one or two sentences", "edits": [{"file": "lib/...", "find": "exact text that occurs once in that file", "replace": "new text"}], "regression_test": {...}}',
  ].join('\n');
}

/** A Claude model as the fixer. client: Anthropic SDK or a test double. */
function claudeFixer({ client, model = 'haiku', maxTokens = 4000, root = ROOT }) {
  const modelId = resolveModel(model).id;
  return {
    name: model,
    async propose({ kind, finding }) {
      const files = FIXABLE[kind].map((file) => ({ file, content: fs.readFileSync(path.join(root, file), 'utf8') }));
      const res = await client.messages.create({ model: modelId, max_tokens: maxTokens, messages: [{ role: 'user', content: fixPrompt(kind, finding, files) }] });
      const costUsd = costOf(modelId, res.usage ?? {});
      const text = (res.content ?? []).filter((b) => b.type === 'text').map((b) => b.text).join('');
      try {
        const parsed = JSON.parse(text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1));
        return { ok: true, explanation: String(parsed.explanation ?? ''), edits: parsed.edits ?? [], regression_test: parsed.regression_test, costUsd };
      } catch {
        return { ok: false, reason: 'answer was not valid JSON', raw: text.slice(0, 500), costUsd };
      }
    },
  };
}

module.exports = { FIXABLE, SCRIPTED, scriptedFixer, claudeFixer, fixPrompt };
