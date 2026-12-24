// Lessons 11 to 18: what Playwright interviews ask beyond the basics. Same format as lessons.js, plus:
// needs may use `code` (a pattern the source must contain) or `without` (one it must not).
(function (root, factory) {
  const lessons = factory();
  if (typeof module === 'object' && module.exports) module.exports = lessons;
  else root.LEARN_LESSONS.push(...lessons);
})(typeof self !== 'undefined' ? self : this, () => {
  const IMPORT = "import { test, expect } from '@playwright/test';\n\n";
  const BANK = 'https://bank.kevinvtran.dev/bank/';
  const SIGN_IN = `  await page.goto('${BANK}');
  await page.getByLabel('Username').fill('demo_user');
  await page.getByLabel('Password').fill('demo_pass');
  await page.getByRole('button', { name: 'Login' }).click();`;
  const BEFORE = `test.beforeEach(async ({ page }) => {\n${SIGN_IN}\n});\n\n`;
  const TEXT = ['expect.toHaveText', 'expect.toContainText'];

  const LOGIN_PAGE = `class LoginPage {
  constructor(page) {
    this.page = page;
    this.username = page.getByLabel('Username');
    this.password = page.getByLabel('Password');
    this.loginButton = page.getByRole('button', { name: 'Login' });
  }

  async goto() {
    await this.page.goto('${BANK}');
  }
`;
  const PAGE_TESTS = `test('a customer can sign in', async ({ page }) => {
  const loginPage = new LoginPage(page);
  await loginPage.goto();
  await loginPage.signIn('demo_user', 'demo_pass');
  await expect(page.getByRole('heading', { name: 'Welcome back' })).toBeVisible();
});

test('a stranger cannot sign in', async ({ page }) => {
  const loginPage = new LoginPage(page);
  await loginPage.goto();
  await loginPage.signIn('guest' + Date.now(), 'wrong');
  await expect(page.getByRole('alert')).toHaveText('Invalid username or password');
});
`;

  return [
    {
      id: 'pick-one',
      title: 'Pick one from many',
      minutes: 8,
      goal: 'Find the right row or card when several look the same.',
      teach: [
        'Real pages repeat things: ten products, ten rows, ten Delete buttons. Interviewers love this one: "click the button in **this** row".',
        '`filter` keeps only the matches that contain some text. Then you keep going from there, inside that one match.',
        { code: "const savings = page.getByRole('listitem').filter({ hasText: 'Savings' });\nawait expect(savings).toContainText('$12,400.00');\nawait savings.getByRole('link').click();" },
        'Read it as: of all the list items, keep the one that says Savings. Check it. Then click the link **inside** it.',
        '`first()`, `last()` and `nth(2)` pick by position. They work, but they break when the order changes. `nth` counts from 0. Say this in an interview: "I filter by what the user sees, and only use position when order is the thing I\'m testing."',
      ],
      words: [['filter', 'Keep only the matches that fit.'], ['chaining', 'Look for something inside another match.'], ['nth(0)', 'The first match. Counting starts at 0.']],
      quiz: { q: 'A table has 20 rows, each with an Edit button. How do you click the one for Sam?', options: ["page.getByRole('button', { name: 'Edit' }).nth(4)", "page.getByRole('row').filter({ hasText: 'Sam' }).getByRole('button', { name: 'Edit' })", "page.getByText('Sam').click()"], answer: 1, why: 'It finds Sam\'s row first, then the button inside it. It still works if the rows are sorted differently.' },
      task: 'You are signed in. Use `filter` to find the **Savings** list item and check it shows `$12,400.00`. Then click the link inside it, and check that the table row with **Opening deposit** also shows `$12,400.00`.',
      starter: `${IMPORT}${BEFORE}test('savings shows its balance and history', async ({ page }) => {\n  // TODO: find the Savings list item\n  // TODO: check its balance\n  // TODO: click the link inside it\n  // TODO: check the "Opening deposit" row\n});\n`,
      solution: `${IMPORT}${BEFORE}test('savings shows its balance and history', async ({ page }) => {\n  const savings = page.getByRole('listitem').filter({ hasText: 'Savings' });\n  await expect(savings).toContainText('$12,400.00');\n  await savings.getByRole('link').click();\n  const deposit = page.getByRole('row').filter({ hasText: 'Opening deposit' });\n  await expect(deposit).toContainText('$12,400.00');\n});\n`,
      hints: ['The example above has the first three lines.', 'A table row has the role `row`. Filter it the same way, with `hasText: \'Opening deposit\'`.', "The last two lines: `const deposit = page.getByRole('row').filter({ hasText: 'Opening deposit' });` and `await expect(deposit).toContainText('$12,400.00');`"],
      needs: [{ say: 'Uses filter', code: /\.filter\(/ }, { say: 'Checks two texts', call: TEXT, min: 2 }, { say: 'Opens the account', call: ['click'], min: 2 }],
      plants: [{ bug: 'savings-balance-wrong', say: 'a bank that shows the wrong savings balance' }],
      done: 'This pattern answers most "how would you find this row?" questions.',
    },
    {
      id: 'flaky',
      title: 'Fix a flaky test',
      minutes: 8,
      goal: 'Explain why a test is flaky, then fix it the right way.',
      teach: [
        '"How do you handle flaky tests?" is a very common interview question. A flaky test sometimes passes and sometimes fails with no code change. The usual cause is **timing**.',
        'Compare these two checks. They look the same, but they are not.',
        { code: "// Looks once, right now. Flaky.\nexpect(await page.getByRole('heading', { name: 'Welcome back' }).isVisible()).toBe(true);\n\n// Keeps looking until it's true, or time runs out. Reliable.\nawait expect(page.getByRole('heading', { name: 'Welcome back' })).toBeVisible();" },
        '`isVisible()` answers yes or no **immediately**. If the page is still loading, the answer is no. `toBeVisible()` is a **web-first assertion**: it retries for up to 5 seconds.',
        'People often "fix" this with `waitForTimeout(3000)`. That is the wrong answer. It is slow when the page is fast, and still fails when the page is slow.',
        'A good interview answer: "I open the trace to see what happened, find the race, and replace the one-time read or fixed wait with a web-first assertion. Retries show me flakiness, but they don\'t fix it."',
      ],
      words: [['web-first', 'A check that retries until it is true.'], ['race', 'The test and the page run at the same time, and the test wins.'], ['trace', 'A recording of every step, with page snapshots.']],
      quiz: { q: 'What is wrong with `await page.waitForTimeout(3000)`?', options: ['It only works in Chrome', 'It is slow, and still fails if the page takes longer', 'Nothing, it is best practice'], answer: 1, why: 'Wait for the thing you need, not for a number of seconds.' },
      task: 'This test fails because it looks too early. Replace both one-time checks with web-first assertions, and delete the fixed wait.',
      starter: `${IMPORT}test('the transfer page opens', async ({ page }) => {\n${SIGN_IN}\n  expect(await page.getByRole('heading', { name: 'Welcome back' }).isVisible()).toBe(true);\n  await page.getByRole('link', { name: 'Transfer money' }).click();\n  await page.waitForTimeout(3000);\n  expect(await page.getByLabel('Amount').isVisible()).toBe(true);\n});\n`,
      solution: `${IMPORT}test('the transfer page opens', async ({ page }) => {\n${SIGN_IN}\n  await expect(page.getByRole('heading', { name: 'Welcome back' })).toBeVisible();\n  await page.getByRole('link', { name: 'Transfer money' }).click();\n  await expect(page.getByLabel('Amount')).toBeVisible();\n});\n`,
      hints: ['Move `await` to the front, take out `.isVisible()`, and end with `.toBeVisible()`.', "The first one becomes `await expect(page.getByRole('heading', { name: 'Welcome back' })).toBeVisible();`", "Delete the `waitForTimeout` line. The last check is `await expect(page.getByLabel('Amount')).toBeVisible();`"],
      needs: [{ say: 'Has two web-first checks', call: ['expect.toBeVisible'], min: 2 }, { say: 'Has no fixed wait', without: /waitForTimeout/ }, { say: 'Has no one-time isVisible() check', without: /isVisible\(/ }],
      plants: [{ bug: 'login-broken', say: 'a bank where sign-in is broken' }],
      done: 'You can now explain flakiness and show the fix. That is a real interview answer.',
    },
    {
      id: 'data',
      title: 'One test, many inputs',
      minutes: 8,
      goal: 'Test several bad amounts without copying the test.',
      teach: [
        'Testers think about **edges**: zero, negative, too many decimals, more than you have. Each deserves a test, but copying the same six lines four times doesn\'t scale.',
        'Put the inputs in a list and loop over it. Each time round, the loop makes **a new test with its own name**.',
        { code: "const cases = [\n  { amount: '0', message: 'Amount must be more than $0.00' },\n  { amount: '99999', message: 'Insufficient funds' },\n];\n\nfor (const { amount, message } of cases) {\n  test(`refuses an amount of ${amount}`, async ({ page }) => {\n    await page.getByLabel('Amount').fill(amount);\n    await expect(page.getByRole('alert')).toContainText(message);\n  });\n}" },
        'Text in backticks can hold values: `${amount}` becomes 0, then 99999. The names must be different, or Playwright refuses to run the file.',
        'Why not put the loop **inside** one test? Because the first failure would stop the rest, and the report would show one red test instead of telling you which amount broke.',
        'Interview words for this: **data-driven** or **parameterized** tests, and **boundary values** for the edges.',
      ],
      words: [['data-driven', 'One test body, many inputs.'], ['boundary value', 'An input right at the edge, like 0.'], ['`${ }`', 'Puts a value inside backtick text.']],
      quiz: { q: 'You loop over 4 inputs outside `test()`. How many tests are in the report?', options: ['1', '4', 'It depends on the browser'], answer: 1, why: 'Each time round the loop calls test() again, so you get 4 separate results.' },
      task: 'The loop is ready with one case. Add two more: `-5` and `1.234`. The bank answers both with a message that contains **Enter an amount like**. Then finish the test: fill the amount, click **Transfer**, and check the alert.',
      starter: `${IMPORT}const cases = [\n  { amount: '0', message: 'Amount must be more than $0.00' },\n  // TODO: add -5 and 1.234\n];\n\n${BEFORE}for (const { amount, message } of cases) {\n  test(\`refuses an amount of \${amount}\`, async ({ page }) => {\n    await page.getByRole('link', { name: 'Transfer money' }).click();\n    // TODO: fill in the amount\n    // TODO: click Transfer\n    // TODO: check the alert contains the message\n  });\n}\n`,
      solution: `${IMPORT}const cases = [\n  { amount: '0', message: 'Amount must be more than $0.00' },\n  { amount: '-5', message: 'Enter an amount like' },\n  { amount: '1.234', message: 'Enter an amount like' },\n];\n\n${BEFORE}for (const { amount, message } of cases) {\n  test(\`refuses an amount of \${amount}\`, async ({ page }) => {\n    await page.getByRole('link', { name: 'Transfer money' }).click();\n    await page.getByLabel('Amount').fill(amount);\n    await page.getByRole('button', { name: 'Transfer' }).click();\n    await expect(page.getByRole('alert')).toContainText(message);\n  });\n}\n`,
      hints: ["Copy the first case, and keep the quotes: `{ amount: '-5', message: 'Enter an amount like' },`", 'Inside the test, use the variables without quotes: `.fill(amount)` and `.toContainText(message)`.', "The check: `await expect(page.getByRole('alert')).toContainText(message);`"],
      needs: [{ say: 'Makes three tests', call: ['test'], min: 3 }, { say: 'Checks the message each time', call: TEXT, min: 3 }, { say: 'Uses a loop', code: /for\s*\(|\.forEach\(/ }],
      plants: [{ bug: 'negative-accepted', say: 'a bank that accepts negative amounts' }],
      done: 'Three tests from one body, and one of them caught a real kind of banking bug.',
    },
    {
      id: 'page-object',
      title: 'Page objects',
      minutes: 10,
      goal: 'Put a page in a class, so tests read like plain steps.',
      teach: [
        'The **Page Object Model** puts everything about one page in one class: how to find things on it, and what you can do there. Tests then read like plain steps.',
        `A **class** is a recipe for making objects. You need four things: \`class\` names the recipe, \`constructor\` runs when you make one, \`this\` means "the object itself", and \`new\` makes one.`,
        { code: `${LOGIN_PAGE}}\n\ntest('the login page opens', async ({ page }) => {\n  const loginPage = new LoginPage(page);\n  await loginPage.goto();\n  await expect(loginPage.loginButton).toBeVisible();\n});` },
        'Locators can be stored in the constructor because a locator doesn\'t search until you use it.',
        '**Why use it?** If the Login button changes, you fix one line in the class instead of forty tests. **What goes wrong?** Classes that grow huge, or that hide the checks. Keep the `expect` about the result in the test, so a reader can see what is being tested.',
        'In a real project the class lives in its own file, such as `pages/login-page.js`, and tests import it.',
      ],
      words: [['class', 'A recipe for making objects.'], ['constructor', 'Runs once, when you write `new`.'], ['this', 'The object the code belongs to.'], ['method', 'A function that belongs to an object.']],
      quiz: { q: 'The Login button is renamed. With page objects, what do you change?', options: ['Every test that signs in', 'One locator in the LoginPage class', 'The Playwright config'], answer: 1, why: 'That is the main reason to use page objects.' },
      task: 'Both tests call `signIn`, but the class doesn\'t have it yet. Add an async method `signIn(username, password)` that fills both boxes and clicks the button, using the locators from the constructor.',
      starter: `${IMPORT}${LOGIN_PAGE}\n  // TODO: async signIn(username, password)\n}\n\n${PAGE_TESTS}`,
      solution: `${IMPORT}${LOGIN_PAGE}\n  async signIn(username, password) {\n    await this.username.fill(username);\n    await this.password.fill(password);\n    await this.loginButton.click();\n  }\n}\n\n${PAGE_TESTS}`,
      hints: ['A method looks like `goto()` above it, but with two names inside the round brackets.', 'Use the stored locators with `this`: `await this.username.fill(username);`', 'The whole method:\n  async signIn(username, password) {\n    await this.username.fill(username);\n    await this.password.fill(password);\n    await this.loginButton.click();\n  }'],
      needs: [{ say: 'Has a signIn method', code: /async\s+signIn\s*\(/ }, { say: 'Uses the class locators', code: /this\.username\.fill\(/ }, { say: 'Keeps both tests', call: ['test'], min: 2 }],
      plants: [{ bug: 'login-broken', say: 'a bank where sign-in is broken' }, { bug: 'wrong-password-accepted', say: 'a bank that lets anyone in' }],
      done: 'You wrote a page object. Practice saying why it helps, not only how it looks.',
    },
    {
      id: 'fixtures',
      title: 'Your own fixtures',
      minutes: 10,
      goal: 'Give any test a signed-in page, just by asking for it.',
      teach: [
        'You have used a **fixture** since lesson 1. `page` in `async ({ page })` is one: Playwright prepares it before your test and closes it after.',
        '`test.extend` adds your own. Everything **before** `use` is set-up. `use(...)` hands the value to the test and waits. Everything **after** it is clean-up.',
        { code: `const bankTest = test.extend({\n  loginForm: async ({ page }, use) => {\n    await page.goto('${BANK}');\n    await use(page);\n  },\n});\n\nbankTest('the form is ready', async ({ loginForm }) => {\n  await expect(loginForm.getByLabel('Username')).toBeVisible();\n});` },
        '**Fixture or beforeEach?** `beforeEach` runs for every test in its file. A fixture runs only for tests that ask for it, works across files, and keeps set-up and clean-up together.',
        'Teams often use fixtures to hand out page objects, a signed-in user, or test data that gets deleted afterwards.',
        'Follow-up they may ask: signing in through the form for every test is slow. The fix is a **setup project**: sign in once, save the cookies with `storageState`, and start every test already signed in.',
      ],
      words: [['fixture', 'Something prepared for a test, then cleaned up.'], ['use()', 'Hands the value to the test and waits for it.'], ['storageState', 'Saved cookies, so tests start signed in.']],
      quiz: { q: 'Where does clean-up code go in a fixture?', options: ['Before use()', 'After use()', 'In a separate test'], answer: 1, why: 'use() returns once the test has finished, even if it failed, so the code after it is the clean-up.' },
      task: 'Finish the `accountsPage` fixture: open the bank, sign in, then hand over the page with `use`. Both tests already ask for it.',
      starter: `${IMPORT}const bankTest = test.extend({\n  accountsPage: async ({ page }, use) => {\n    // TODO: open the bank and sign in\n    // TODO: hand the page to the test\n  },\n});\n\nbankTest('shows a welcome', async ({ accountsPage }) => {\n  await expect(accountsPage.getByRole('heading', { name: 'Welcome back' })).toBeVisible();\n});\n\nbankTest('shows two accounts', async ({ accountsPage }) => {\n  await expect(accountsPage.getByRole('listitem')).toHaveCount(2);\n});\n`,
      solution: `${IMPORT}const bankTest = test.extend({\n  accountsPage: async ({ page }, use) => {\n${SIGN_IN.replace(/^/gm, '  ')}\n    await use(page);\n  },\n});\n\nbankTest('shows a welcome', async ({ accountsPage }) => {\n  await expect(accountsPage.getByRole('heading', { name: 'Welcome back' })).toBeVisible();\n});\n\nbankTest('shows two accounts', async ({ accountsPage }) => {\n  await expect(accountsPage.getByRole('listitem')).toHaveCount(2);\n});\n`,
      hints: ['The set-up is the same four sign-in lines you know.', 'The last line of the fixture is `await use(page);`', `Put this inside the fixture:\n${SIGN_IN}\n  await use(page);`],
      needs: [{ say: 'Uses test.extend', call: ['extend'] }, { say: 'Signs in inside the fixture', call: ['fill'], min: 4 }, { say: 'Keeps both tests', call: ['test'], min: 2 }],
      plants: [{ bug: 'login-broken', say: 'a bank where sign-in is broken', everyTest: true }],
      done: 'You made your own fixture. Many Playwright suites are built on this.',
    },
    {
      id: 'mock',
      title: 'Fake the network',
      minutes: 9,
      goal: 'Test what customers see when the server breaks.',
      teach: [
        'How do you test "the server is down" when the server is fine? You catch the call on its way out and answer it yourself. This is **mocking**.',
        '`page.route` takes an address pattern and a function. `**` in the pattern matches anything.',
        { code: "await page.route('**/bank/api/transfers', async (route) => {\n  await route.fulfill({ status: 500, json: { error: 'Something went wrong' } });\n});" },
        '`fulfill` sends back a fake answer. `continue` lets the call through. `abort` acts like a dropped connection.',
        'Set the route **before** the action that makes the call. A route added after the click is too late.',
        '**When should you mock?** For errors, slow or rare answers, and other companies\' services, like payments. **When not?** Don\'t mock everything: if the real server changes, mocked tests keep passing. Keep a few tests that use the real one.',
      ],
      words: [['mock', 'A fake answer in place of the real one.'], ['route', 'Catches calls to an address.'], ['500', 'The code for "the server broke".']],
      quiz: { q: 'Why set up `page.route` before the click?', options: ['The click sends the call, and it can\'t be caught afterwards', 'It makes the click faster', 'Playwright sorts lines by name'], answer: 0, why: 'Set the trap first, then do the thing that triggers it.' },
      task: 'Make every call to `**/bank/api/transfers` fail with status **500** and the error **Something went wrong**. Then send a $5 transfer and check that the customer sees that message in the alert.',
      starter: `${IMPORT}${BEFORE}test('the customer is told when a transfer fails', async ({ page }) => {\n  // TODO: answer the transfers call with a 500\n  await page.getByRole('link', { name: 'Transfer money' }).click();\n  await page.getByLabel('Amount').fill('5');\n  await page.getByRole('button', { name: 'Transfer' }).click();\n  // TODO: check the alert\n});\n`,
      solution: `${IMPORT}${BEFORE}test('the customer is told when a transfer fails', async ({ page }) => {\n  await page.route('**/bank/api/transfers', async (route) => {\n    await route.fulfill({ status: 500, json: { error: 'Something went wrong' } });\n  });\n  await page.getByRole('link', { name: 'Transfer money' }).click();\n  await page.getByLabel('Amount').fill('5');\n  await page.getByRole('button', { name: 'Transfer' }).click();\n  await expect(page.getByRole('alert')).toHaveText('Something went wrong');\n});\n`,
      hints: ['The route code is in the example above. All three lines go in place of the first TODO.', 'The check is like the one in lesson 6: `getByRole(\'alert\')` with `toHaveText`.', "The check: `await expect(page.getByRole('alert')).toHaveText('Something went wrong');`"],
      needs: [{ say: 'Catches the call', call: ['route'] }, { say: 'Answers it with fulfill', call: ['route.fulfill'] }, { say: 'Checks the message', call: TEXT }],
      plants: [{ bug: 'transfer-error-hidden', say: 'a bank that hides the error' }],
      done: 'You tested a failure you could never cause by clicking.',
    },
    {
      id: 'api',
      title: 'Test the API',
      minutes: 9,
      goal: 'Check the bank\'s server directly, without a browser.',
      teach: [
        'Behind every page is an **API**: addresses the page calls to get or change data. API tests skip the browser, so they run in milliseconds and rarely flake.',
        'Ask for the `request` fixture instead of `page`. `get` reads data. `post` sends data.',
        { code: `test('a customer can sign in', async ({ request }) => {\n  const response = await request.post('${BANK}api/login', {\n    data: { username: 'demo_user', password: 'demo_pass' },\n  });\n  expect(response.status()).toBe(200);\n  const body = await response.json();\n  expect(body.username).toBe('demo_user');\n});` },
        'Know these status codes: **200** worked, **201** created, **400** bad input, **401** not signed in, **403** not allowed, **404** not found, **500** the server broke.',
        'Notice there is no `await` before `expect` here. The value is already in your hands, so there is nothing to wait for. `response.json()` does need `await`.',
        'Interview answer for "UI or API?": "Rules and permissions at the API, because it\'s fast and exact. A few full journeys in the UI. I also use the API to **set up data** for UI tests."',
      ],
      words: [['API', 'Addresses a program calls to read or change data.'], ['status code', 'A number that says how the call went.'], ['request', 'The fixture that calls APIs.']],
      quiz: { q: 'You ask for accounts without signing in. Which status should you get?', options: ['200', '401', '500'], answer: 1, why: '401 means "I don\'t know who you are". Getting 200 here would be a serious security bug.' },
      task: `Write two checks. One: getting \`${BANK}api/accounts\` without signing in returns **401**. Two: after signing in, the same address returns a list of **2** accounts. Use \`body.accounts\` and \`toHaveLength\`.`,
      starter: `${IMPORT}test('strangers cannot read accounts', async ({ request }) => {\n  // TODO: get the accounts and check the status is 401\n});\n\ntest('a customer has two accounts', async ({ request }) => {\n  await request.post('${BANK}api/login', {\n    data: { username: 'demo_user', password: 'demo_pass' },\n  });\n  // TODO: get the accounts\n  // TODO: check there are two\n});\n`,
      solution: `${IMPORT}test('strangers cannot read accounts', async ({ request }) => {\n  const response = await request.get('${BANK}api/accounts');\n  expect(response.status()).toBe(401);\n});\n\ntest('a customer has two accounts', async ({ request }) => {\n  await request.post('${BANK}api/login', {\n    data: { username: 'demo_user', password: 'demo_pass' },\n  });\n  const response = await request.get('${BANK}api/accounts');\n  const body = await response.json();\n  expect(body.accounts).toHaveLength(2);\n});\n`,
      hints: ['Store the answer first: `const response = await request.get(...)`.', 'Then `expect(response.status()).toBe(401);` for the first test.', 'For the second: `const body = await response.json();` then `expect(body.accounts).toHaveLength(2);`'],
      needs: [{ say: 'Reads the accounts twice', call: ['request.get'], min: 2 }, { say: 'Checks the status', code: /\.status\(\)\s*\)/ }, { say: 'Checks the number of accounts', call: ['expect.toHaveLength', 'expect.toBe'], min: 2 }],
      plants: [{ bug: 'api-open-to-all', say: 'a bank that shows accounts to anyone' }],
      done: 'Your test catches one of the most common security bugs: a missing sign-in check.',
    },
    {
      id: 'ci',
      title: 'Parallel runs and CI',
      minutes: 9,
      goal: 'Make tests that can run in any order, and explain how a suite runs.',
      teach: [
        'Playwright runs test **files** at the same time, in separate **workers**. Tests inside one file run in order, unless you turn on `fullyParallel`.',
        'So a test must never depend on another one. Each test gets a fresh browser, so a sign-in from test 1 is **gone** in test 2.',
        'The config file sets how everything runs. You should be able to explain each line of this one.',
        { code: "import { defineConfig, devices } from '@playwright/test';\n\nexport default defineConfig({\n  testDir: './tests',\n  fullyParallel: true,\n  forbidOnly: !!process.env.CI,\n  retries: process.env.CI ? 2 : 0,\n  use: {\n    baseURL: 'https://bank.kevinvtran.dev',\n    trace: 'on-first-retry',\n  },\n  projects: [\n    { name: 'chromium', use: { ...devices['Desktop Chrome'] } },\n    { name: 'webkit', use: { ...devices['Desktop Safari'] } },\n  ],\n});" },
        '**CI** is a server that runs your tests on every change. Common follow-ups: "The suite takes an hour, what do you do?" Run in parallel, split it across machines with `--shard=1/4`, sign in once with `storageState`, and move checks down to the API.',
        '"It passes for you but fails in CI?" Open the **trace** from the failed run with `npx playwright show-trace`. It shows each step, the page at that moment, and the network calls.',
      ],
      words: [['worker', 'A separate process that runs tests.'], ['CI', 'A server that runs tests on every change.'], ['shard', 'One slice of the suite, on its own machine.'], ['retry', 'Run a failed test again. Off by default.']],
      quiz: { q: 'A test fails, then passes on retry. What does Playwright call it?', options: ['Passed', 'Flaky', 'Skipped'], answer: 1, why: 'It is reported as flaky, so you can find it and fix the cause.' },
      task: 'The second test relies on the first one having signed in, so it fails. Make each test work alone. Share the sign-in steps instead of copying them.',
      starter: `${IMPORT}test('a customer can sign in', async ({ page }) => {\n${SIGN_IN}\n  await expect(page.getByRole('heading', { name: 'Welcome back' })).toBeVisible();\n});\n\ntest('a customer can open the transfer page', async ({ page }) => {\n  await page.getByRole('link', { name: 'Transfer money' }).click();\n  await expect(page.getByLabel('Amount')).toBeVisible();\n});\n`,
      solution: `${IMPORT}${BEFORE}test('a customer can sign in', async ({ page }) => {\n  await expect(page.getByRole('heading', { name: 'Welcome back' })).toBeVisible();\n});\n\ntest('a customer can open the transfer page', async ({ page }) => {\n  await page.getByRole('link', { name: 'Transfer money' }).click();\n  await expect(page.getByLabel('Amount')).toBeVisible();\n});\n`,
      hints: ['Which steps does the second test need first? The same four as the first test.', 'You learned a way to run steps before every test in lesson 8.', 'Move the four sign-in lines into `test.beforeEach(async ({ page }) => { ... });` above both tests.'],
      needs: [{ say: 'Keeps both tests', call: ['test'], min: 2 }, { say: 'Shares the sign-in steps', code: /beforeEach|\.extend\(|function\s+\w+|class\s+\w+|=\s*async\s*\(/ }, { say: 'Checks something in each test', call: ['expect.toBeVisible'], min: 2 }],
      plants: [{ bug: 'login-broken', say: 'a bank where sign-in is broken', everyTest: true }],
      done: 'All lessons done. Next, try the mock interviews with a blank editor.',
    },
  ];
});
