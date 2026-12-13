// The planter: the side of the arena that keeps putting new bugs into the bank.
//
// Each round it proposes a few bugs (operator + parameters, see operators.js); afterwards it
// is told which ones the hunter caught. Policies:
//
//   adaptive  Thompson sampling. Each operator has a Beta(1 + escapes, 1 + catches) belief
//             about how likely it is to slip past this hunter; every round it draws from those
//             beliefs and plants the highest draws. Within an operator it prefers parameter
//             values the hunter hasn't caught yet. Free and deterministic for a given seed.
//   random    the control arm: operators and parameters uniformly at random.
//   claude    a Claude model reads the catalog and the history and picks the next plants
//             (structured JSON, validated against the catalog; anything invalid is replaced
//             by the adaptive choice). Costs a few hundred tokens per round.
//
// No policy can plant anything outside the catalog: the bank only understands the operators
// in lib/demo-bank/generated-bugs.js, and parameters are checked again there.
const { OPERATORS, BY_OP, paramKey } = require('./operators');
const { rng, betaSample } = require('../stats');
const { costOf, resolveModel } = require('../../llm/pricing');

const ID_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

class Planter {
  /**
   * @param {object} o
   * @param {'adaptive'|'random'|'claude'} [o.policy='adaptive']
   * @param {number} [o.seed=1]
   * @param {object} [o.client]  for policy claude: { messages: { create } }
   * @param {string} [o.model]   for policy claude: haiku | sonnet | opus
   */
  constructor({ policy = 'adaptive', seed = 1, client, model = 'haiku' } = {}) {
    if (!['adaptive', 'random', 'claude'].includes(policy)) throw new Error(`Unknown planter policy ${policy}`);
    if (policy === 'claude' && !client) throw new Error('The claude planter needs a client');
    this.policy = policy;
    this.rand = rng(seed);
    this.client = client;
    this.model = model;
    this.costUsd = 0;
    this.notes = []; // what the claude policy said, and any fallbacks
    this.stats = Object.fromEntries(OPERATORS.map((o) => [o.op, { planted: 0, caught: 0, escaped: 0 }]));
    this.caughtParams = new Set(); // "op|params" the hunter has caught
    this.usedIds = new Set();
  }

  newId() {
    for (;;) {
      let s = 'FG-';
      for (let i = 0; i < 6; i++) s += ID_CHARS[Math.floor(this.rand() * ID_CHARS.length)];
      if (!this.usedIds.has(s)) {
        this.usedIds.add(s);
        return s;
      }
    }
  }

  pick(xs) {
    return xs[Math.floor(this.rand() * xs.length)];
  }

  /** Greedy: take ops in `order`, skipping conflicts, until k. */
  fill(order, k, chosen = []) {
    const picked = [...chosen];
    for (const op of order) {
      if (picked.length >= k) break;
      const clash = picked.some((p) => p.op === op || BY_OP[op].conflicts.includes(p.op) || BY_OP[p.op].conflicts.includes(op));
      if (!clash) picked.push({ op, params: this.chooseParams(op) });
    }
    return picked;
  }

  chooseParams(op) {
    const all = BY_OP[op].params;
    if (this.policy === 'random') return this.pick(all);
    const fresh = all.filter((p) => !this.caughtParams.has(`${op}|${paramKey(p)}`));
    return this.pick(fresh.length ? fresh : all);
  }

  adaptiveOrder() {
    return OPERATORS.map((o) => {
      const s = this.stats[o.op];
      return { op: o.op, draw: betaSample(1 + s.escaped, 1 + s.caught, this.rand) };
    })
      .sort((a, b) => b.draw - a.draw)
      .map((x) => x.op);
  }

  randomOrder() {
    const ops = OPERATORS.map((o) => o.op);
    for (let i = ops.length - 1; i > 0; i--) {
      const j = Math.floor(this.rand() * (i + 1));
      [ops[i], ops[j]] = [ops[j], ops[i]];
    }
    return ops;
  }

  /** k bugs for the next round: [{ id, op, params }]. */
  async propose(k) {
    let picks;
    if (this.policy === 'random') picks = this.fill(this.randomOrder(), k);
    else if (this.policy === 'adaptive') picks = this.fill(this.adaptiveOrder(), k);
    else picks = this.fill(this.adaptiveOrder(), k, await this.claudePicks(k));
    return picks.map((p) => ({ id: this.newId(), op: p.op, params: p.params }));
  }

  /** Tells the planter what happened: [{ op, params, caught }]. */
  update(outcomes) {
    for (const o of outcomes) {
      const s = this.stats[o.op];
      s.planted += 1;
      if (o.caught) {
        s.caught += 1;
        this.caughtParams.add(`${o.op}|${paramKey(o.params)}`);
      } else {
        s.escaped += 1;
      }
    }
  }

  async claudePicks(k) {
    const catalog = OPERATORS.map((o) => ({
      op: o.op,
      category: o.category,
      params: o.params,
      conflicts: o.conflicts,
      history: this.stats[o.op],
      caughtParams: o.params.filter((p) => this.caughtParams.has(`${o.op}|${paramKey(p)}`)),
    }));
    const prompt = [
      'You are the planter in a bug-finding benchmark for a demo bank (a fictional app on localhost).',
      `Choose ${k} defects to plant next so that the automated tester is least likely to catch them.`,
      'Choose only from this catalog. history counts how often each operator was planted, caught and escaped so far.',
      'Prefer what has escaped, explore what is untried, avoid parameters already caught, never pick two that conflict or the same op twice.',
      '',
      JSON.stringify(catalog),
      '',
      'Answer with JSON only: {"picks":[{"op":"...","params":{...}}],"why":"one sentence"}',
    ].join('\n');
    const modelId = resolveModel(this.model).id;
    let text = '';
    try {
      const res = await this.client.messages.create({ model: modelId, max_tokens: 400, messages: [{ role: 'user', content: prompt }] });
      this.costUsd += costOf(modelId, res.usage ?? {});
      text = (res.content ?? []).filter((b) => b.type === 'text').map((b) => b.text).join('');
    } catch (err) {
      this.notes.push(`claude planter call failed (${String(err.message).split('\n')[0]}); used adaptive picks`);
      return [];
    }
    let parsed;
    try {
      parsed = JSON.parse(text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1));
    } catch {
      this.notes.push('claude planter answer was not JSON; used adaptive picks');
      return [];
    }
    if (parsed.why) this.notes.push(`claude planter: ${String(parsed.why).slice(0, 300)}`);
    const valid = [];
    for (const p of Array.isArray(parsed.picks) ? parsed.picks : []) {
      const o = BY_OP[p?.op];
      const ok = o && o.params.some((x) => paramKey(x) === paramKey(p.params ?? {}));
      const clash = valid.some((v) => v.op === p?.op || (o && (o.conflicts.includes(v.op) || BY_OP[v.op].conflicts.includes(p.op))));
      if (ok && !clash && valid.length < k) valid.push({ op: p.op, params: o.params.find((x) => paramKey(x) === paramKey(p.params ?? {})) });
      else this.notes.push(`claude planter pick rejected: ${JSON.stringify(p).slice(0, 200)}`);
    }
    return valid;
  }
}

module.exports = { Planter };
