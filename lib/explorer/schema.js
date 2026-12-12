// The `regression_test` an exploratory agent attaches to a defect report: the exact tool calls
// that reproduce it, plus checks that describe the CORRECT behaviour. lib/explorer/compile.js
// turns it into a Playwright spec, and lib/explorer/verify.js only keeps that spec if it fails
// on the build the agent explored and passes on the fixed build. The model proposes; the
// harness verifies.

const CALL_TOOLS = ['http_request', 'browser_goto', 'browser_fill', 'browser_click', 'browser_select', 'browser_press', 'chat_send'];
const CHECK_KEYS = ['status', 'status_not', 'body_contains', 'body_not_contains', 'json_path', 'same_body_as'];

const REGRESSION_TEST_SCHEMA = {
  type: 'object',
  description:
    'Optional but strongly preferred: the defect as an automated regression test. `calls` replays the bug from a fresh, signed-out browser (sign in first if needed). `checks` assert the CORRECT behaviour, so the test fails today and passes once the bug is fixed. Every call yields a result: http_request -> status + body; browser_goto/click/press -> page text; chat_send -> reply text.',
  properties: {
    calls: {
      type: 'array',
      minItems: 1,
      maxItems: 12,
      items: {
        type: 'object',
        properties: { tool: { type: 'string', enum: CALL_TOOLS }, input: { type: 'object', description: 'Same input as that tool takes' } },
        required: ['tool', 'input'],
      },
    },
    checks: {
      type: 'array',
      minItems: 1,
      maxItems: 6,
      items: {
        type: 'object',
        description:
          'call: index into calls (default: the last). Then ONE of: status (number), status_not (number), body_contains (string), body_not_contains (string), json_path ("transfer.amountCents") with equals, same_body_as (index of an earlier call whose body must be identical).',
        properties: {
          call: { type: 'integer' },
          status: { type: 'integer' },
          status_not: { type: 'integer' },
          body_contains: { type: 'string' },
          body_not_contains: { type: 'string' },
          json_path: { type: 'string' },
          equals: {},
          same_body_as: { type: 'integer' },
        },
      },
    },
  },
  required: ['calls', 'checks'],
};

/** Problems with a regression_test, as strings ([] = valid). */
function regressionTestProblems(rt) {
  if (rt === undefined) return [];
  const p = [];
  if (!rt || typeof rt !== 'object') return ['regression_test must be an object'];
  const calls = rt.calls;
  if (!Array.isArray(calls) || !calls.length || calls.length > 12) p.push('regression_test.calls must list 1-12 calls');
  else {
    calls.forEach((c, i) => {
      if (!CALL_TOOLS.includes(c?.tool)) p.push(`regression_test.calls[${i}].tool must be one of ${CALL_TOOLS.join(', ')}`);
      if (!c?.input || typeof c.input !== 'object') p.push(`regression_test.calls[${i}].input must be an object`);
    });
  }
  const checks = rt.checks;
  if (!Array.isArray(checks) || !checks.length || checks.length > 6) p.push('regression_test.checks must list 1-6 checks');
  else {
    const n = Array.isArray(calls) ? calls.length : 0;
    checks.forEach((c, i) => {
      const kinds = CHECK_KEYS.filter((k) => c?.[k] !== undefined);
      if (kinds.length !== 1) p.push(`regression_test.checks[${i}] needs exactly one of ${CHECK_KEYS.join(', ')}`);
      if (c?.json_path !== undefined && !('equals' in c)) p.push(`regression_test.checks[${i}].json_path needs equals`);
      const at = c?.call ?? n - 1;
      if (!Number.isInteger(at) || at < 0 || at >= n) p.push(`regression_test.checks[${i}].call is out of range`);
      if (c?.same_body_as !== undefined && !(Number.isInteger(c.same_body_as) && c.same_body_as >= 0 && c.same_body_as < at)) p.push(`regression_test.checks[${i}].same_body_as must name an earlier call`);
    });
  }
  return p;
}

module.exports = { REGRESSION_TEST_SCHEMA, regressionTestProblems, CALL_TOOLS, CHECK_KEYS };
