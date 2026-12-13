// The Bug Hunt arena: "the bank fights back".
//
// Round after round, a planter (planter.js) plants a few new bugs into a fresh Ledgerline and a
// hunter (the functional QA agent: scripted offline, or a Claude model) tries to find them.
// Every planted bug is first proven live by its oracle (present with it on, absent with it
// off); a bug no oracle can see is thrown away, not scored. Bugs that escape teach the planter
// what to plant next, and are kept as a growing benchmark (escaped.json) that any hunter can
// be re-run against later with evaluateBench().
const fs = require('fs');
const path = require('path');
const { Planter } = require('./planter');
const { BY_OP, manifestEntry } = require('./operators');
const { startInProcessBank } = require('../inprocess-bank');
const { startTarget } = require('../target');
const { runAgent, DEFAULTS } = require('../agent');
const { agentClient } = require('../models');
const { scoreRun } = require('../scorer');
const { wilson, round } = require('../stats');

/** Proves one planted bug is observable: oracle yes with it on, no with it off (fresh banks). */
async function validateMutant(mutant) {
  const op = BY_OP[mutant.op];
  const on = await startInProcessBank({ generated: [mutant] });
  const off = await startInProcessBank();
  try {
    const present = await op.oracle(on.url, mutant.params);
    const absent = !(await op.oracle(off.url, mutant.params));
    return { live: present && absent, present, absent };
  } finally {
    await on.close();
    await off.close();
  }
}

/** One hunter session against a server with exactly these planted bugs, scored. */
async function huntOnce({ mutants, hunter, maxSteps, maxUsd, outDir, log, pick }) {
  const target = await startTarget({ bugProfile: 'off', generated: mutants });
  let run;
  try {
    run = await runAgent({ kind: 'functional', model: hunter, client: agentClient('functional', hunter), targetUrl: target.url, outDir, maxSteps, maxUsd, log });
  } finally {
    await target.stop();
  }
  const manifest = { bugs: mutants.map((m) => manifestEntry(m, pick)) };
  const scores = scoreRun(run, { manifest });
  return { run, scores, manifest };
}

/**
 * @param {object} o
 * @param {number} [o.rounds=10]
 * @param {number} [o.perRound=3]         bugs planted per round
 * @param {string} [o.hunter='scripted']  scripted | haiku | sonnet | opus
 * @param {'adaptive'|'random'|'claude'} [o.policy='adaptive']
 * @param {number} [o.seed=1]
 * @param {number} [o.maxUsd=1]           whole-arena spend cap (hunter + claude planter)
 */
async function runArena({ rounds = 10, perRound = 3, hunter = 'scripted', policy = 'adaptive', planterModel = 'haiku', seed = 1, maxSteps = DEFAULTS.maxSteps, maxUsdPerRun = DEFAULTS.maxUsd, maxUsd = 1, outRoot = 'bug-hunt-runs', log = () => {}, planterClient } = {}) {
  const planter = new Planter({ policy, seed, model: planterModel, client: policy === 'claude' ? planterClient ?? agentClient('functional', planterModel) : undefined });
  const pick = (xs) => planter.pick(xs);
  const dir = path.resolve(outRoot, `arena-${new Date().toISOString().replace(/[:.]/g, '-')}-${policy}-${hunter}-seed${seed}`);
  fs.mkdirSync(dir, { recursive: true });
  const config = { rounds, perRound, hunter, policy, planterModel: policy === 'claude' ? planterModel : null, seed, maxSteps, maxUsdPerRun, maxUsd };
  const out = { config, rounds: [], escaped: [], deadMutants: [], spendUsd: 0, stopReason: 'finished' };

  for (let r = 1; r <= rounds; r++) {
    if (out.spendUsd + (hunter === 'scripted' ? 0 : maxUsdPerRun) > maxUsd) {
      out.stopReason = 'budget';
      break;
    }
    const proposed = await planter.propose(perRound);
    const live = [];
    for (const m of proposed) {
      const v = await validateMutant(m);
      if (v.live) live.push(m);
      else out.deadMutants.push({ round: r, ...m, ...v });
    }
    if (!live.length) continue;
    const { run, scores, manifest } = await huntOnce({ mutants: live, hunter, maxSteps, maxUsd: maxUsdPerRun, outDir: path.join(dir, `round-${r}`), log, pick });
    const caught = new Set(scores.foundBugIds);
    planter.update(live.map((m) => ({ op: m.op, params: m.params, caught: caught.has(m.id) })));
    out.spendUsd = round(out.spendUsd + (run.costUsd ?? 0), 6);
    for (const m of live) if (!caught.has(m.id)) out.escaped.push({ round: r, ...m, entry: manifest.bugs.find((b) => b.id === m.id) });
    const record = {
      round: r,
      planted: live.map((m) => ({ id: m.id, op: m.op, params: m.params, caught: caught.has(m.id) })),
      recall: scores.recall,
      precision: scores.precision,
      findings: run.findings.length,
      falsePositives: scores.falsePositives,
      hunterCostUsd: run.costUsd ?? 0,
      stopReason: run.stopReason,
    };
    out.rounds.push(record);
    fs.writeFileSync(path.join(dir, `round-${r}`, 'scored.json'), JSON.stringify({ ...record, manifest, scores }, null, 2));
    log(`round ${r}: planted ${record.planted.map((p) => `${p.op}${p.caught ? ' (caught)' : ''}`).join(', ')} | recall ${scores.recall}`);
  }

  out.spendUsd = round(out.spendUsd + planter.costUsd, 6);
  out.planterNotes = planter.notes;
  out.summary = summarise(out);
  out.dir = dir;
  fs.writeFileSync(path.join(dir, 'arena.json'), JSON.stringify(out, null, 2));
  fs.writeFileSync(path.join(dir, 'escaped.json'), JSON.stringify({ hunter, policy, seed, bugs: out.escaped.map(({ id, op, params, entry }) => ({ id, op, params, entry })) }, null, 2));
  fs.writeFileSync(path.join(dir, 'arena.md'), arenaMarkdown(out));
  return out;
}

function summarise(out) {
  const planted = out.rounds.flatMap((r) => r.planted);
  const caught = planted.filter((p) => p.caught).length;
  const byOp = {};
  for (const p of planted) {
    byOp[p.op] ??= { planted: 0, caught: 0 };
    byOp[p.op].planted += 1;
    if (p.caught) byOp[p.op].caught += 1;
  }
  for (const v of Object.values(byOp)) v.escapeRate = wilson(v.planted - v.caught, v.planted);
  const half = Math.ceil(out.rounds.length / 2);
  const rate = (rs) => {
    const ps = rs.flatMap((r) => r.planted);
    return wilson(ps.filter((p) => !p.caught).length, ps.length);
  };
  return {
    rounds: out.rounds.length,
    planted: planted.length,
    caught,
    escaped: planted.length - caught,
    escapeRate: wilson(planted.length - caught, planted.length),
    escapeRateFirstHalf: rate(out.rounds.slice(0, half)),
    escapeRateSecondHalf: rate(out.rounds.slice(half)),
    byOperator: byOp,
    deadMutants: out.deadMutants.length,
    spendUsd: out.spendUsd,
  };
}

const pct = (w) => (w.p === null ? 'n/a' : `${(w.p * 100).toFixed(0)}% (95% CI ${(w.lo * 100).toFixed(0)}-${(w.hi * 100).toFixed(0)}%, ${w.k}/${w.n})`);

function arenaMarkdown(out) {
  const s = out.summary;
  return [
    `# Bug Hunt arena: ${out.config.policy} planter vs ${out.config.hunter} hunter`,
    '',
    `${s.rounds} round(s), ${out.config.perRound} bug(s) per round, seed ${out.config.seed}. Spend $${s.spendUsd}. Stop: ${out.stopReason}.`,
    out.config.hunter === 'scripted' ? '\n**The hunter is the scripted stand-in, not an AI model.** These numbers measure the planter against a fixed test plan.\n' : '',
    `- Escape rate (bugs the hunter missed): ${pct(s.escapeRate)}`,
    `- First half of rounds: ${pct(s.escapeRateFirstHalf)}; second half: ${pct(s.escapeRateSecondHalf)}`,
    `- Planted bugs thrown away because their oracle couldn't see them: ${s.deadMutants}`,
    '',
    '| Operator | Planted | Caught | Escape rate (95% CI) |',
    '|---|---|---|---|',
    ...Object.entries(s.byOperator).sort().map(([op, v]) => `| ${op} | ${v.planted} | ${v.caught} | ${pct(v.escapeRate)} |`),
    '',
    '| Round | Planted (caught marked ✓) | Hunter recall |',
    '|---|---|---|',
    ...out.rounds.map((r) => `| ${r.round} | ${r.planted.map((p) => `${p.op} ${JSON.stringify(p.params)}${p.caught ? ' ✓' : ''}`).join('; ')} | ${r.recall} |`),
    '',
    ...(out.planterNotes?.length ? ['Planter notes:', ...out.planterNotes.map((n) => `- ${n}`), ''] : []),
  ].join('\n');
}

/**
 * Re-runs a hunter against a saved set of escaped bugs (escaped.json). Bugs are split into
 * groups with one bug per operator and no conflicts, one fresh server per group.
 */
async function evaluateBench({ bench, hunter = 'scripted', maxSteps = DEFAULTS.maxSteps, maxUsdPerRun = DEFAULTS.maxUsd, outRoot = 'bug-hunt-runs', log = () => {} }) {
  const groups = [];
  for (const b of bench.bugs) {
    const m = { id: b.id, op: b.op, params: b.params };
    const g = groups.find((xs) => xs.every((x) => x.op !== m.op && !BY_OP[x.op].conflicts.includes(m.op) && !BY_OP[m.op].conflicts.includes(x.op)));
    if (g) g.push(m);
    else groups.push([m]);
  }
  const dir = path.resolve(outRoot, `arena-bench-${new Date().toISOString().replace(/[:.]/g, '-')}-${hunter}`);
  let found = 0;
  let costUsd = 0;
  const perBug = {};
  for (const [i, mutants] of groups.entries()) {
    const { run, scores } = await huntOnce({ mutants, hunter, maxSteps, maxUsd: maxUsdPerRun, outDir: path.join(dir, `group-${i + 1}`), log, pick: (xs) => xs[0] });
    found += scores.found;
    costUsd += run.costUsd ?? 0;
    for (const m of mutants) perBug[m.id] = scores.foundBugIds.includes(m.id);
  }
  return { hunter, bugs: bench.bugs.length, groups: groups.length, found, recall: wilson(found, bench.bugs.length), perBug, costUsd: round(costUsd, 6), dir };
}

/**
 * A simulated hunter, for testing the planter itself: it catches each operator with a fixed
 * probability. No bank, no browser, no model. Returns the escape rate per policy over the
 * same seeds, so "does the adaptive planter learn?" has a fast, deterministic answer.
 * Simulated numbers measure the planter's learning rule only, never a real hunter.
 */
async function simulatePlanter({ catchProb, rounds = 30, perRound = 3, seeds = 20, policies = ['adaptive', 'random'] }) {
  const { rng } = require('../stats');
  const out = {};
  for (const policy of policies) {
    let planted = 0;
    let escaped = 0;
    for (let seed = 1; seed <= seeds; seed++) {
      const planter = new Planter({ policy, seed });
      const coin = rng(seed * 7919);
      for (let r = 0; r < rounds; r++) {
        const plants = await planter.propose(perRound);
        const outcomes = plants.map((m) => ({ op: m.op, params: m.params, caught: coin() < (catchProb[m.op] ?? 0) }));
        planter.update(outcomes);
        planted += outcomes.length;
        escaped += outcomes.filter((o) => !o.caught).length;
      }
    }
    out[policy] = wilson(escaped, planted);
  }
  return out;
}

module.exports = { runArena, evaluateBench, validateMutant, summarise, simulatePlanter };
