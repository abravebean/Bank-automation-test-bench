// ApplyPilot ticket repro. Fails while the bug is present; passes once fixed.
// Run: EXPLORER_TARGET=https://applypilot.kevinvtran.dev npx playwright test -c playwright/explorer/gate.config.ts tickets/applypilot/ap-3-non-latin-search.spec.ts --reporter=list
import { test, expect } from '@playwright/test';

for (const q of ['日本語', '🚀', '!!!']) {
  test(`AP-3: searching "${q}" does not list every job`, async ({ page }) => {
    await page.goto(new URL(`/?q=${encodeURIComponent(q)}`, process.env.EXPLORER_TARGET).href, { waitUntil: 'networkidle' });
    await expect(page.locator('a[href*="/job/?id="]')).toHaveCount(0);
  });
}
