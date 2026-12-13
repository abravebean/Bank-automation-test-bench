// Playwright Test configuration.
//   npm run test:pw    -> UI tests on Chromium, Firefox, WebKit + API tests
//   npm run test:api   -> API, data-integrity and performance tests (no bank credentials needed)
//   npm run test:a11y  -> accessibility tests on the dashboard
//   npm run record -- <name> -> record a new test with Codegen (see scripts/record.js)
import 'dotenv/config';
import path from 'path';
import os from 'os';
import { defineConfig, devices } from '@playwright/test';
import { defineBddProject } from 'playwright-bdd';

// The API tests start the dashboard server on its own port so they never
// collide with a copy you already have running on 3000.
const API_PORT = process.env.API_TEST_PORT || 3199;
const SITE_PORT = process.env.SITE_TEST_PORT || 4199;

// The login specs run against BANK_URL. Without one (no .env, no CI secret), they use the
// built-in Ledgerline demo bank and its demo customer, so they still run instead of skipping.
if (!process.env.BANK_URL) {
  process.env.BANK_URL = `http://localhost:${API_PORT}/bank/`;
  process.env.BANK_USERNAME = 'demo_user';
  process.env.BANK_PASSWORD = 'demo_pass';
}

export default defineConfig({
  testDir: './playwright',
  timeout: 45_000,
  expect: { timeout: 10_000 },
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  workers: process.env.CI ? 2 : undefined,
  reporter: [
    ['list'],
    ['html', { open: process.env.CI ? 'never' : 'on-failure' }],
    // Audit-ready evidence: requirement -> tests -> steps -> screenshots (compliance-report/index.html)
    ['./playwright/reporters/compliance-reporter.ts', { outputDir: 'compliance-report' }],
    // Every run saved to PostgreSQL for the dashboard (no-op without DATABASE_URL).
    ['./playwright/reporters/db-reporter.ts'],
    ...(process.env.CI
      ? ([
          ['junit', { outputFile: 'test-results/junit.xml' }],
          // Raw results, merged across CI jobs into one compliance report (see .github/workflows).
          ['blob', { fileName: `report-${process.env.CI_JOB_ID ?? 'local'}.zip` }],
        ] as const)
      : []),
  ],
  use: {
    headless: process.env.HEADLESS !== 'false',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    video: 'retain-on-failure',
  },
  webServer: [{
    command: 'node server.js',
    url: `http://localhost:${API_PORT}/api/tests`,
    env: {
      ...process.env,
      PORT: String(API_PORT),
      // The Recorder tests use a scripted stand-in for the interactive Codegen window,
      // and save into a temp folder so they never touch playwright/recorded/.
      RECORDER_FAKE_CODEGEN: path.join(__dirname, 'playwright', 'fixtures', 'fake-codegen.js'),
      FAKE_CODEGEN_STEP_MS: '400',
      // Lets bank tests create their own isolated customers (never enabled outside tests).
      DEMO_BANK_TEST_HOOKS: 'true',
      // Ask Ledger answers with the offline mock in tests, even if a real API key is in .env.
      ASK_LEDGER_MODEL: 'mock',
      // Several test files request dashboard runs at the same time; let them all queue
      // (still one browser at a time). The default limits are covered by unit/run-queue.spec.ts.
      MAX_QUEUED_RUNS: '20',
      RECORDINGS_DIR: path.join(os.tmpdir(), `testbench-recordings-${API_PORT}`),
    },
    reuseExistingServer: !process.env.CI,
    timeout: 30_000,
  },
  // The public GitHub Pages site (site/index.html), served the way CI publishes it. Runs nested inside
  // another Playwright run (the Bug Hunt fix loop, baselines) set NO_SITE_SERVER=1: they don't test the
  // site, and a second copy would collide with the parent's server on the same port.
  ...(process.env.NO_SITE_SERVER ? [] : [{
    command: 'npm run -s site:build && node scripts/serve-site.js',
    url: `http://localhost:${SITE_PORT}/`,
    env: { ...process.env, PORT: String(SITE_PORT) },
    reuseExistingServer: !process.env.CI,
    timeout: 30_000,
  }])],
  projects: [
    // Fast unit tests for helper code (no browser, no server needed).
    { name: 'unit', testMatch: 'unit/**/*.spec.ts' },
    // Real Claude API calls (skipped without ANTHROPIC_API_KEY; costs money, never in CI by default).
    { name: 'live', testMatch: 'live/**/*.spec.ts', timeout: 120_000 },
    // Tests recorded with `npm run record` (Playwright Codegen).
    {
      name: 'recorded',
      testMatch: 'recorded/**/*.spec.{ts,js}',
      use: {
        ...devices['Desktop Chrome'],
        launchOptions: { executablePath: process.env.PLAYWRIGHT_CHROMIUM_PATH || undefined },
      },
    },
    {
      name: 'api',
      testMatch: 'api/**/*.spec.ts',
      use: { baseURL: `http://localhost:${API_PORT}` },
    },
    {
      // Ledgerline demo bank: business rules, security, integrity (API) and transfer flows (UI).
      name: 'bank',
      testMatch: 'bank/**/*.spec.ts',
      use: {
        ...devices['Desktop Chrome'],
        baseURL: `http://localhost:${API_PORT}`,
        launchOptions: { executablePath: process.env.PLAYWRIGHT_CHROMIUM_PATH || undefined },
      },
    },
    {
      // Security suite: auth bypass and IDOR (OWASP API Top 10). npm run security:matrix runs it on mutant banks too.
      name: 'security',
      testMatch: 'security/**/*.spec.ts',
      use: { baseURL: `http://localhost:${API_PORT}` },
    },
    {
      name: 'a11y',
      testMatch: 'a11y/**/*.spec.ts',
      use: {
        ...devices['Desktop Chrome'],
        baseURL: `http://localhost:${API_PORT}`,
        launchOptions: { executablePath: process.env.PLAYWRIGHT_CHROMIUM_PATH || undefined },
      },
    },
    {
      name: 'dashboard',
      testMatch: 'dashboard/**/*.spec.ts',
      timeout: 90_000,
      use: {
        ...devices['Desktop Chrome'],
        baseURL: `http://localhost:${API_PORT}`,
        launchOptions: { executablePath: process.env.PLAYWRIGHT_CHROMIUM_PATH || undefined },
      },
    },
    // BDD: Gherkin feature files in features/, step definitions in features/steps/.
    // `npx bddgen` turns each scenario into a Playwright test (in .features-gen/) before a run.
    {
      ...defineBddProject({ name: 'bdd-login', features: 'features/login.feature', steps: 'features/steps/*.ts' }),
      use: {
        ...devices['Desktop Chrome'],
        launchOptions: { executablePath: process.env.PLAYWRIGHT_CHROMIUM_PATH || undefined },
      },
    },
    {
      ...defineBddProject({ name: 'bdd-bank', features: 'features/transfer.feature', steps: 'features/steps/*.ts' }),
      use: {
        ...devices['Desktop Chrome'],
        baseURL: `http://localhost:${API_PORT}`,
        launchOptions: { executablePath: process.env.PLAYWRIGHT_CHROMIUM_PATH || undefined },
      },
    },
    {
      // Cucumber / BDD: the four core bank flows (npm run test:cucumber).
      ...defineBddProject({ name: 'cucumber-bank', features: 'features/bank-flows.feature', steps: 'features/steps/*.ts' }),
      use: {
        ...devices['Desktop Chrome'],
        baseURL: `http://localhost:${API_PORT}`,
        launchOptions: { executablePath: process.env.PLAYWRIGHT_CHROMIUM_PATH || undefined },
      },
    },
    {
      ...defineBddProject({ name: 'bdd-recorder', features: 'features/recorder.feature', steps: 'features/steps/*.ts' }),
      // The recorder handles one recording at a time, so wait for the other Recorder tests to finish.
      dependencies: ['dashboard'],
      use: {
        ...devices['Desktop Chrome'],
        baseURL: `http://localhost:${API_PORT}`,
        launchOptions: { executablePath: process.env.PLAYWRIGHT_CHROMIUM_PATH || undefined },
      },
    },
    {
      name: 'chromium',
      testMatch: 'specs/**/*.spec.ts',
      use: {
        ...devices['Desktop Chrome'],
        // Optional: point at a system Chromium (e.g. in Docker) instead of Playwright's download.
        launchOptions: { executablePath: process.env.PLAYWRIGHT_CHROMIUM_PATH || undefined },
      },
    },
    {
      // The public results page: playground, CI results (mocked with page.route), accessibility.
      name: 'site',
      testMatch: 'site/**/*.spec.ts',
      use: {
        ...devices['Desktop Chrome'],
        baseURL: `http://localhost:${SITE_PORT}`,
        launchOptions: { executablePath: process.env.PLAYWRIGHT_CHROMIUM_PATH || undefined },
      },
    },
    { name: 'firefox', testMatch: 'specs/**/*.spec.ts', use: { ...devices['Desktop Firefox'] } },
    { name: 'webkit', testMatch: 'specs/**/*.spec.ts', use: { ...devices['Desktop Safari'] } },
  ],
});
