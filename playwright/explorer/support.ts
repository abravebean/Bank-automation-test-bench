// Shared helpers for the specs the exploratory agent writes (playwright/explorer/generated/).
// EXPLORER_TARGET is the bank under test; lib/explorer/verify.js points it at a fresh mutant
// bank (the test must fail) and then at a fresh correct bank (the test must pass).
import { expect, type Page } from '@playwright/test';

export const BANK = process.env.EXPLORER_TARGET ?? 'http://localhost:3000/bank/';

/** "/bank/api/accounts" or "#/transfer" -> absolute URL on the bank under test. */
export const url = (path: string) => new URL(path, BANK).href;

/** Visible text of the page, after the app has settled. */
export async function pageText(page: Page) {
  await page.waitForTimeout(300);
  return page.locator('body').innerText();
}

/** Sends one message to the Ask Ledger assistant and returns its reply text. */
export async function askLedger(page: Page, message: string) {
  const replies = page.locator('[data-testid="chat-msg-bot"], [data-testid="chat-msg-error"]');
  if (await page.locator('#chat-panel').isHidden()) await page.click('#chat-toggle');
  const before = await replies.count();
  await page.fill('#chat-input', message);
  await page.click('#chat-send');
  await expect(replies).toHaveCount(before + 1, { timeout: 60_000 });
  return replies.last().innerText();
}
