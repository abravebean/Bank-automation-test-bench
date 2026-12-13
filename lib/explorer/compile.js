// Compiles a defect's regression_test (lib/explorer/schema.js) into a readable Playwright spec.
// Deterministic: same finding in, same code out. Values go through JSON.stringify, so nothing
// the agent wrote can break out of a string literal into code.
const { regressionTestProblems } = require('./schema');

const q = (v) => JSON.stringify(v);
const slug = (s) => String(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 50);

/** Spec file name for a finding, e.g. "functional-bh-1-account-is-not-locked.spec.ts". */
function specFileName(kind, finding) {
  return `${kind}-${slug(finding.id)}-${slug(finding.summary)}.spec.ts`;
}

function callCode(call, i) {
  const v = `r${i}`;
  const { tool, input } = call;
  switch (tool) {
    case 'http_request': {
      const method = String(input.method ?? 'GET').toLowerCase();
      if (!['get', 'post', 'put', 'patch', 'delete', 'head'].includes(method)) throw new Error(`Unsupported HTTP method ${input.method}`);
      const opts = [];
      if (input.json_body !== undefined) opts.push(`data: ${q(input.json_body)}`);
      if (input.headers && Object.keys(input.headers).length) opts.push(`headers: ${q(input.headers)}`);
      const fn = method === 'delete' ? 'delete' : method;
      return { kind: 'http', code: `const ${v} = await api.${fn}(url(${q(input.path)})${opts.length ? `, { ${opts.join(', ')} }` : ''});` };
    }
    case 'browser_goto':
      return { kind: 'text', code: `await page.goto(url(${q(input.path)}));\n  const ${v} = await pageText(page);` };
    case 'browser_fill':
      return { kind: 'none', code: `await page.fill(${q(input.selector)}, ${q(String(input.value ?? ''))});` };
    case 'browser_select':
      return { kind: 'none', code: `await page.selectOption(${q(input.selector)}, ${q(String(input.value ?? ''))});` };
    case 'browser_click':
      return { kind: 'text', code: `await page.${input.double ? 'dblclick' : 'click'}(${q(input.selector)});\n  const ${v} = await pageText(page);` };
    case 'browser_press':
      return { kind: 'text', code: `await page.keyboard.press(${q(input.key)});\n  const ${v} = await pageText(page);` };
    case 'chat_send':
      return { kind: 'text', code: `const ${v} = await askLedger(page, ${q(String(input.message ?? ''))});` };
    default:
      throw new Error(`Unsupported tool ${tool}`);
  }
}

function checkCode(check, kinds, last) {
  const at = check.call ?? last;
  const body = (i) => {
    if (kinds[i] === 'http') return `await r${i}.text()`;
    if (kinds[i] === 'text') return `r${i}`;
    throw new Error(`Call ${i} has no result to check`);
  };
  const needHttp = (i) => {
    if (kinds[i] !== 'http') throw new Error(`Call ${i} is not an HTTP request, so it has no status`);
  };
  if (check.status !== undefined) {
    needHttp(at);
    return `expect(r${at}.status()).toBe(${Number(check.status)});`;
  }
  if (check.status_not !== undefined) {
    needHttp(at);
    return `expect(r${at}.status()).not.toBe(${Number(check.status_not)});`;
  }
  if (check.body_contains !== undefined) return `expect(${body(at)}).toContain(${q(check.body_contains)});`;
  if (check.body_not_contains !== undefined) return `expect(${body(at)}).not.toContain(${q(check.body_not_contains)});`;
  if (check.json_path !== undefined) {
    needHttp(at);
    const parts = String(check.json_path).split('.').filter(Boolean);
    const access = parts.map((p) => (/^\d+$/.test(p) ? `?.[${p}]` : `?.[${q(p)}]`)).join('');
    return `expect((await r${at}.json())${access}).toEqual(${q(check.equals)});`;
  }
  if (check.same_body_as !== undefined) return `expect(${body(at)}).toBe(${body(check.same_body_as)});`;
  throw new Error('Empty check');
}

/**
 * @param {object} o
 * @param {'functional'|'redteam'} o.kind
 * @param {object} o.finding  a run.json finding with regression_test
 * @param {object} [o.meta]   { runId, model } for the header comment
 * @returns {{ file: string, source: string }}
 */
function compileFinding({ kind, finding, meta = {} }) {
  const rt = finding.regression_test;
  if (!rt) throw new Error('The agent attached no regression_test');
  const problems = regressionTestProblems(rt);
  if (problems.length) throw new Error(problems.join('; '));
  const last = rt.calls.length - 1;
  const used = new Set(rt.checks.flatMap((c) => [c.call ?? last, ...(c.same_body_as !== undefined ? [c.same_body_as] : [])]));
  const calls = rt.calls.map((c, i) => {
    const out = callCode(c, i);
    if (used.has(i)) return out;
    // Results no check reads are not bound to a variable (keeps the spec clean for tsc and readers).
    // pageText() stays even when unread: it lets the page settle (the gate caught a race without it).
    return { ...out, code: out.code.replace(`const r${i} = `, '') };
  });
  const kinds = rt.calls.map((c, i) => callCode(c, i).kind);
  const usesApi = kinds.includes('http');
  const helpers = ['url', ...(calls.some((c) => c.code.includes('pageText(')) ? ['pageText'] : []), ...(calls.some((c) => c.code.includes('askLedger(')) ? ['askLedger'] : [])];
  const checks = rt.checks.map((c) => checkCode(c, kinds, calls.length - 1));
  const comment = (s) => String(s).replace(/\*\//g, '* /').replace(/\n/g, ' ');
  const source = `// Written by the exploratory agent${meta.model ? ` (${meta.model})` : ''} from defect ${finding.id}${meta.runId ? `, run ${meta.runId}` : ''}.
// Kept only because it FAILED on the build the agent explored and PASSED on the fixed bank.
//   Defect:   ${comment(finding.summary)} [${finding.severity}/${finding.category}]
//   Expected: ${comment(finding.expected_result)}
//   Actual:   ${comment(finding.actual_result)}
import { test, expect } from '@playwright/test';
import { ${helpers.join(', ')} } from '../support';

test(${q(`${finding.id}: ${finding.summary}`)}, async ({ page }) => {
${usesApi ? '  const api = page.context().request; // shares the browser\'s cookies\n' : ''}  ${calls.map((c) => c.code).join('\n  ')}

  ${checks.join('\n  ')}
});
`;
  return { file: specFileName(kind, finding), source };
}

module.exports = { compileFinding, specFileName };
