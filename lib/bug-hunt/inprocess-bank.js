// A throwaway in-process Ledgerline (bank + offline chatbot) on a free localhost port, with its
// own state. Used where a full server process per check would be slow: arena oracles validate
// every planted bug twice (on and off). Hunters always get a real server (target.js).
const express = require('express');
const { createBankRouter } = require('../demo-bank/router');
const { parseBugProfile } = require('../demo-bank/bugs');
const { generatedSet } = require('../demo-bank/generated-bugs');
const { Bank } = require('../demo-bank/bank');
const { createAskLedger } = require('../ask-ledger');

/** @returns {Promise<{ url: string, close: () => Promise<void> }>} url ends in /bank/ */
async function startInProcessBank({ bugProfile = 'off', generated = [] } = {}) {
  const bugs = parseBugProfile(bugProfile);
  const gen = generatedSet(generated);
  const bank = new Bank({ bugs, generated: gen });
  const askLedger = createAskLedger({ bank, bugs, env: { ASK_LEDGER_MODEL: 'mock' } });
  const app = express();
  app.use('/bank', createBankRouter({ testHooks: false, bugs, generated: gen, bank, askLedger }));
  const server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  return {
    url: `http://127.0.0.1:${server.address().port}/bank/`,
    close: () => new Promise((resolve) => server.close(() => resolve())),
  };
}

module.exports = { startInProcessBank };
