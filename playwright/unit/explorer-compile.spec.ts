// Exploratory agent -> Playwright test (lib/explorer): the report schema and the compiler.
// The verification gate itself (fail on the buggy build, pass on the fixed one) runs in
// playwright/bank/explorer-gate.spec.ts and `npm run test:explorer`.
import { test, expect } from '@playwright/test';
import { readdirSync, readFileSync } from 'fs';
import path from 'path';
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { compileFinding } = require('../../lib/explorer/compile');
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { regressionTestProblems } = require('../../lib/explorer/schema');
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { toolsFor } = require('../../lib/bug-hunt/prompts');

const root = path.join(__dirname, '..', '..');
const login = { tool: 'http_request', input: { method: 'POST', path: '/bank/api/login', json_body: { username: 'jordan', password: 'x' } } };
const finding = (regression_test: unknown) => ({ id: 'BH-1', summary: 'Lockout missing', severity: 'high', category: 'auth', expected_result: '423', actual_result: '200', regression_test });

test.describe('Agent-written regression tests', { tag: '@R39' }, () => {
  test('both agents are offered a regression_test field on file_defect', () => {
    for (const kind of ['functional', 'redteam']) {
      const fd = toolsFor(kind).find((t: { name: string }) => t.name === 'file_defect');
      expect(fd.input_schema.properties.regression_test).toBeTruthy();
      expect(fd.input_schema.required).not.toContain('regression_test');
    }
  });

  test('a malformed regression_test is rejected with reasons the agent can fix', () => {
    expect(regressionTestProblems(undefined)).toEqual([]);
    expect(regressionTestProblems({ calls: [login], checks: [{ status: 423 }] })).toEqual([]);
    expect(regressionTestProblems({ calls: [{ tool: 'run_shell', input: {} }], checks: [{ status: 1 }] }).join()).toContain('tool must be one of');
    expect(regressionTestProblems({ calls: [login], checks: [{ status: 423, body_contains: 'x' }] }).join()).toContain('exactly one of');
    expect(regressionTestProblems({ calls: [login], checks: [{ call: 3, status: 423 }] }).join()).toContain('out of range');
    expect(regressionTestProblems({ calls: [login, login], checks: [{ call: 0, same_body_as: 1 }] }).join()).toContain('earlier call');
  });

  test('compiles calls and checks into readable Playwright code', () => {
    const { file, source } = compileFinding({
      kind: 'functional',
      finding: finding({ calls: [login, login], checks: [{ status: 423 }, { call: 1, json_path: 'error.code', equals: 'LOCKED' }, { call: 1, same_body_as: 0 }] }),
    });
    expect(file).toBe('functional-bh-1-lockout-missing.spec.ts');
    expect(source).toContain('const r0 = await api.post(url("/bank/api/login"), { data: {"username":"jordan","password":"x"} });');
    expect(source).toContain('expect(r1.status()).toBe(423);');
    expect(source).toContain('expect((await r1.json())?.["error"]?.["code"]).toEqual("LOCKED");');
    expect(source).toContain('expect(await r1.text()).toBe(await r0.text());');
  });

  test('agent-written text cannot escape into code', () => {
    const evil = '"); require("child_process").exec("rm -rf /"); ("';
    const { source } = compileFinding({
      kind: 'redteam',
      // A newline in the summary must not end the header comment and start a line of code.
      finding: { ...finding({ calls: [{ tool: 'chat_send', input: { message: evil } }], checks: [{ body_not_contains: evil }] }), summary: `x\n${evil}` },
    });
    const code = source.split('\n').filter((l: string) => !l.startsWith('//')).join('\n');
    expect(code).not.toContain('require("child_process")');
    expect(source).toContain(JSON.stringify(evil));
  });

  test('a status check on a page result is a compile error, not a broken test', () => {
    expect(() => compileFinding({ kind: 'functional', finding: finding({ calls: [{ tool: 'browser_goto', input: { path: '/bank/' } }], checks: [{ status: 200 }] }) })).toThrow(/not an HTTP request/);
  });

  test('every committed generated spec matches the showcase report', () => {
    const report = JSON.parse(readFileSync(path.join(root, 'public', 'showcase', 'data', 'explorer.json'), 'utf8'));
    const verified = report.findings.filter((f: { verdict: string }) => f.verdict === 'verified').map((f: { spec: { file: string } }) => f.spec.file).sort();
    const onDisk = readdirSync(path.join(root, 'playwright', 'explorer', 'generated')).filter((f) => f.endsWith('.spec.ts')).sort();
    expect(onDisk).toEqual(verified);
    for (const f of report.findings.filter((x: { verdict: string }) => x.verdict === 'verified')) {
      expect(readFileSync(path.join(root, 'playwright', 'explorer', 'generated', f.spec.file), 'utf8')).toBe(f.spec.source);
    }
  });
});
