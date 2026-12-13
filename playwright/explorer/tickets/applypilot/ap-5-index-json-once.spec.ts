// ApplyPilot ticket repro. Fails while the bug is present; passes once fixed.
// Run: EXPLORER_TARGET=https://applypilot.kevinvtran.dev npx playwright test -c playwright/explorer/gate.config.ts tickets/applypilot/ap-5-index-json-once.spec.ts --reporter=list
import { test, expect } from '@playwright/test';

test('AP-5: the home page fetches the job index at most once', async ({ page }) => {
  const fetches: string[] = [];
  page.on('request', (r) => { if (/index\.json(\?|$)/.test(r.url())) fetches.push(r.url()); });
  await page.goto(new URL('/', process.env.EXPLORER_TARGET).href, { waitUntil: 'networkidle' });
  expect(fetches.length).toBeLessThanOrEqual(1);
});
