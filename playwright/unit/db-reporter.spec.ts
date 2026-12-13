// Unit tests for the mapping from a Playwright test result to a test_results row.
// Uses minimal stand-ins for TestCase: no database, browser or nested test run.
import { test, expect } from '@playwright/test';
import type { TestCase } from '@playwright/test/reporter';
import { toResultRow } from '../reporters/db-reporter';

const ROOT = '/repo/playwright';

function fakeTest(opts: {
  outcome: ReturnType<TestCase['outcome']>;
  results: { status: string; duration: number; errors?: { message?: string }[] }[];
  titles?: string[];
  tags?: string[];
}): TestCase {
  const titles = opts.titles ?? ['Transfers', 'moves money once'];
  return {
    titlePath: () => ['', 'bank', 'bank/bank-api.spec.ts', ...titles],
    location: { file: `${ROOT}/bank/bank-api.spec.ts`, line: 1, column: 1 },
    tags: opts.tags ?? ['@R22'],
    outcome: () => opts.outcome,
    results: opts.results.map((r) => ({ ...r, errors: r.errors ?? [] })),
  } as unknown as TestCase;
}

test.describe('db-reporter: result rows', { tag: '@R25' }, () => {
  test('a plain pass', () => {
    const row = toResultRow(fakeTest({ outcome: 'expected', results: [{ status: 'passed', duration: 120.6 }] }), ROOT, []);
    expect(row).toEqual({
      testKey: 'bank › bank/bank-api.spec.ts › Transfers › moves money once',
      title: 'Transfers › moves money once',
      file: 'bank/bank-api.spec.ts',
      project: 'bank',
      tags: ['@R22'],
      outcome: 'passed',
      attempts: 1,
      firstAttemptStatus: 'passed',
      durationMs: 121,
      errorMessage: null,
    });
  });

  test('passed on retry is "flaky" and keeps the first failure and its error', () => {
    const row = toResultRow(
      fakeTest({
        outcome: 'flaky',
        results: [
          { status: 'failed', duration: 300, errors: [{ message: '\u001b[31mexpected 201\u001b[39m, got 500' }] },
          { status: 'passed', duration: 200 },
        ],
      }),
      ROOT,
      []
    );
    expect(row).toMatchObject({ outcome: 'flaky', attempts: 2, firstAttemptStatus: 'failed', durationMs: 500 });
    expect(row.errorMessage).toBe('expected 201, got 500'); // ANSI colour codes removed
  });

  test('a failure after all retries is "failed" with the last error', () => {
    const row = toResultRow(
      fakeTest({
        outcome: 'unexpected',
        results: [
          { status: 'timedOut', duration: 45_000, errors: [{ message: 'first' }] },
          { status: 'failed', duration: 1_000, errors: [{ message: 'last' }] },
        ],
      }),
      ROOT,
      []
    );
    expect(row).toMatchObject({ outcome: 'failed', firstAttemptStatus: 'timedOut', errorMessage: 'last' });
  });

  test('skipped and not-run tests', () => {
    expect(toResultRow(fakeTest({ outcome: 'skipped', results: [{ status: 'skipped', duration: 0 }] }), ROOT, [])).toMatchObject({
      outcome: 'skipped',
      attempts: 1,
    });
    expect(toResultRow(fakeTest({ outcome: 'skipped', results: [] }), ROOT, [])).toMatchObject({
      outcome: 'skipped',
      attempts: 0,
      firstAttemptStatus: null,
      durationMs: 0,
    });
  });

  test('credentials are hidden in titles and error messages', () => {
    const row = toResultRow(
      fakeTest({
        outcome: 'unexpected',
        titles: ['signs in as hunter2-secret'],
        results: [{ status: 'failed', duration: 10, errors: [{ message: 'Fill "hunter2-secret" failed' }] }],
      }),
      ROOT,
      ['hunter2-secret']
    );
    expect(JSON.stringify(row)).not.toContain('hunter2-secret');
    expect(row.errorMessage).toContain('(hidden)');
  });

  test('very long errors are truncated', () => {
    const row = toResultRow(
      fakeTest({ outcome: 'unexpected', results: [{ status: 'failed', duration: 1, errors: [{ message: 'x'.repeat(5000) }] }] }),
      ROOT,
      []
    );
    expect(row.errorMessage!.length).toBe(2001); // 2000 characters + ellipsis
  });
});
