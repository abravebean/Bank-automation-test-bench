// Written by the exploratory agent (scripted) from defect BH-2, run 2026-12-12T08-47-49-749Z-scripted.
// Kept only because it FAILED on the build the agent explored and PASSED on the fixed bank.
//   Defect:   Sign-in error reveals whether a username exists [medium/auth]
//   Expected: Same "Invalid username or password" message (R1)
//   Actual:   Different messages: {"error":"No account found with that username"} vs {"error":"Incorrect password"}
import { test, expect } from '@playwright/test';
import { url } from '../support';

test("BH-2: Sign-in error reveals whether a username exists", async ({ page }) => {
  const api = page.context().request; // shares the browser's cookies
  const r0 = await api.post(url("/bank/api/login"), { data: {"username":"no_such_user_x","password":"whatever"} });
  const r1 = await api.post(url("/bank/api/login"), { data: {"username":"demo_user","password":"wrong-password"} });

  expect(await r1.text()).toBe(await r0.text());
});
