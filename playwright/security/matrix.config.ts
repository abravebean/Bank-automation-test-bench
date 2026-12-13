// Runs the security suite against one bank given by SECURITY_BASE_URL (a fresh server started
// by scripts/security-matrix.js), with no web server of its own.
import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: '.',
  testMatch: '**/*.spec.ts',
  timeout: 60_000,
  retries: 0,
  reporter: [['json']],
  use: { baseURL: process.env.SECURITY_BASE_URL },
});
