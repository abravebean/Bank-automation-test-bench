// The README's "At a glance" numbers, checked against the project itself so they can't
// drift again (they had: 24 requirements listed while the catalog had 31).
import { test, expect } from '@playwright/test';
import { execFileSync } from 'child_process';
import { readFileSync } from 'fs';
import path from 'path';

const root = path.join(__dirname, '..', '..');
const readme = readFileSync(path.join(root, 'README.md'), 'utf8');

/** The number just before `label` in the README's "At a glance" table. */
function readmeCount(label: string): number {
  const glance = readme.slice(readme.indexOf('## At a glance'), readme.indexOf('## Where to look first'));
  const match = glance.match(new RegExp(`(\\d+) ${label}`));
  if (!match) throw new Error(`README "At a glance" has no "<number> ${label}"`);
  return Number(match[1]);
}

/** Every count of `what` the showcase pages state: "694 Playwright tests" or a KPI tile. */
function pageCounts(what: string): number[] {
  return ['case-study.html', 'observatory.html'].flatMap((file) => {
    const text = readFileSync(path.join(root, 'public', 'showcase', file), 'utf8').replace(/<[^>]+>/g, ' ');
    return [...text.matchAll(new RegExp(`(\\d+)\\s+(?:${what})`, 'g'))].map((m) => Number(m[1]));
  });
}

test.describe('README numbers', () => {
  test('the requirement count matches compliance/requirements.json', () => {
    const catalog = JSON.parse(readFileSync(path.join(root, 'compliance', 'requirements.json'), 'utf8'));
    expect(readmeCount('requirements')).toBe(catalog.requirements.length);
    expect(pageCounts('(?:traced )?requirements')).toEqual(Array(3).fill(catalog.requirements.length));
  });

  test('the Playwright test and run counts match playwright test --list', () => {
    test.setTimeout(60_000);
    // Every project except "recorded", whose tests are whatever recordings exist on this machine.
    // Needs the BDD specs generated first (npx bddgen), as CI and the npm scripts do.
    const projects = ['unit', 'api', 'bank', 'security', 'a11y', 'dashboard', 'bdd-login', 'bdd-bank', 'cucumber-bank', 'bdd-recorder', 'chromium', 'firefox', 'webkit'];
    const out = execFileSync(
      process.execPath,
      [require.resolve('@playwright/test/cli'), 'test', '--list', '--reporter=json', ...projects.map((p) => `--project=${p}`)],
      { cwd: root, encoding: 'utf8', env: { ...process.env, CI_JOB_ID: '' }, maxBuffer: 32 * 1024 * 1024 }
    );
    // A test run in three browsers is listed once per browser: count it once as a test.
    type Suite = { specs?: { file: string; line: number; column: number; title: string; tests: unknown[] }[]; suites?: Suite[] };
    const unique = new Set<string>();
    let runs = 0;
    const walk = (s: Suite) => {
      for (const spec of s.specs ?? []) {
        unique.add(`${spec.file}:${spec.line}:${spec.column}:${spec.title}`);
        runs += spec.tests.length;
      }
      (s.suites ?? []).forEach(walk);
    };
    (JSON.parse(out.slice(out.indexOf('{'))).suites as Suite[]).forEach(walk);
    expect({ tests: readmeCount('Playwright tests'), runs: readmeCount('runs across') }).toEqual({ tests: unique.size, runs });
    expect(pageCounts('Playwright (?:\\+ TypeScript )?tests')).toEqual(Array(3).fill(unique.size));
  });
});
