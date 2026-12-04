// Saves every Playwright Test run to PostgreSQL (suite_runs + test_results), so the
// dashboard can report on real regression results, not only runs started from the UI.
//
// - Does nothing without DATABASE_URL, or with RESULTS_DB=off.
// - Never fails or slows the test run: a database problem is logged and ignored.
// - Writes the whole run in one transaction after the last test finishes.
// - Records the first attempt's status, so a test that only passed on retry stays visible.
// - Error text goes through the same credential redaction as the compliance report.
import path from 'path';
import { randomUUID } from 'crypto';
import type { FullConfig, FullResult, Reporter, Suite, TestCase } from '@playwright/test/reporter';
import { redact } from './compliance-reporter';

// eslint-disable-next-line @typescript-eslint/no-require-imports
const db = require('../../lib/db');

export type Outcome = 'passed' | 'failed' | 'flaky' | 'skipped';

export interface ResultRow {
  testKey: string;
  title: string;
  file: string;
  project: string;
  tags: string[];
  outcome: Outcome;
  attempts: number;
  firstAttemptStatus: string | null;
  durationMs: number;
  errorMessage: string | null;
}

const OUTCOME: Record<ReturnType<TestCase['outcome']>, Outcome> = {
  expected: 'passed',
  unexpected: 'failed',
  flaky: 'flaky',
  skipped: 'skipped',
};

const MAX_ERROR_CHARS = 2000;

function stripAnsi(s: string): string {
  // eslint-disable-next-line no-control-regex
  return s.replace(/\u001b\[[0-9;]*m/g, '');
}

/** Maps a finished Playwright test to one test_results row. Pure: no I/O. */
export function toResultRow(test: TestCase, rootDir: string, secrets?: string[]): ResultRow {
  // titlePath(): ['', project, file, ...describe blocks, test title]
  const [, project = '', , ...titles] = test.titlePath();
  const file = path.relative(rootDir, test.location.file).split(path.sep).join('/');
  const title = redact(titles.join(' › '), secrets);
  const lastError = [...test.results].reverse().find((r) => r.errors.length)?.errors[0];
  const message = lastError ? redact(stripAnsi(lastError.message ?? lastError.value ?? 'Unknown error'), secrets) : null;
  return {
    testKey: `${project} › ${file} › ${title}`,
    title,
    file,
    project,
    tags: test.tags,
    outcome: OUTCOME[test.outcome()],
    attempts: test.results.length,
    firstAttemptStatus: test.results[0]?.status ?? null,
    durationMs: test.results.reduce((sum, r) => sum + Math.max(0, Math.round(r.duration)), 0),
    errorMessage: message && message.length > MAX_ERROR_CHARS ? `${message.slice(0, MAX_ERROR_CHARS)}…` : message,
  };
}

export default class DbReporter implements Reporter {
  private rootDir = process.cwd();
  private suite?: Suite;
  private startedAt = new Date();

  printsToStdio(): boolean {
    return false;
  }

  onBegin(config: FullConfig, suite: Suite): void {
    this.rootDir = config.rootDir;
    this.suite = suite;
    this.startedAt = new Date();
  }

  async onEnd(result: FullResult): Promise<void> {
    if (!process.env.DATABASE_URL || process.env.RESULTS_DB === 'off' || !this.suite) return;
    const tests = this.suite.allTests();
    // Nothing executed (e.g. `--list`): there is no run to record.
    if (!tests.some((t) => t.results.length)) return;

    const rows = tests.map((t) => toResultRow(t, this.rootDir));
    const env = process.env;
    try {
      if (!(await db.init())) return;
      await db.recordSuiteRun(
        {
          id: randomUUID(),
          source: env.CI ? 'ci' : 'local',
          status: result.status,
          startedAt: this.startedAt,
          durationMs: Math.max(0, Math.round(result.duration)),
          commitSha: env.GITHUB_SHA ?? null,
          branch: env.GITHUB_HEAD_REF || env.GITHUB_REF_NAME || null,
          ciJob: env.CI_JOB_ID ?? null,
        },
        rows
      );
    } catch (err) {
      console.error(`[db-reporter] Could not save results: ${(err as Error).message}`);
    } finally {
      await db.close().catch(() => {});
    }
  }
}
