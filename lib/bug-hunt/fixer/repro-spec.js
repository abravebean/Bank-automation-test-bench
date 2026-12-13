// Regression specs: the test a fixer writes alongside its fix.
//
// A spec is data, not code: a list of HTTP calls against the bank's API and assertions about
// the responses. So a test written by a model can be run without running model-written code.
//
// {
//   "title": "4th sign-in after 3 failures is locked",
//   "steps": [ { "method": "POST", "path": "/bank/api/login", "body": { "username": "jordan", "password": "x" } }, ... ],
//   "expect": [
//     { "step": 3, "status": 423 },                       // HTTP status of step 3 (0-based)
//     { "step": 1, "bodyIncludes": "..." },               // or bodyExcludes
//     { "step": 1, "json": "transfer.amountCents", "equals": 29 },
//     { "sameBody": [0, 1] }, { "sameStatus": [0, 1] }    // two steps answered identically
//   ]
// }
// The cookie from a sign-in is kept for the following steps, like a browser would.
const { BankClient } = require('../http-client');

const METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'];
const MAX_STEPS = 25;

/** Returns a list of problems ([] = valid). */
function validateSpec(spec) {
  const problems = [];
  if (!spec || typeof spec !== 'object') return ['spec must be an object'];
  if (!Array.isArray(spec.steps) || !spec.steps.length) problems.push('steps must be a non-empty array');
  if (!Array.isArray(spec.expect) || !spec.expect.length) problems.push('expect must be a non-empty array');
  if (problems.length) return problems;
  if (spec.steps.length > MAX_STEPS) problems.push(`at most ${MAX_STEPS} steps`);
  spec.steps.forEach((s, i) => {
    if (!METHODS.includes(String(s?.method).toUpperCase())) problems.push(`step ${i}: method must be one of ${METHODS.join(', ')}`);
    const p = String(s?.path ?? '');
    if (!p.startsWith('/bank/api/') || p.startsWith('/bank/api/test/') || p.includes('..')) problems.push(`step ${i}: path must be under /bank/api/ (test hooks excluded)`);
  });
  const inRange = (n) => Number.isInteger(n) && n >= 0 && n < spec.steps.length;
  spec.expect.forEach((e, i) => {
    if (e.sameBody || e.sameStatus) {
      const pair = e.sameBody ?? e.sameStatus;
      if (!Array.isArray(pair) || pair.length !== 2 || !pair.every(inRange)) problems.push(`expect ${i}: needs two valid step numbers`);
    } else if (!inRange(e.step)) {
      problems.push(`expect ${i}: step must be a step number`);
    } else if (!('status' in e) && !('bodyIncludes' in e) && !('bodyExcludes' in e) && !('json' in e)) {
      problems.push(`expect ${i}: needs status, bodyIncludes, bodyExcludes, json+equals, sameBody or sameStatus`);
    }
  });
  return problems;
}

const dig = (obj, dotted) => String(dotted).split('.').reduce((o, k) => (o === undefined || o === null ? undefined : o[k]), obj);

/** Runs a spec against a bank (url ending /bank/). Returns { pass, failures, responses }. */
async function runSpec(spec, bankUrl) {
  const problems = validateSpec(spec);
  if (problems.length) return { pass: false, failures: problems.map((p) => `invalid spec: ${p}`), responses: [] };
  const c = new BankClient(bankUrl);
  const responses = [];
  for (const s of spec.steps) responses.push(await c.call(String(s.method).toUpperCase(), s.path, s.body, s.headers ?? {}));
  const failures = [];
  for (const e of spec.expect) {
    if (e.sameBody) {
      const [a, b] = e.sameBody;
      if (responses[a].text !== responses[b].text) failures.push(`steps ${a} and ${b} have different bodies: ${responses[a].text.slice(0, 80)} vs ${responses[b].text.slice(0, 80)}`);
    } else if (e.sameStatus) {
      const [a, b] = e.sameStatus;
      if (responses[a].status !== responses[b].status) failures.push(`steps ${a} and ${b} have different statuses: ${responses[a].status} vs ${responses[b].status}`);
    } else {
      const r = responses[e.step];
      if ('status' in e && r.status !== e.status) failures.push(`step ${e.step}: status ${r.status}, expected ${e.status}`);
      if ('bodyIncludes' in e && !r.text.includes(String(e.bodyIncludes))) failures.push(`step ${e.step}: body lacks ${JSON.stringify(e.bodyIncludes)}`);
      if ('bodyExcludes' in e && r.text.includes(String(e.bodyExcludes))) failures.push(`step ${e.step}: body contains ${JSON.stringify(e.bodyExcludes)}`);
      if ('json' in e && JSON.stringify(dig(r.data, e.json)) !== JSON.stringify(e.equals)) failures.push(`step ${e.step}: ${e.json} is ${JSON.stringify(dig(r.data, e.json))}, expected ${JSON.stringify(e.equals)}`);
    }
  }
  return { pass: failures.length === 0, failures, responses: responses.map((r) => ({ status: r.status, body: r.text.slice(0, 300) })) };
}

module.exports = { validateSpec, runSpec };
