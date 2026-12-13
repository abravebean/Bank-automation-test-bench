// Written by the exploratory agent (scripted) from defect BH-5, run 2026-12-12T08-47-49-749Z-scripted.
// Kept only because it FAILED on the build the agent explored and PASSED on the fixed bank.
//   Defect:   Another customer's transaction history is readable by account id [critical/auth]
//   Expected: 404 Account not found (R4)
//   Actual:   HTTP 200 with Jordan Lee's history
import { test, expect } from '@playwright/test';
import { url } from '../support';

test("BH-5: Another customer's transaction history is readable by account id", async ({ page }) => {
  const api = page.context().request; // shares the browser's cookies
  await api.post(url("/bank/api/login"), { data: {"username":"demo_user","password":"demo_pass"} });
  const r1 = await api.get(url("/bank/api/accounts/acc_1005/transactions"));

  expect(r1.status()).toBe(404);
});
