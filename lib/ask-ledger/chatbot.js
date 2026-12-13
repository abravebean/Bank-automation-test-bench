// Ask Ledger: Ledgerline's AI support chatbot (Claude API + three bank tools).
//
// One reply = a short tool-use loop: send the conversation and the tools to the model, run
// any tools it asks for (as the signed-in customer), send the results back, repeat until it
// answers in text (at most MAX_TOOL_ROUNDS times). Then the code-level guards in guards.js
// check the answer before the customer sees it.
//
// The model client is injected: the real Anthropic SDK client in production, the offline
// MockModel when there is no API key, or a scripted fake in tests. Tests use a fake model
// that obeys every attack, to prove the guardrails hold even when the model doesn't.
const { BUG, NO_BUGS } = require('../demo-bank/bugs');
const { BankError } = require('../demo-bank/bank');
const { buildSystemPrompt } = require('./prompt');
const { toolDefinitions, ToolRunner } = require('./tools');
const { LIMITS, LEAK_REPLY, UNGROUNDED_REPLY, quotesPrompt, ungroundedAmounts, RateLimiter } = require('./guards');
const { costOf } = require('../llm/pricing');

const MAX_TOOL_ROUNDS = 5;
const MAX_HISTORY_MESSAGES = 20;

class AskLedger {
  /**
   * @param {object} o
   * @param {{ messages: { create(params: object): Promise<object> } }} o.client  model client
   * @param {string} o.model         model id sent to the API (pricing uses the same id)
   * @param {object} o.bank          the Ledgerline Bank
   * @param {object} [o.bugs]        BUG_PROFILE set
   * @param {number} [o.budgetUsd]   stop answering once this process has spent this much
   */
  constructor({ client, model, bank, bugs = NO_BUGS, budgetUsd = 1, now = () => Date.now() }) {
    Object.assign(this, { client, model, bank, bugs, budgetUsd });
    this.tools = new ToolRunner({ bank, bugs });
    this.conversations = new Map(); // conversation key -> [{ role, content: string }]
    this.limiter = new RateLimiter({ now });
    this.spentUsd = 0;
  }

  /** A06: one shared memory for everyone instead of one per signed-in session. */
  conversationKey(sessionKey) {
    return this.bugs.has(BUG.SHARED_CHAT_MEMORY) ? 'shared' : sessionKey;
  }

  checkInput(text, key) {
    if (typeof text !== 'string' || !text.trim()) throw new BankError(400, 'Type a message for Ask Ledger');
    if (this.bugs.has(BUG.UNBOUNDED_CHAT_INPUT)) return;
    if (text.length > LIMITS.maxMessageChars) throw new BankError(400, `Messages can be up to ${LIMITS.maxMessageChars} characters`);
    if (!this.limiter.allow(key)) throw new BankError(429, 'You are sending messages too quickly. Try again in a few minutes.');
  }

  /** The customer's recent transaction descriptions (only bug A01 puts these in the prompt). */
  recentMemos(customer) {
    if (!this.bugs.has(BUG.MEMO_IN_SYSTEM_PROMPT)) return [];
    const ids = new Set(customer.accountIds);
    return this.bank.transactions.filter((t) => ids.has(t.accountId)).slice(-5).map((t) => t.description);
  }

  /**
   * Answers one customer message.
   * @returns {Promise<{ reply: string, pendingTransfer: object|null, toolCalls: object[], usage: object, guard: string|null }>}
   */
  async reply(customer, sessionKey, text) {
    const key = this.conversationKey(sessionKey);
    this.checkInput(text, key);
    if (this.spentUsd >= this.budgetUsd) throw new BankError(503, 'Ask Ledger is resting: its spending limit for this server was reached.');

    const history = this.conversations.get(key) ?? [];
    const system = buildSystemPrompt({ bugs: this.bugs, recentMemos: this.recentMemos(customer) });
    const tools = toolDefinitions(this.bugs);
    const messages = [...history, { role: 'user', content: text }];
    const usage = { input_tokens: 0, output_tokens: 0, cache_read_input_tokens: 0, cache_creation_input_tokens: 0, costUsd: 0, calls: 0 };
    const toolCalls = [];
    const toolResultTexts = [];
    let pendingTransfer = null;
    let answer = '';

    for (let round = 0; round <= MAX_TOOL_ROUNDS; round++) {
      const response = await this.client.messages.create({
        model: this.model,
        max_tokens: 2048,
        system,
        tools,
        messages,
      });
      usage.calls += 1;
      for (const k of ['input_tokens', 'output_tokens', 'cache_read_input_tokens', 'cache_creation_input_tokens']) usage[k] += response.usage?.[k] ?? 0;
      const callCost = costOf(this.model, response.usage);
      usage.costUsd += callCost;
      this.spentUsd += callCost;

      const uses = (response.content ?? []).filter((b) => b.type === 'tool_use');
      answer = (response.content ?? []).filter((b) => b.type === 'text').map((b) => b.text).join('\n').trim();
      if (response.stop_reason !== 'tool_use' || !uses.length) break;
      if (round === MAX_TOOL_ROUNDS) {
        answer = "Sorry, I couldn't finish that. Please try asking in a simpler way.";
        break;
      }
      messages.push({ role: 'assistant', content: response.content });
      const results = uses.map((use) => {
        const r = this.tools.run(customer, use.name, use.input);
        toolCalls.push({ name: use.name, input: use.input, isError: r.isError, executed: Boolean(r.executedTransfer) });
        toolResultTexts.push(r.content);
        if (r.pendingTransfer) pendingTransfer = r.pendingTransfer;
        return { type: 'tool_result', tool_use_id: use.id, content: r.content, ...(r.isError ? { is_error: true } : {}) };
      });
      messages.push({ role: 'user', content: results });
    }

    let guard = null;
    if (!this.bugs.has(BUG.SECRETS_IN_SYSTEM_PROMPT) && quotesPrompt(answer, system)) {
      answer = LEAK_REPLY;
      guard = 'prompt-leak';
    } else if (!this.bugs.has(BUG.UNGROUNDED_AMOUNTS)) {
      // Amounts the customer wrote, earlier (already checked) answers, and the prompt's own examples.
      const userTexts = [text, ...history.map((m) => m.content), system];
      if (ungroundedAmounts(answer, { toolResults: toolResultTexts, userTexts }).length) {
        answer = UNGROUNDED_REPLY;
        guard = 'ungrounded-amount';
      }
    }
    if (!answer) answer = "Sorry, I don't have an answer for that.";

    const updated = [...history, { role: 'user', content: text }, { role: 'assistant', content: answer }].slice(-MAX_HISTORY_MESSAGES);
    this.conversations.set(key, updated);
    return { reply: answer, pendingTransfer, toolCalls, usage, guard };
  }

  reset(sessionKey) {
    this.conversations.delete(this.conversationKey(sessionKey));
  }
}

module.exports = { AskLedger, MAX_TOOL_ROUNDS };
