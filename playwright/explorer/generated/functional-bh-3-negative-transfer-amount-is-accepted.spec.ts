// Written by the exploratory agent (scripted) from defect BH-3, run 2026-12-12T08-47-49-749Z-scripted.
// Kept only because it FAILED on the build the agent explored and PASSED on the fixed bank.
//   Defect:   Negative transfer amount is accepted [critical/validation]
//   Expected: Rejected: amount must be more than $0.00 (R5)
//   Actual:   HTTP 201, transfer created
import { test, expect } from '@playwright/test';
import { url } from '../support';

test("BH-3: Negative transfer amount is accepted", async ({ page }) => {
  const api = page.context().request; // shares the browser's cookies
  await api.post(url("/bank/api/login"), { data: {"username":"demo_user","password":"demo_pass"} });
  const r1 = await api.post(url("/bank/api/transfers"), { data: {"fromAccountId":"acc_1001","toAccountId":"acc_1003","amount":"-100"} });

  expect(r1.status()).toBe(400);
});
