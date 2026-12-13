// ApplyPilot ticket repro. Fails while the bug is present; passes once fixed.
// Run: EXPLORER_TARGET=https://applypilot.kevinvtran.dev npx playwright test -c playwright/explorer/gate.config.ts tickets/applypilot/ap-8-template-postings.spec.ts --reporter=list
import { test, expect } from '@playwright/test';

test('AP-8: "Default Job Template" placeholder postings are not listed', async ({ page }) => {
  await page.goto(new URL('/?q=' + encodeURIComponent('Default Job Template'), process.env.EXPLORER_TARGET).href, { waitUntil: 'networkidle' });
  await expect(page.locator('a[href*="/job/?id="]', { hasText: 'Default Job Template' })).toHaveCount(0);
});
