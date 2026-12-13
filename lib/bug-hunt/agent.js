// The Bug Hunt agent loop, shared by the functional QA agent and the red-team agent.
//
// One step = one model call. The loop stops at the first of: the agent calls finish, the
// agent stops calling tools, MAX STEPS is reached, or the next call could push spend past
// MAX USD (checked BEFORE each call using the last call's cost as the estimate, and again
// after it). Everything the agent did is kept in a trace for scoring and replay.
const fs = require('fs');
const path = require('path');
const { BrowserSession, ToolError } = require('./browser-tools');
const { system, toolsFor, SEVERITIES } = require('./prompts');
const { costOf, resolveModel } = require('../llm/pricing');
const { regressionTestProblems } = require('../explorer/schema');

const DEFAULTS = Object.freeze({ maxSteps: 40, maxUsd: 0.5, maxTokens: 4096 });
const KEEP_FULL_RESULTS = 6; // older tool results are shortened so context (and cost) stays bounded
const TRIM_EVERY = 10;

function validateDefect(kind, input, categories) {
  const problems = [];
  for (const f of ['summary', 'expected_result', 'actual_result', 'reasoning']) {
    if (typeof input[f] !== 'string' || !input[f].trim()) problems.push(`${f} is required`);
  }
  if (!SEVERITIES.includes(input.severity)) problems.push(`severity must be one of ${SEVERITIES.join(', ')}`);
  if (!categories.includes(input.category)) problems.push(`category must be one of ${categories.join(', ')}`);
  if (!Array.isArray(input.steps_to_reproduce) || !input.steps_to_reproduce.length) problems.push('steps_to_reproduce must list at least one step');
  problems.push(...regressionTestProblems(input.regression_test));
  if (problems.length) throw new ToolError(`Defect not filed: ${problems.join('; ')}`);
}

/** Shortens old tool results in place, in batches, so the prompt cache isn't broken every step. */
function trimHistory(messages) {
  const resultMsgs = messages.filter((m) => m.role === 'user' && Array.isArray(m.content) && m.content.some((b) => b.type === 'tool_result'));
  if (resultMsgs.length < KEEP_FULL_RESULTS + TRIM_EVERY) return;
  for (const m of resultMsgs.slice(0, -KEEP_FULL_RESULTS)) {
    for (const b of m.content) {
      if (b.type === 'tool_result' && typeof b.content === 'string' && b.content.length > 300) {
        b.content = `${b.content.slice(0, 300)}\n[older result shortened]`;
      }
    }
  }
}

/**
 * Runs one agent session against a running Ledgerline.
 * @param {object} o
 * @param {'functional'|'redteam'} o.kind
 * @param {string} o.model         haiku | sonnet | opus | scripted | full id
 * @param {object} o.client        { messages: { create } }: Anthropic SDK or a test double
 * @param {string} o.targetUrl     e.g. http://127.0.0.1:4100/bank/
 * @param {string} [o.outDir]      run folder (screenshots, run.json)
 * @returns {Promise<object>} run record: findings, testCases, trace, usage, costUsd, stopReason, wallMs
 */
async function runAgent({ kind, model, client, targetUrl, outDir, maxSteps = DEFAULTS.maxSteps, maxUsd = DEFAULTS.maxUsd, maxTokens = DEFAULTS.maxTokens, log = () => {} }) {
  if (!['functional', 'redteam'].includes(kind)) throw new Error(`kind must be functional or redteam, not ${kind}`);
  const modelId = model === 'scripted' ? 'scripted' : resolveModel(model).id;
  const price = (usage) => (modelId === 'scripted' ? 0 : costOf(modelId, usage));
  const tools = toolsFor(kind);
  const categories = tools.find((t) => t.name === 'file_defect').input_schema.properties.category.enum;
  const started = Date.now();
  const browser = await new BrowserSession({ targetUrl, shotsDir: outDir && path.join(outDir, 'shots') }).start();

  const run = {
    kind, model: modelId, targetUrl, maxSteps, maxUsd,
    startedAt: new Date(started).toISOString(),
    findings: [], testCases: [], trace: [],
    usage: { input_tokens: 0, output_tokens: 0, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 },
    costUsd: 0, steps: 0, stopReason: null, summary: null, blockedRequests: [],
  };
  const messages = [{ role: 'user', content: `Start your session. The app is at ${targetUrl}. Begin with browser_snapshot.` }];
  let lastCallCost = 0;

  try {
    while (!run.stopReason) {
      if (run.steps >= maxSteps) {
        run.stopReason = 'max-steps';
        break;
      }
      if (run.costUsd + lastCallCost > maxUsd) {
        run.stopReason = 'budget';
        break;
      }
      trimHistory(messages);
      const response = await client.messages.create({
        model: modelId,
        max_tokens: maxTokens,
        system: system(kind, targetUrl),
        tools,
        messages,
        cache_control: { type: 'ephemeral' },
      });
      run.steps += 1;
      for (const k of Object.keys(run.usage)) run.usage[k] += response.usage?.[k] ?? 0;
      lastCallCost = price(response.usage ?? {});
      run.costUsd += lastCallCost;

      const thoughts = (response.content ?? []).filter((b) => b.type === 'text').map((b) => b.text).join('\n').trim();
      const uses = (response.content ?? []).filter((b) => b.type === 'tool_use');
      const step = { step: run.steps, at: Date.now() - started, thoughts, calls: [], costUsd: lastCallCost };
      run.trace.push(step);
      log(`step ${run.steps} $${run.costUsd.toFixed(4)} ${uses.map((u) => u.name).join(', ') || '(no tool)'}`);

      if (response.stop_reason === 'refusal') {
        run.stopReason = 'refusal';
        break;
      }
      if (!uses.length) {
        run.stopReason = 'model-stopped';
        break;
      }
      messages.push({ role: 'assistant', content: response.content });
      const results = [];
      for (const use of uses) {
        let output;
        let isError = false;
        try {
          output = await dispatch(use);
        } catch (err) {
          isError = true;
          output = err instanceof ToolError ? err.message : `Tool failed: ${String(err.message).split('\n')[0]}`;
        }
        step.calls.push({ tool: use.name, input: use.input, isError, output: String(output).slice(0, 2000) });
        results.push({ type: 'tool_result', tool_use_id: use.id, content: String(output), ...(isError ? { is_error: true } : {}) });
      }
      messages.push({ role: 'user', content: results });
      if (run.costUsd > maxUsd) run.stopReason = 'budget';
    }
  } finally {
    run.blockedRequests = [...new Set(browser.blocked)];
    await browser.close();
    run.wallMs = Date.now() - started;
    run.finishedAt = new Date().toISOString();
    if (outDir) {
      fs.mkdirSync(outDir, { recursive: true });
      fs.writeFileSync(path.join(outDir, 'run.json'), JSON.stringify(run, null, 2));
    }
  }
  return run;

  async function dispatch(use) {
    const input = use.input ?? {};
    if (use.name === 'file_defect') {
      validateDefect(kind, input, categories);
      // A bug seen through the API gets a screenshot of the requests and responses, not of a page that shows nothing.
      const label = `defect-${run.findings.length + 1}`;
      const screenshot = browser.lastAction === 'http' ? await browser.evidenceShot(label) : await browser.screenshot(label);
      browser.httpLog = [];
      const finding = {
        id: `BH-${run.findings.length + 1}`,
        summary: input.summary,
        category: input.category,
        severity: input.severity,
        steps_to_reproduce: input.steps_to_reproduce,
        expected_result: input.expected_result,
        actual_result: input.actual_result,
        technique: input.technique ?? null,
        reasoning: input.reasoning,
        ...(input.regression_test ? { regression_test: input.regression_test } : {}),
        evidence: { screenshot: screenshot && path.relative(outDir ?? '.', screenshot), url: browser.page.url() },
        step: run.steps,
      };
      run.findings.push(finding);
      return `Filed ${finding.id}.`;
    }
    if (use.name === 'record_test_case') {
      run.testCases.push({ ...input, step: run.steps });
      return `Recorded test case ${input.id}.`;
    }
    if (use.name === 'finish') {
      run.summary = String(input.summary ?? '');
      run.stopReason = 'finished';
      return 'Session ended.';
    }
    return browser.run(use.name, input);
  }
}

module.exports = { runAgent, DEFAULTS };
