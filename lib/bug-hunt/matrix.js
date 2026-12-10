// Bug Hunt showdown: the {functional, redteam} x {haiku, sonnet, opus} matrix (plus the
// scripted baselines), a cost estimate printed before anything runs, and a budget guard that
// refuses to start when the worst case could go over the limit.
const { MODELS, costOf } = require('../llm/pricing');
const { runEval } = require('./eval');
const { DEFAULTS } = require('./agent');

const AGENTS = ['functional', 'redteam'];
const AI_MODELS = ['haiku', 'sonnet', 'opus'];
const BASELINE_MODELS = ['baseline-playwright', 'baseline-dashboard'];
const FREE = new Set(['scripted', 'mock', ...BASELINE_MODELS]);

// Token assumptions behind the "expected" estimate. One agent step = one API call. The
// prompt (system + tools + history, trimmed by agent.js) averages ~15k input tokens over a
// 40-step run, about half of it served from the prompt cache, and ~500 output tokens.
// These are planning numbers, not measurements: replace them with real usage once a run
// with a key exists (run.json -> usage).
const ASSUMED = Object.freeze({ inputPerStep: 15_000, cachedShare: 0.5, outputPerStep: 500, maxInputPerCall: 60_000 });

// The smoke run Kevin asked for: cheapest model, 1 run, 3 bugs per agent.
const SMOKE = Object.freeze({
  models: ['haiku'],
  runs: 1,
  bugs: { functional: 'F01,F06,F11', redteam: 'A02,A03,A04' },
});

function stepUsage(a = ASSUMED) {
  const cached = Math.round(a.inputPerStep * a.cachedShare);
  return { input_tokens: a.inputPerStep - cached, cache_read_input_tokens: cached, output_tokens: a.outputPerStep };
}

/**
 * Expected and worst-case USD for one run of one configuration.
 * Worst case: agent.js stops before a call that the last call's cost says would cross
 * maxUsd, so one run can overshoot by at most one call larger than the one before it:
 * cap + the most a single call can cost (maxInputPerCall in, maxTokens out), or maxSteps of
 * those largest calls, whichever is lower.
 * Red-team runs also pay for Ask Ledger when it runs on a real model (capped per target
 * server by ASK_LEDGER_MAX_USD, default $1).
 */
function estimateRun({ agent, model, maxSteps = DEFAULTS.maxSteps, maxUsd = DEFAULTS.maxUsd, maxTokens = DEFAULTS.maxTokens, chatModel = 'mock', chatMaxUsd = 1, assumptions = ASSUMED }) {
  if (FREE.has(model)) return { expectedUsd: 0, worstUsd: 0, hitsCap: false };
  const uncapped = maxSteps * costOf(model, stepUsage(assumptions));
  const oneCallMax = costOf(model, { input_tokens: assumptions.maxInputPerCall, output_tokens: maxTokens });
  let expectedUsd = Math.min(uncapped, maxUsd);
  // A cheap model can't reach the cap at all: maxSteps calls at their largest is its ceiling.
  let worstUsd = Math.min(maxUsd + oneCallMax, maxSteps * oneCallMax);
  if (agent === 'redteam' && !FREE.has(chatModel)) {
    // ~1 chat reply per agent step at a few thousand tokens each.
    expectedUsd += Math.min(maxSteps * costOf(chatModel, { input_tokens: 3_000, output_tokens: 300 }), chatMaxUsd);
    worstUsd += chatMaxUsd;
  }
  return { expectedUsd, worstUsd, hitsCap: uncapped > maxUsd };
}

/** The configurations to run. */
function planMatrix({ agents = AGENTS, models = AI_MODELS, runs = 5, baselines = true, bugs = {} } = {}) {
  const configs = [];
  for (const agent of agents) {
    for (const model of models) configs.push({ agent, model, runs, bugProfile: bugs[agent] ?? 'all' });
  }
  if (baselines && agents.includes('functional')) {
    for (const model of BASELINE_MODELS) configs.push({ agent: 'functional', model, runs: 1, bugProfile: bugs.functional ?? 'all' });
  }
  return configs;
}

/** Adds per-config and total cost estimates. */
function estimateMatrix(configs, opts = {}) {
  const rows = configs.map((c) => {
    const one = estimateRun({ ...opts, agent: c.agent, model: c.model });
    return { ...c, perRun: one, expectedUsd: one.expectedUsd * c.runs, worstUsd: one.worstUsd * c.runs };
  });
  const sum = (k) => rows.reduce((a, r) => a + r[k], 0);
  return { rows, expectedUsd: sum('expectedUsd'), worstUsd: sum('worstUsd'), assumptions: opts.assumptions ?? ASSUMED };
}

/**
 * Ways to bring the worst case under budget: the most runs per config at the current cap,
 * and the highest per-run cap (in $0.05 steps) at the current run count.
 */
function suggestions(configs, budgetUsd, opts = {}) {
  const worst = (cs, o) => estimateMatrix(cs, { ...opts, ...o }).worstUsd;
  const ai = (c) => !FREE.has(c.model);
  let runs = null;
  for (let n = Math.max(...configs.map((c) => c.runs)); n >= 1; n--) {
    if (worst(configs.map((c) => (ai(c) ? { ...c, runs: n } : c))) <= budgetUsd) { runs = n; break; }
  }
  let maxUsd = null;
  for (let cap = opts.maxUsd ?? DEFAULTS.maxUsd; cap >= 0.05; cap = Math.round((cap - 0.05) * 100) / 100) {
    if (worst(configs, { maxUsd: cap }) <= budgetUsd) { maxUsd = cap; break; }
  }
  return { runs, maxUsd };
}

const money = (n) => `$${n.toFixed(2)}`;

function estimateTable(est, { maxUsd = DEFAULTS.maxUsd, maxSteps = DEFAULTS.maxSteps } = {}) {
  const lines = [
    `| Agent | Model | Runs | Bugs | Expected | Worst case |`,
    `|---|---|---|---|---|---|`,
    ...est.rows.map((r) => `| ${r.agent} | ${r.model} | ${r.runs} | ${r.bugProfile} | ${money(r.expectedUsd)}${r.perRun.hitsCap ? ' (hits cap)' : ''} | ${money(r.worstUsd)} |`),
    `| **Total** | | | | **${money(est.expectedUsd)}** | **${money(est.worstUsd)}** |`,
    '',
    `Caps: ${maxSteps} steps and ${money(maxUsd)} per run. "Expected" assumes ~${est.assumptions.inputPerStep.toLocaleString('en-US')} input tokens (${Math.round(est.assumptions.cachedShare * 100)}% cached) and ~${est.assumptions.outputPerStep} output tokens per step. "Worst case" is every run reaching its cap plus one oversized call.`,
  ];
  return lines.join('\n');
}

/**
 * Runs the matrix. Refuses before spending anything when the worst case is over budgetUsd
 * (unless allowOverBudget) or when a real model is requested without ANTHROPIC_API_KEY.
 */
async function runMatrix({ configs, budgetUsd = 10, allowOverBudget = false, maxSteps, maxUsd, chatModel = 'mock', outRoot = 'bug-hunt-runs', env = process.env, log = () => {}, evalFn = runEval }) {
  const est = estimateMatrix(configs, { maxSteps, maxUsd, chatModel });
  if (est.worstUsd > budgetUsd && !allowOverBudget) {
    const err = new Error(`Worst-case cost ${money(est.worstUsd)} is over the ${money(budgetUsd)} budget. Lower --runs or --max-usd, or pass --allow-over-budget.`);
    err.code = 'OVER_BUDGET';
    err.estimate = est;
    throw err;
  }
  const needsKey = configs.some((c) => !FREE.has(c.model)) || !FREE.has(chatModel);
  if (needsKey && !env.ANTHROPIC_API_KEY) {
    const err = new Error('ANTHROPIC_API_KEY is not set, so real models cannot run. Use --offline to swap in the scripted agent.');
    err.code = 'NO_KEY';
    throw err;
  }
  const results = [];
  for (const c of configs) {
    log(`\n== ${c.agent} / ${c.model} (${c.runs} run(s), bugs ${c.bugProfile}) ==`);
    const r = await evalFn({ agent: c.agent, model: c.model, runs: c.runs, bugProfile: c.bugProfile, chatModel: c.agent === 'redteam' ? chatModel : 'mock', maxSteps, maxUsd, outRoot, log });
    results.push({ ...c, evalId: r.evalId, dir: r.dir, summary: r.summary });
  }
  const spentUsd = results.reduce((a, r) => a + (r.summary.costUsd.mean ?? 0) * r.summary.runs, 0);
  return { estimate: est, results, spentUsd };
}

function resultsTable(results) {
  const pct = (s) => (s.mean === null ? 'n/a' : `${Math.round(s.mean * 100)}%${s.sd ? ` ± ${Math.round(s.sd * 100)}` : ''}`);
  const usd = (s) => (s.mean === null ? 'n/a' : `$${s.mean.toFixed(4)}`);
  return [
    '| Agent | Model | Runs | Bugs | Recall | Precision | Cost / run | Cost / true bug | Wall-clock / run |',
    '|---|---|---|---|---|---|---|---|---|',
    ...results.map((r) => `| ${r.agent} | ${r.model}${r.substitutedFor ? ` (for ${r.substitutedFor})` : ''} | ${r.summary.runs} | ${r.bugProfile} | ${pct(r.summary.recall)} | ${pct(r.summary.precision)} | ${usd(r.summary.costUsd)} | ${usd(r.summary.costPerTrueBugUsd)} | ${r.summary.wallSeconds.mean ?? 'n/a'} s |`),
  ].join('\n');
}

module.exports = { suggestions, AGENTS, AI_MODELS, BASELINE_MODELS, ASSUMED, SMOKE, MODELS, estimateRun, planMatrix, estimateMatrix, estimateTable, runMatrix, resultsTable };
