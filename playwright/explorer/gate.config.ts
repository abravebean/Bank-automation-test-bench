// Runs exploratory-agent specs against one bank (EXPLORER_TARGET), no web server of its own.
// Used by lib/explorer/verify.js: npm run explore / npm run test:explorer.
import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: '.',
  testMatch: ['candidates/**/*.spec.ts', 'generated/**/*.spec.ts', 'tickets/**/*.spec.ts'],
  timeout: 90_000,
  expect: { timeout: 10_000 },
  retries: 0,
  workers: 1,
  reporter: [['json']],
  use: {
    ...devices['Desktop Chrome'],
    headless: true,
    launchOptions: { executablePath: process.env.PLAYWRIGHT_CHROMIUM_PATH || undefined },
  },
});
