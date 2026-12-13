// ApplyPilot ticket repro. Fails while the bug is present; passes once fixed.
// Run: EXPLORER_TARGET=https://applypilot.kevinvtran.dev npx playwright test -c playwright/explorer/gate.config.ts tickets/applypilot/ap-4-mobile-nav.spec.ts --reporter=list
import { test, expect } from '@playwright/test';

test.use({ viewport: { width: 375, height: 812 } });
test('AP-4: a phone user can reach Saved from the top of the page', async ({ page }) => {
  await page.goto(new URL('/', process.env.EXPLORER_TARGET).href, { waitUntil: 'networkidle' });
  const menu = page.getByRole('button', { name: /menu/i });
  if (await menu.isVisible()) await menu.click();
  await expect(page.locator('a:not(footer a):visible', { hasText: /saved/i }).first()).toBeVisible();
});
