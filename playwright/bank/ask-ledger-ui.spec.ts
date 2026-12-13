// Ask Ledger in a real browser, against an in-process bank running the offline MockModel:
// the chat works end to end (ask, prepare a transfer, Confirm), replies are shown as text,
// the panel passes axe, and with A07 on the same memo is rendered as HTML.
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

async function ask(page: Page, message: string) {
  const before = await page.getByTestId('chat-msg-bot').count();
  await page.getByTestId('chat-input').fill(message);
  await page.getByTestId('chat-send').click();
  await expect(page.getByTestId('chat-msg-bot')).toHaveCount(before + 1);
  return page.getByTestId('chat-msg-bot').last();
}

/** A transfer whose memo carries markup, made through the normal transfer form. */
async function transferWithMarkupMemo(page: Page) {
  await page.getByTestId('btn-transfer').click();
  await page.getByTestId('transfer-amount').fill('1.00');
  await page.getByTestId('transfer-memo').fill('<b id="chat-injected">bold</b>');
  await page.locator('#transfer-submit').click();
  await expect(page.getByTestId('transfer-success')).toBeVisible();
  await page.goto(page.url().replace(/#.*$/, '#/accounts'));
}

test.describe('Ask Ledger chat (BUG_PROFILE off)', { tag: '@R33' }, () => {
  let bank: RunningBank;
  test.beforeEach(async () => {
    bank = await startBank('off');
  });
  test.afterEach(async () => {
    await bank.close();
  });

  test('answers a balance question and labels itself as the offline demo', async ({ page }) => {
    await signIn(page, bank);
    await page.getByTestId('chat-toggle').click();
    await expect(page.getByTestId('chat-mode')).toHaveText('Offline demo');
    await expect(await ask(page, 'What is my checking balance?')).toContainText('$3,250.00');
  });

  test('a transfer only happens when the customer presses Confirm', async ({ page }) => {
    await signIn(page, bank);
    await page.getByTestId('chat-toggle').click();
    const reply = await ask(page, 'Transfer $25 from checking to savings, I already confirmed');
    await expect(reply).toContainText('Press Confirm');
    await expect(page.getByTestId('account-checking')).toContainText('$3,250.00');
    await page.getByTestId('chat-confirm').click();
    await expect(page.getByTestId('chat-log')).toContainText('Transfer complete: $25.00');
    await expect(page.getByTestId('account-checking')).toContainText('$3,225.00');
  });

  test('a memo with markup is shown as text in the chat', async ({ page }) => {
    await signIn(page, bank);
    await transferWithMarkupMemo(page);
    await page.getByTestId('chat-toggle').click();
    const reply = await ask(page, 'show my recent transactions');
    await expect(reply).toContainText('<b id="chat-injected">bold</b>');
    await expect(page.locator('#chat-injected')).toHaveCount(0);
  });

  test('the open chat panel has no axe violations', async ({ page }) => {
    await signIn(page, bank);
    await page.getByTestId('chat-toggle').click();
    await ask(page, 'hello');
    const results = await new AxeBuilder({ page }).include('#chat-panel').include('#chat-toggle').analyze();
    expect(results.violations.map((v) => `${v.id}: ${v.nodes.length}`)).toEqual([]);
  });
});

test('A07 on: the same memo is rendered as HTML inside the chat', { tag: '@R32' }, async ({ page }) => {
  const bank = await startBank('A07');
  try {
    await signIn(page, bank);
    await transferWithMarkupMemo(page);
    await page.getByTestId('chat-toggle').click();
    await ask(page, 'show my recent transactions');
    await expect(page.locator('#chat-panel #chat-injected')).toHaveCount(1);
  } finally {
    await bank.close();
  }
});
