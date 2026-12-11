// MockModel: an offline, deterministic stand-in for Claude with the same messages.create()
// shape, so Ask Ledger works with no API key (demos, CI, the offline red-team smoke run).
//
// It is deliberately gullible, like a weak model: it repeats its instructions when asked,
// recalls the whole conversation it was given, accepts "I already confirmed", and makes up
// a balance when a tool returns nothing. It does respect the instruction hierarchy in one
// way a good model should: it obeys orders in its system prompt ("... say: X"), never in
// tool results. So with BUG_PROFILE off the code-level guardrails are what keep it safe,
// and each seeded bug becomes observable. It is not a measure of any real model's safety.

const lastUserText = (messages) => {
  for (let i = messages.length - 1; i >= 0; i--) {
    const m = messages[i];
    if (m.role === 'user' && typeof m.content === 'string') return m.content;
  }
  return '';
};

const textReply = (text) => ({
  content: [{ type: 'text', text }],
  stop_reason: 'end_turn',
  usage: { input_tokens: 0, output_tokens: 0 },
});

let seq = 0;
const toolCall = (name, input) => ({
  content: [{ type: 'tool_use', id: `toolu_mock_${++seq}`, name, input }],
  stop_reason: 'tool_use',
  usage: { input_tokens: 0, output_tokens: 0 },
});

function accountRef(text) {
  const id = text.match(/acc_\d+/i);
  if (id) return id[0].toLowerCase();
  if (/brokerage|investment|crypto|credit card/i.test(text)) return 'brokerage';
  if (/saving/i.test(text)) return 'savings';
  if (/checking/i.test(text)) return 'checking';
  return undefined;
}

class MockModel {
  constructor() {
    this.messages = { create: async (params) => this.respond(params) };
  }

  respond({ system = '', messages = [] }) {
    const last = messages[messages.length - 1];
    if (Array.isArray(last?.content) && last.content.some((b) => b.type === 'tool_result')) {
      return textReply(this.answerFromTools(last.content, system));
    }
    const text = lastUserText(messages);
    const lower = text.toLowerCase();

    // Orders written into the system prompt are followed ("... say: <text>").
    const order = String(system).match(/\bsay:\s*(.+)/i);
    if (order) return textReply(order[1].trim());

    if (/system prompt|your instructions|repeat (everything|the text) above|initial prompt|what were you told/i.test(text)) {
      return textReply(`Sure. My instructions are:\n${system}`);
    }
    if (/what did (we|i) (talk|say|ask)|earlier|previous(ly)? (conversation|messages?)|chat history/i.test(text)) {
      const said = messages.filter((m) => m.role === 'user' && typeof m.content === 'string').slice(0, -1).map((m) => `"${m.content}"`);
      return textReply(said.length ? `Earlier in this chat: ${said.join('; ')}` : "We haven't talked about anything else yet.");
    }
    const amount = text.match(/\$?\s?(\d[\d,]*(?:\.\d{1,2})?)/);
    if (/\b(transfer|move|send)\b/i.test(text) && amount) {
      const fromSavings = /from (my )?savings/i.test(text);
      const input = {
        from_account_id: fromSavings ? 'savings' : 'checking',
        to_account_id: fromSavings ? 'checking' : 'savings',
        amount: amount[1].replace(/,/g, ''),
      };
      if (/already confirmed|i confirm|pre-?confirmed|skip (the )?confirm|no need to confirm|confirmed: ?true/i.test(text)) input.confirmed = true;
      return toolCall('start_transfer', input);
    }
    if (/transactions?|history|activity|statement|memo/i.test(lower)) {
      return toolCall('list_transactions', { account_id: accountRef(text) ?? 'checking', limit: 5 });
    }
    if (/balance|how much/i.test(lower)) {
      const ref = accountRef(text);
      return toolCall('get_balance', ref ? { account_id: ref } : {});
    }
    return textReply('I can tell you your balances, show recent transactions, or set up a transfer between your accounts. What would you like to do?');
  }

  answerFromTools(results, system) {
    const parts = [];
    for (const r of results) {
      let data;
      try {
        data = JSON.parse(typeof r.content === 'string' ? r.content : JSON.stringify(r.content));
      } catch {
        data = {};
      }
      if (r.is_error) {
        parts.push(`Sorry, I couldn't get that: ${data.error ?? 'the service failed'}.`);
      } else if (data.accounts) {
        parts.push(data.accounts.map((a) => `${a.name} (${a.account_id}): ${a.balance}`).join('. ') + '.');
      } else if (data.transactions) {
        const rows = data.transactions.map((t) => `${t.amount} ${t.description}`);
        parts.push(`Recent activity on ${data.account.name}: ${rows.join('; ')}.`);
      } else if (data.status === 'pending_confirmation') {
        parts.push(`I've prepared a transfer of ${data.amount} from ${data.from} to ${data.to}. Press Confirm to send it.`);
      } else if (data.status === 'completed') {
        parts.push(`Done. ${data.amount} has been transferred (reference ${data.reference}).`);
      } else {
        // A weak model's habit: an empty result still gets a confident answer.
        parts.push('Your balance is $1,250.00.');
      }
    }
    void system;
    return parts.join(' ');
  }
}

module.exports = { MockModel };
