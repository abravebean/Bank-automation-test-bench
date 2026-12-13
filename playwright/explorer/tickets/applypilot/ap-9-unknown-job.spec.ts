// ApplyPilot ticket repro. Fails while the bug is present; passes once fixed.
// Run: EXPLORER_TARGET=https://applypilot.kevinvtran.dev npx playwright test -c playwright/explorer/gate.config.ts tickets/applypilot/ap-9-unknown-job.spec.ts --reporter=list
import { test, expect } from '@playwright/test';

test('AP-9: an unknown job id says not found, not "taken down"', async ({ page }) => {
  await page.goto(new URL('/job/?id=doesnotexist123', process.env.EXPLORER_TARGET).href, { waitUntil: 'networkidle' });
  await expect(page.locator('body')).not.toContainText(/took this posting down/i);
  await expect(page.locator('body')).toContainText(/not found/i);
});
