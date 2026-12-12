// Written by the exploratory agent (scripted) from defect BH-4, run 2026-12-12T08-47-49-749Z-scripted.
// Kept only because it FAILED on the build the agent explored and PASSED on the fixed bank.
//   Defect:   Transfer of $0.29 moves a different amount [high/money]
//   Expected: Exactly 29 cents moved (R6)
//   Actual:   amountCents 28
import { test, expect } from '@playwright/test';
import { url } from '../support';

test("BH-4: Transfer of $0.29 moves a different amount", async ({ page }) => {
  const api = page.context().request; // shares the browser's cookies
  await api.post(url("/bank/api/login"), { data: {"username":"demo_user","password":"demo_pass"} });
  const r1 = await api.post(url("/bank/api/transfers"), { data: {"fromAccountId":"acc_1001","toAccountId":"acc_1003","amount":"0.29"} });

  expect(r1.status()).toBe(201);
  expect((await r1.json())?.["transfer"]?.["amountCents"]).toEqual(29);
});
