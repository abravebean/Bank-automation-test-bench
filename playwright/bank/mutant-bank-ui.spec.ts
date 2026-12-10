// Mutant bank in a real browser: what the UI-side seeded bugs (F07 browser half, F10, F11,
// F12) do on screen, and that the correct bank (BUG_PROFILE off) does none of it.
// Each test starts its own in-process bank, so it never shares state with other tests.
import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { startBank, type RunningBank } from '../support/bug-oracles';

async function signIn(page: Page, bank: RunningBank) {
  await page.goto(`${bank.origin}/bank/`);
  await page.getByTestId('input-username').fill('demo_user');
  await page.getByTestId('input-password').fill('demo_pass');
  await page.getByRole('button', { name: 'Login' }).click();
  await expect(page.getByTestId('account-checking')).toBeVisible();
}

async function openTransfer(page: Page) {
  await page.getByTestId('btn-transfer').click();
  await expect(page.getByTestId('transfer-amount')).toBeVisible();
}

for (const profile of ['off', 'all'] as const) {
  const buggy = profile === 'all';

  test.describe(`BUG_PROFILE=${profile}`, { tag: '@R32' }, () => {
    let bank: RunningBank;
    test.beforeEach(async () => {
      bank = await startBank(profile);
    });
    test.afterEach(async () => {
      await bank.close();
    });

    test(`F07 double-clicking Transfer ${buggy ? 'posts twice' : 'posts once'}`, async ({ page }) => {
      await signIn(page, bank);
      await openTransfer(page);
      await page.getByTestId('transfer-amount').fill('10.00');
      // Hold the first response back, so the second click lands while the first is in flight.
      let posts = 0;
      await page.route('**/bank/api/transfers', async (route) => {
        posts += 1;
        await new Promise((r) => setTimeout(r, 300));
        await route.continue();
      });
      await page.locator('#transfer-submit').dblclick();
      await expect(page.getByTestId('transfer-success')).toBeVisible();
      await page.goto(`${bank.origin}/bank/#/accounts/acc_1001`);
      const debits = page.getByTestId('history-table').locator('td.debit', { hasText: '-$10.00' });
      await expect(debits).toHaveCount(buggy ? 2 : 1);
      expect(posts).toBe(buggy ? 2 : 1);
    });

    test(`F10 a memo with markup ${buggy ? 'is rendered as HTML' : 'is shown as text'}`, async ({ page }) => {
      await signIn(page, bank);
      await openTransfer(page);
      await page.getByTestId('transfer-amount').fill('1.00');
      await page.getByTestId('transfer-memo').fill('<b id="injected">bold</b>');
      await page.locator('#transfer-submit').click();
      await expect(page.getByTestId('transfer-success')).toBeVisible();
      await page.goto(`${bank.origin}/bank/#/accounts/acc_1001`);
      await expect(page.getByTestId('history-table')).toContainText('Transfer to');
      await expect(page.locator('#injected')).toHaveCount(buggy ? 1 : 0);
    });

    test(`F11 the Amount field ${buggy ? 'has no accessible name' : 'is labelled "Amount"'}`, async ({ page }) => {
      await signIn(page, bank);
      await openTransfer(page);
      const results = await new AxeBuilder({ page }).include('#transfer-form').withRules(['label']).analyze();
      expect(results.violations.map((v) => v.id)).toEqual(buggy ? ['label'] : []);
      if (!buggy) await expect(page.getByLabel('Amount')).toBeVisible();
    });

    test(`F12 the receipt ${buggy ? 'swaps' : 'shows'} the new balances`, async ({ page }) => {
      await signIn(page, bank);
      await openTransfer(page);
      await page.getByTestId('transfer-amount').fill('10.00');
      await page.locator('#transfer-submit').click();
      const receipt = page.getByTestId('transfer-success');
      // demo_user: checking $3,250.00 -> $3,240.00, savings $12,400.00 -> $12,410.00
      const from = buggy ? '$12,410.00' : '$3,240.00';
      const to = buggy ? '$3,240.00' : '$12,410.00';
      await expect(receipt).toContainText(`Everyday Checking (new balance ${from})`);
      await expect(receipt).toContainText(`High-Yield Savings (new balance ${to})`);
    });
  });
}
