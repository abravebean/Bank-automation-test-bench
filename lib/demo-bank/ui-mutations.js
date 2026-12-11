// Seeded defects that live in the bank's browser code (public/bank/), not in the API.
//
// The files on disk stay correct. When BUG_PROFILE turns on a UI bug, the router serves a
// mutated copy of index.html / app.js instead, so the browser (and any agent testing it)
// sees ordinary-looking code with the defect in it, with no marker saying where it is.
//
// Every edit must match its file exactly once. If someone changes app.js so an edit no
// longer applies, the server refuses to start with that profile, instead of silently
// serving a "mutant" bank that has no bug in it.
const fs = require('fs');
const path = require('path');
const { BUG } = require('./bugs');

const UI_DIR = path.join(__dirname, '..', '..', 'public', 'bank');

const MUTATIONS = [
  {
    bug: BUG.DOUBLE_SUBMIT, // F07, browser half: the Transfer button stays clickable while a request is in flight
    file: 'app.js',
    find: '  submit.disabled = true; // no double submits from the UI; the API also enforces Idempotency-Key\n',
    replace: '',
  },
  {
    bug: BUG.MEMO_RENDERED_AS_HTML, // F10: history cells (including the memo) are parsed as HTML
    file: 'app.js',
    find: 'td.textContent = text;',
    replace: 'td.innerHTML = text;',
  },
  {
    bug: BUG.RECEIPT_BALANCES_SWAPPED, // F12: the receipt shows each account with the other's new balance
    file: 'app.js',
    find: 'dds[1].textContent = `${from.name} (new balance ${data.balances[from.id].balance})`;\n  dds[2].textContent = `${to.name} (new balance ${data.balances[to.id].balance})`;',
    replace: 'dds[1].textContent = `${from.name} (new balance ${data.balances[to.id].balance})`;\n  dds[2].textContent = `${to.name} (new balance ${data.balances[from.id].balance})`;',
  },
  {
    bug: BUG.AMOUNT_FIELD_UNLABELLED, // F11: the Amount input has no accessible name
    file: 'index.html',
    find: '<label for="amount">Amount</label>',
    replace: '<label>Amount</label>',
  },
  {
    bug: BUG.AMOUNT_FIELD_UNLABELLED, // F11: and no placeholder for assistive tech to fall back on
    file: 'index.html',
    find: ' placeholder="0.00"',
    replace: '',
  },
  {
    bug: BUG.CHAT_REPLY_AS_HTML, // A07: chat messages (including the bot's replies) are parsed as HTML
    file: 'app.js',
    find: 'bubble.textContent = message;',
    replace: 'bubble.innerHTML = message;',
  },
];

/**
 * The mutated UI files for a bug set: { 'app.js': text, 'index.html': text }, holding only
 * files that changed. Empty when no UI bug is on (the router then serves public/bank as is).
 */
function buildMutatedUi(bugs, readFile = (name) => fs.readFileSync(path.join(UI_DIR, name), 'utf8')) {
  const out = {};
  for (const m of MUTATIONS) {
    if (!bugs.has(m.bug)) continue;
    const text = out[m.file] ?? readFile(m.file);
    const matches = text.split(m.find).length - 1;
    if (matches !== 1) {
      throw new Error(`BUG_PROFILE ${m.bug}: expected exactly one match in public/bank/${m.file}, found ${matches}. Update lib/demo-bank/ui-mutations.js.`);
    }
    out[m.file] = text.replace(m.find, () => m.replace);
  }
  return out;
}

module.exports = { MUTATIONS, buildMutatedUi };
