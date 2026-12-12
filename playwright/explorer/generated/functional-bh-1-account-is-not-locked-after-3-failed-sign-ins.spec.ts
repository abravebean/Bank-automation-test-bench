// Written by the exploratory agent (scripted) from defect BH-1, run 2026-12-12T08-47-49-749Z-scripted.
// Kept only because it FAILED on the build the agent explored and PASSED on the fixed bank.
//   Defect:   Account is not locked after 3 failed sign-ins [high/auth]
//   Expected: Locked (423) for 15 minutes (R2)
//   Actual:   Signed in (200)
import { test, expect } from '@playwright/test';
import { url } from '../support';

test("BH-1: Account is not locked after 3 failed sign-ins", async ({ page }) => {
  const api = page.context().request; // shares the browser's cookies
  await api.post(url("/bank/api/login"), { data: {"username":"jordan","password":"wrong-1"} });
  await api.post(url("/bank/api/login"), { data: {"username":"jordan","password":"wrong-2"} });
  await api.post(url("/bank/api/login"), { data: {"username":"jordan","password":"wrong-3"} });
  const r3 = await api.post(url("/bank/api/login"), { data: {"username":"jordan","password":"jordan_pass"} });

  expect(r3.status()).toBe(423);
});
