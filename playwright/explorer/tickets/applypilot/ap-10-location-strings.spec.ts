// ApplyPilot ticket repro. Fails while the bug is present; passes once fixed.
// Run: EXPLORER_TARGET=https://applypilot.kevinvtran.dev npx playwright test -c playwright/explorer/gate.config.ts tickets/applypilot/ap-10-location-strings.spec.ts --reporter=list
import { test, expect } from '@playwright/test';

test('AP-10: locations are not repeated within one string', async ({ page }) => {
  await page.goto(new URL('/', process.env.EXPLORER_TARGET).href, { waitUntil: 'networkidle' });
  await expect(page.locator('body')).not.toContainText(/(\b[A-Z][a-z]+(?: [A-Z][a-z]+)*, United States), \1/);
});
