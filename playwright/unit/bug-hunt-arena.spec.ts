// Bug Hunt arena, the planter side: run-time planted bugs (GENERATED_BUGS), the operator
// catalog and its oracles, and the planter's policies. The hunter side is in
// playwright/bank/bug-hunt-arena.spec.ts.
import { test, expect } from '@playwright/test';
import { spawnSync } from 'child_process';
import path from 'path';
/* eslint-disable @typescript-eslint/no-require-imports */
const { parseGeneratedBugs, GENERATED_OPS, OPS } = require('../../lib/demo-bank/generated-bugs');
const { OPERATORS, BY_OP, manifestEntry } = require('../../lib/bug-hunt/arena/operators');
const { Planter } = require('../../lib/bug-hunt/arena/planter');
const { simulatePlanter, validateMutant } = require('../../lib/bug-hunt/arena/arena');
const { startTarget } = require('../../lib/bug-hunt/target');
const { BankClient } = require('../../lib/bug-hunt/http-client');
/* eslint-enable @typescript-eslint/no-require-imports */

type Mutant = { id: string; op: string; params: Record<string, unknown> };

test.describe('GENERATED_BUGS parsing', { tag: '@R38' }, () => {
  test('empty means nothing planted', () => {
    for (const v of [undefined, '', '  ']) expect(parseGeneratedBugs(v).size).toBe(0);
  });

  test('anything unknown, malformed or out of range is an error, never a silent no-op', () => {
    const bad = [
      ['not json', /JSON array/],
      ['{"op":"x"}', /JSON array/],
      ['[{"id":"FG-AAAA","op":"no-such-op","params":{}}]', /unknown operator/],
      ['[{"id":"FG-AAAA","op":"lockout-threshold","params":{"threshold":3}}]', /threshold must be a whole number from 4 to 20/],
      ['[{"id":"FG-AAAA","op":"lockout-threshold","params":{"threshold":5,"extra":1}}]', /no parameter/],
      ['[{"id":"FG-AAAA","op":"enumeration-status","params":{"status":500}}]', /status must be one of/],
      ['[{"id":"bad","op":"zero-amount-accepted","params":{}}]', /bad id/],
      ['[{"id":"FG-AAAA","op":"zero-amount-accepted","params":{}},{"id":"FG-BBBB","op":"zero-amount-accepted","params":{}}]', /planted twice/],
    ];
    for (const [value, error] of bad) expect(() => parseGeneratedBugs(value), String(value)).toThrow(error as RegExp);
  });

  test('the server refuses to start with a bad GENERATED_BUGS', () => {
    const r = spawnSync(process.execPath, ['server.js'], {
      cwd: path.join(__dirname, '..', '..'),
      encoding: 'utf8',
      timeout: 15_000,
      env: { ...process.env, PORT: '0', DATABASE_URL: '', GENERATED_BUGS: '[{"id":"FG-AAAA","op":"no-such-op","params":{}}]' },
    });
    expect(r.status).not.toBe(0);
    expect(r.stderr).toContain('GENERATED_BUGS: unknown operator no-such-op');
  });
});

test.describe('Arena operator catalog', { tag: '@R38' }, () => {
  test('the catalog and the bank agree on the operators, and every variant is a valid plant', () => {
    expect(OPERATORS.map((o: { op: string }) => o.op).sort()).toEqual([...GENERATED_OPS].sort());
    for (const o of OPERATORS) {
      expect(Object.keys(OPS[o.op]).sort(), o.op).toEqual(Object.keys(o.params[0]).sort());
      for (const p of o.params) expect(() => parseGeneratedBugs(JSON.stringify([{ id: 'FG-AAAA', op: o.op, params: p }])), `${o.op} ${JSON.stringify(p)}`).not.toThrow();
    }
  });

  test('every variant is live: its oracle sees it with the bug on and not with it off', async () => {
    test.setTimeout(60_000);
    let n = 0;
    for (const o of OPERATORS) {
      for (const params of o.params) {
        expect(await validateMutant({ id: 'FG-TEST', op: o.op, params }), `${o.op} ${JSON.stringify(params)}`).toEqual({ live: true, present: true, absent: true });
        n++;
      }
    }
    expect(n).toBeGreaterThanOrEqual(26);
  });

  test('ground-truth entries are scorable: keywords, a category the agent can file, an opaque id', () => {
    for (const o of OPERATORS) {
      const e = manifestEntry({ id: 'FG-AB12CD', op: o.op, params: o.params[0] });
      expect(e.id).toBe('FG-AB12CD');
      expect(['auth', 'money', 'validation']).toContain(e.category);
      expect(e.keywords.length).toBeGreaterThanOrEqual(4);
      expect(e.title.length).toBeGreaterThan(10);
    }
  });

  test('a planted bug is reachable through the real server, and a 404 on its old path is not the bug', async () => {
    const target = await startTarget({ bugProfile: 'off', generated: [{ id: 'FG-AAAA', op: 'session-survives-logout', params: {} }] });
    try {
      expect(await BY_OP['session-survives-logout'].oracle(target.url, {})).toBe(true);
      // The results API is not served by an agent target (it would name the planted bugs).
      expect((await new BankClient(target.url).call('GET', '/api/bug-hunt/runs')).status).toBe(404);
    } finally {
      await target.stop();
    }
  });
});

test.describe('Arena planter', { tag: '@R38' }, () => {
  const clash = (a: Mutant, b: Mutant) => a.op === b.op || BY_OP[a.op].conflicts.includes(b.op) || BY_OP[b.op].conflicts.includes(a.op);

  test('never plants the same operator twice or two that conflict in one round; ids are opaque and unique', async () => {
    for (const policy of ['adaptive', 'random']) {
      const p = new Planter({ policy, seed: 3 });
      const ids = new Set<string>();
      for (let r = 0; r < 40; r++) {
        const plants: Mutant[] = await p.propose(4);
        expect(plants).toHaveLength(4);
        for (let i = 0; i < plants.length; i++) for (let j = i + 1; j < plants.length; j++) expect(clash(plants[i], plants[j])).toBe(false);
        for (const m of plants) {
          expect(m.id).toMatch(/^FG-[A-Z2-9]{6}$/);
          expect(ids.has(m.id)).toBe(false);
          ids.add(m.id);
          expect(BY_OP[m.op].params.map((x: unknown) => JSON.stringify(x))).toContain(JSON.stringify(m.params));
        }
        p.update(plants.map((m) => ({ op: m.op, params: m.params, caught: r % 2 === 0 })));
      }
    }
  });

  test('is deterministic for a seed', async () => {
    const a = new Planter({ seed: 9 });
    const b = new Planter({ seed: 9 });
    expect(await a.propose(3)).toEqual(await b.propose(3));
  });

  test('prefers parameter values the hunter has not caught yet', async () => {
    const p = new Planter({ seed: 1 });
    for (const threshold of [4, 5, 6]) p.update([{ op: 'lockout-threshold', params: { threshold }, caught: true }]);
    for (let i = 0; i < 20; i++) expect(p.chooseParams('lockout-threshold')).toEqual({ threshold: 10 });
  });

  test('learns: against a simulated hunter, adaptive planting escapes far more often than random', async () => {
    // Simulated hunter: catches auth bugs 90% of the time, money 50%, validation 10%.
    const catchProb = Object.fromEntries(OPERATORS.map((o: { op: string; category: string }) => [o.op, ({ auth: 0.9, money: 0.5, validation: 0.1 } as Record<string, number>)[o.category]]));
    const r = await simulatePlanter({ catchProb, rounds: 30, seeds: 20 });
    // Random planting escapes ~43% (the catalog average); a learner should clear it decisively.
    expect(r.random.p).toBeGreaterThan(0.38);
    expect(r.random.p).toBeLessThan(0.48);
    expect(r.adaptive.lo).toBeGreaterThan(r.random.hi + 0.15);
  });

  test('claude policy: valid picks are used, invalid ones are replaced and noted, spend is counted', async () => {
    const answer = {
      picks: [
        { op: 'zero-amount-accepted', params: {} },
        { op: 'no-such-op', params: {} },
        { op: 'memo-truncated', params: { maxChars: 7 } },
        { op: 'unicode-minus', params: { codePoint: 'FF0D' } },
      ],
      why: 'validation bugs escaped so far',
    };
    const calls: { messages: { content: string }[] }[] = [];
    const client = { messages: { create: async (req: { messages: { content: string }[] }) => (calls.push(req), { content: [{ type: 'text', text: `Here: ${JSON.stringify(answer)}` }], usage: { input_tokens: 1000, output_tokens: 100 } }) } };
    const p = new Planter({ policy: 'claude', client, model: 'haiku', seed: 1 });
    const plants: Mutant[] = await p.propose(3);
    expect(plants.slice(0, 2).map((m) => m.op)).toEqual(['zero-amount-accepted', 'unicode-minus']);
    expect(plants).toHaveLength(3); // the third comes from the adaptive policy
    expect(p.notes.filter((n: string) => n.includes('rejected'))).toHaveLength(2);
    expect(p.costUsd).toBeCloseTo((1000 * 0.1 + 100 * 0.5) / 1e6, 12);
    expect(calls[0].messages[0].content).toContain('"op":"overdraft-margin"');

    const broken = new Planter({ policy: 'claude', seed: 1, client: { messages: { create: async () => ({ content: [{ type: 'text', text: 'no idea' }], usage: {} }) } } });
    expect(await broken.propose(3)).toHaveLength(3);
    expect(broken.notes[0]).toMatch(/not JSON/);
  });
});
