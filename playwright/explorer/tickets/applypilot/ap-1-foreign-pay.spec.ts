// ApplyPilot ticket repro. Fails while the bug is present; passes once fixed.
// Run: EXPLORER_TARGET=https://applypilot.kevinvtran.dev npx playwright test -c playwright/explorer/gate.config.ts tickets/applypilot/ap-1-foreign-pay.spec.ts --reporter=list
import { test, expect } from '@playwright/test';

test('AP-1: Mexico City role does not show $950k as US dollars', async ({ page }) => {
  await page.goto(new URL('/job/?id=1i9rlyb04ivdfl', process.env.EXPLORER_TARGET).href, { waitUntil: 'networkidle' });
  await expect(page.locator('body')).not.toContainText('$950k');
});
