// The verification gate for agent-written tests (lib/explorer/verify.js), run for real:
// each candidate spec runs against a fresh mutant bank and a fresh correct bank.
import { test, expect } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'fs';
import path from 'path';
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { compileFinding } = require('../../lib/explorer/compile');
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { verifySpec, EXPLORER_DIR } = require('../../lib/explorer/verify');

const login = { tool: 'http_request', input: { method: 'POST', path: '/bank/api/login', json_body: { username: 'demo_user', password: 'demo_pass' } } };
const negative = { tool: 'http_request', input: { method: 'POST', path: '/bank/api/transfers', json_body: { fromAccountId: 'acc_1001', toAccountId: 'acc_1003', amount: '-100' } } };

async function gate(name: string, checks: object[]) {
  const { source } = compileFinding({
    kind: 'functional',
    finding: { id: name, summary: 'Negative amount accepted', severity: 'critical', category: 'validation', expected_result: 'Rejected', actual_result: '201', regression_test: { calls: [login, negative], checks } },
  });
  const dir = path.join(EXPLORER_DIR, 'candidates');
  mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `gate-${name}-${process.pid}.spec.ts`);
  writeFileSync(file, source);
  return verifySpec(file, { bugProfile: 'F06' });
}

test.describe('Exploratory agent: verification gate', { tag: '@R39' }, () => {
  test.describe.configure({ mode: 'parallel', timeout: 120_000 });

  test('keeps a test that fails on the buggy build and passes on the fixed one', async () => {
    const v = await gate('good', [{ status: 400 }]);
    expect(v.verdict).toBe('verified');
    expect(v.buggy.error).toContain('Received: 201');
  });

  test('rejects a test whose oracle is wrong (it fails on the fixed bank)', async () => {
    expect((await gate('wrong', [{ status: 201 }])).verdict).toBe('wrong-oracle');
  });

  test('rejects a test that does not catch the bug (it passes on the buggy build)', async () => {
    expect((await gate('weak', [{ status_not: 500 }])).verdict).toBe('not-reproduced');
  });
});
