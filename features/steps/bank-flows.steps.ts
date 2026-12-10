// Step definitions for features/bank-flows.feature (Cucumber / Gherkin).
// Steps only describe intent; every click and locator lives in the Page Objects.
// Transfer and balance steps are shared with transfer.feature (see bank.steps.ts).
import { expect } from '@playwright/test';
import { Given, When, Then } from './fixtures';
import { AccountsPage } from '../../playwright/pages/bank/AccountsPage';
import { HistoryPage } from '../../playwright/pages/bank/HistoryPage';
import { createCustomer } from '../../playwright/support/bank';
import { captureEvidence } from '../../playwright/support/evidence';

/** "$1,000.00" -> 100000 */
function cents(money: string): number {
  return Math.round(Number(money.replace(/[$,]/g, '')) * 100);
}

Given('a Ledgerline customer with {string} in checking and {string} in savings', async ({ request, ctx }, checking: string, savings: string) => {
  // Created through the test-only API, so balances and lockout counters never leak between scenarios.
  ctx.customer = await createCustomer(request, { name: 'Jordan Lee', checkingCents: cents(checking), savingsCents: cents(savings) });
});

Given('I am on the Ledgerline sign-in page', async ({ loginPage }) => {
  await loginPage.goto('/bank/');
  await expect(loginPage.usernameField).toBeVisible();
});

Given('I have signed in as that customer', async ({ loginPage, page, ctx }) => {
  await loginPage.goto('/bank/');
  await loginPage.login(ctx.customer!.username, ctx.customer!.password);
  await expect(new AccountsPage(page).heading).toHaveText('Welcome back, Jordan');
});

When('I sign in as that customer with a wrong password', async ({ loginPage, ctx }) => {
  await loginPage.login(ctx.customer!.username, `${ctx.customer!.password}-wrong`);
});

Then('I see the sign-in error {string}', async ({ loginPage, page, $testInfo }, message: string) => {
  await expect(loginPage.errorMessage).toHaveText(message);
  await captureEvidence(page, $testInfo, 'Sign-in error shown');
});

Then('the checking history shows an available balance of {string}', async ({ page, $testInfo }, balance: string) => {
  const accounts = new AccountsPage(page);
  await accounts.checking.click();
  const history = new HistoryPage(page);
  await expect(history.balance).toHaveText(`Available balance ${balance}`);
  await captureEvidence(page, $testInfo, 'Checking history and available balance');
});
