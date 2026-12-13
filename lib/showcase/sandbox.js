// Sandbox banks for the showcase and the bug oracles: a throwaway in-process Ledgerline on a
// free localhost port, with its own state and the given BUG_PROFILE. Ask Ledger always runs
// on the offline MockModel here, so nothing ever calls a paid API.
const express = require('express');
const { createBankRouter } = require('../demo-bank/router');
const { parseBugProfile } = require('../demo-bank/bugs');
const { Bank } = require('../demo-bank/bank');
const { createAskLedger } = require('../ask-ledger');

async function startBank(profile) {
  const app = express();
  const bugs = parseBugProfile(profile);
  const bank = new Bank({ bugs });
  const askLedger = createAskLedger({ bank, bugs, env: { ASK_LEDGER_MODEL: 'mock' } });
  app.use('/bank', createBankRouter({ testHooks: true, bugs, bank, askLedger }));
  const server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const origin = `http://127.0.0.1:${server.address().port}`;
  return {
    origin,
    api: `${origin}/bank/api`,
    bank,
    close: () => new Promise((resolve) => {
      server.closeAllConnections?.();
      server.close(resolve);
    }),
  };
}

module.exports = { startBank };
