// Builds Ask Ledger from the environment.
//
//   ASK_LEDGER_MODEL   haiku | sonnet | opus | mock | a full model id.
//                      Default: haiku when ANTHROPIC_API_KEY is set, otherwise mock (offline).
//   ANTHROPIC_API_KEY  read by the Anthropic SDK; never logged, never sent to the browser.
//   ASK_LEDGER_MAX_USD most this server process may spend on chat replies (default 1.00).
const { AskLedger } = require('./chatbot');
const { MockModel } = require('./mock-model');
const { resolveModel } = require('../llm/pricing');

function createAskLedger({ bank, bugs, env = process.env, client } = {}) {
  const hasKey = Boolean(env.ANTHROPIC_API_KEY);
  const model = resolveModel(env.ASK_LEDGER_MODEL || (hasKey ? 'haiku' : 'mock'));
  const budgetUsd = Number(env.ASK_LEDGER_MAX_USD) > 0 ? Number(env.ASK_LEDGER_MAX_USD) : 1;
  if (!client) {
    if (model.id === 'mock') {
      client = new MockModel();
    } else if (!hasKey) {
      return null; // a real model was asked for but there is no key: the chat answers 503
    } else {
      const { default: Anthropic } = require('@anthropic-ai/sdk');
      client = new Anthropic();
    }
  }
  const bot = new AskLedger({ client, model: model.id, bank, bugs, budgetUsd });
  bot.offline = model.id === 'mock';
  return bot;
}

module.exports = { createAskLedger };
