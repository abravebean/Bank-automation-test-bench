// Write-from-memory drills: one prompt, one short answer. Answers are compared by meaning (the parsed
// code), so quotes, spacing and semicolons don't matter. `accept` lists every right answer; the first is shown.
(function (root, factory) {
  const out = factory(typeof module === 'object' && module.exports ? require('./interpreter.js') : root.LearnInterpreter);
  if (typeof module === 'object' && module.exports) module.exports = out;
  else root.LearnDrills = out;
})(typeof self !== 'undefined' ? self : this, ({ parse }) => {
  const DRILLS = [
    { id: 'import', topic: 'Basics', say: 'Import `test` and `expect` from Playwright.', accept: ["import { test, expect } from '@playwright/test';", "import { expect, test } from '@playwright/test';"] },
    { id: 'goto', topic: 'Basics', say: 'Open the page `/login`.', accept: ["await page.goto('/login');"] },
    { id: 'test', topic: 'Basics', say: 'Write an empty test named `it works` that gets a `page`.', accept: ["test('it works', async ({ page }) => {\n});"] },
    { id: 'before', topic: 'Basics', say: 'Before every test, open the page `/`.', accept: ["test.beforeEach(async ({ page }) => {\n  await page.goto('/');\n});"] },
    { id: 'role', topic: 'Finding and acting', say: 'Click the button named `Login`, by role.', accept: ["await page.getByRole('button', { name: 'Login' }).click();"] },
    { id: 'label', topic: 'Finding and acting', say: 'Type `sam` into the box labelled `Username`.', accept: ["await page.getByLabel('Username').fill('sam');"] },
    { id: 'press', topic: 'Finding and acting', say: 'Press Enter in the box labelled `Password`.', accept: ["await page.getByLabel('Password').press('Enter');"] },
    { id: 'select', topic: 'Finding and acting', say: 'Choose `Savings` in the list labelled `To`.', accept: ["await page.getByLabel('To').selectOption('Savings');", "await page.getByLabel('To').selectOption({ label: 'Savings' });"] },
    { id: 'checkbox', topic: 'Finding and acting', say: 'Tick the checkbox labelled `Remember me`.', accept: ["await page.getByLabel('Remember me').check();", "await page.getByRole('checkbox', { name: 'Remember me' }).check();"] },
    { id: 'row', topic: 'Finding and acting', say: 'In the table row that contains `Sam`, click the button named `Edit`.', accept: ["await page.getByRole('row').filter({ hasText: 'Sam' }).getByRole('button', { name: 'Edit' }).click();", "await page.getByRole('row', { name: 'Sam' }).getByRole('button', { name: 'Edit' }).click();", "await page.getByRole('row', { name: /Sam/ }).getByRole('button', { name: 'Edit' }).click();"] },
    { id: 'nth', topic: 'Finding and acting', say: 'Click the **third** list item, by position.', accept: ["await page.getByRole('listitem').nth(2).click();"] },
    { id: 'upload', topic: 'Finding and acting', say: 'Upload `cv.pdf` with the input labelled `Resume`.', accept: ["await page.getByLabel('Resume').setInputFiles('cv.pdf');"] },
    { id: 'frame', topic: 'Finding and acting', say: 'Inside the iframe `#payment`, type `4242` into the box labelled `Card number`.', accept: ["await page.frameLocator('#payment').getByLabel('Card number').fill('4242');", "await page.locator('#payment').contentFrame().getByLabel('Card number').fill('4242');"] },
    { id: 'visible', topic: 'Checking', say: 'Check that the heading named `Welcome` is showing.', accept: ["await expect(page.getByRole('heading', { name: 'Welcome' })).toBeVisible();"] },
    { id: 'text', topic: 'Checking', say: 'Check that the alert says exactly `Saved`.', accept: ["await expect(page.getByRole('alert')).toHaveText('Saved');"] },
    { id: 'contains', topic: 'Checking', say: 'Check that the alert has `funds` somewhere in its text.', accept: ["await expect(page.getByRole('alert')).toContainText('funds');", "await expect(page.getByRole('alert')).toHaveText(/funds/);"] },
    { id: 'hidden', topic: 'Checking', say: 'Check that the alert is **not** showing.', accept: ["await expect(page.getByRole('alert')).toBeHidden();", "await expect(page.getByRole('alert')).not.toBeVisible();"] },
    { id: 'count', topic: 'Checking', say: 'Check that there are 2 list items.', accept: ["await expect(page.getByRole('listitem')).toHaveCount(2);"] },
    { id: 'url', topic: 'Checking', say: 'Check that the page address matches the pattern `/accounts/`.', accept: ['await expect(page).toHaveURL(/accounts/);'] },
    { id: 'testid', topic: 'Checking', say: 'Check that the element with test id `total` says `$5.00`.', accept: ["await expect(page.getByTestId('total')).toHaveText('$5.00');"] },
    { id: 'disabled', topic: 'Checking', say: 'Check that the button named `Pay` is switched off.', accept: ["await expect(page.getByRole('button', { name: 'Pay' })).toBeDisabled();", "await expect(page.getByRole('button', { name: 'Pay' })).not.toBeEnabled();"] },
    { id: 'response', topic: 'Network and API', say: 'Get `/api/accounts` with `request`, and store the answer as `response`.', accept: ["const response = await request.get('/api/accounts');", "let response = await request.get('/api/accounts');"] },
    { id: 'status', topic: 'Network and API', say: 'Check that the status of `response` is 401.', accept: ['expect(response.status()).toBe(401);', 'expect(response.status()).toEqual(401);'] },
    { id: 'json', topic: 'Network and API', say: 'Read the JSON of `response` and store it as `body`.', accept: ['const body = await response.json();', 'let body = await response.json();'] },
    { id: 'route', topic: 'Network and API', say: 'Answer every call to `**/api/pay` with status 500. Name the parameter `route`.', accept: ["await page.route('**/api/pay', (route) => route.fulfill({ status: 500 }));", "await page.route('**/api/pay', async (route) => {\n  await route.fulfill({ status: 500 });\n});", "await page.route('**/api/pay', async (route) => await route.fulfill({ status: 500 }));", "await page.route('**/api/pay', async (route) => route.fulfill({ status: 500 }));", "await page.route('**/api/pay', (route) => {\n  route.fulfill({ status: 500 });\n});"] },
    { id: 'wait-response', topic: 'Network and API', say: 'Start waiting for an answer from `**/api/pay`, **without** `await`. Store it as `responsePromise`.', accept: ["const responsePromise = page.waitForResponse('**/api/pay');"] },
    { id: 'new', topic: 'Structure and special cases', say: 'Make a `LoginPage` object from `page` and store it as `loginPage`.', accept: ['const loginPage = new LoginPage(page);'] },
    { id: 'popup', topic: 'Structure and special cases', say: 'Start waiting for a new tab to open, **without** `await`. Store it as `popupPromise`.', accept: ["const popupPromise = page.waitForEvent('popup');"] },
    { id: 'dialog', topic: 'Structure and special cases', say: 'Accept every browser pop-up dialog. Name the parameter `dialog`.', accept: ["page.on('dialog', (dialog) => dialog.accept());", "page.on('dialog', async (dialog) => {\n  await dialog.accept();\n});", "page.on('dialog', async (dialog) => await dialog.accept());", "page.on('dialog', async (dialog) => dialog.accept());"] },
    { id: 'storage', topic: 'Structure and special cases', say: 'Save the signed-in state of the page\'s context to `auth.json`.', accept: ["await page.context().storageState({ path: 'auth.json' });"] },
  ];

  const shape = (node) =>
    JSON.stringify(node, (key, v) => {
      if (['start', 'end', 'loc', 'raw', 'sourceType'].includes(key)) return undefined;
      if (v?.type === 'TemplateLiteral' && !v.expressions.length) return { type: 'Literal', value: v.quasis[0].value.cooked };
      if (v?.type === 'EmptyStatement') return undefined;
      return v;
    });

  /** @returns {{ ok: boolean, message?: string }} */
  function checkDrill(drill, typed) {
    let mine;
    try {
      mine = shape(parse(typed));
    } catch (err) {
      return { ok: false, message: err.message };
    }
    if (drill.accept.some((a) => shape(parse(a)) === mine)) return { ok: true };
    const wants = /\bawait\b/.test(drill.accept[0]);
    if (wants && !/\bawait\b/.test(typed)) return { ok: false, message: 'Something here takes time. Which word makes the test wait for it?' };
    if (!wants && /\bawait\b/.test(typed)) return { ok: false, message: 'Close. This one doesn\'t need `await`.' };
    return { ok: false };
  }

  return { DRILLS, checkDrill };
});
