// Mock coding interviews. Same format as a lesson, with an interviewer's brief instead of teaching, a
// target time, what a strong answer does, and follow-up questions with short answers.
(function (root, factory) {
  const challenges = factory();
  if (typeof module === 'object' && module.exports) module.exports = challenges;
  else root.LEARN_CHALLENGES = challenges;
})(typeof self !== 'undefined' ? self : this, () => {
  const IMPORT = "import { test, expect } from '@playwright/test';\n\n";
  const BANK = 'https://bank.kevinvtran.dev/bank/';
  const SIGN_IN = `  await page.goto('${BANK}');
  await page.getByLabel('Username').fill('demo_user');
  await page.getByLabel('Password').fill('demo_pass');
  await page.getByRole('button', { name: 'Login' }).click();`;
  const BEFORE = `test.beforeEach(async ({ page }) => {\n${SIGN_IN}\n});\n\n`;
  const CHECK = ['expect.toBeVisible', 'expect.toHaveText', 'expect.toContainText', 'expect.toHaveURL', 'expect.toHaveCount', 'expect.toBeHidden'];
  const TEXT = ['expect.toHaveText', 'expect.toContainText'];
  const FACTS = `The bank is at \`${BANK}\`. Sign in with \`demo_user\` and \`demo_pass\`. Checking starts at $3,250.00 and savings at $12,400.00.`;

  return [
    {
      id: 'i-login',
      title: 'Test a login page',
      minutes: 10,
      goal: 'A common first question.',
      brief: ['"Here is our login page. Write me the tests you\'d start with. You have ten minutes."', FACTS, 'A wrong username or password shows a warning: **Invalid username or password**.'],
      task: 'Write at least two tests: one where sign-in works, one where it is refused.',
      starter: IMPORT,
      solution: `${IMPORT}test.beforeEach(async ({ page }) => {\n  await page.goto('${BANK}');\n});\n\ntest('a customer can sign in', async ({ page }) => {\n  await page.getByLabel('Username').fill('demo_user');\n  await page.getByLabel('Password').fill('demo_pass');\n  await page.getByRole('button', { name: 'Login' }).click();\n  await expect(page.getByRole('heading', { name: 'Welcome back' })).toBeVisible();\n});\n\ntest('a stranger is refused', async ({ page }) => {\n  await page.getByLabel('Username').fill('guest' + Date.now());\n  await page.getByLabel('Password').fill('wrong');\n  await page.getByRole('button', { name: 'Login' }).click();\n  await expect(page.getByRole('alert')).toHaveText('Invalid username or password');\n});\n`,
      hints: ['Say your plan out loud first: works, refused, then edge cases.', 'Opening the page is the same for both. Put it in `beforeEach`.', 'Use a made-up username for the refused test, so you never lock a real customer.'],
      needs: [{ say: 'Has two tests', call: ['test'], min: 2 }, { say: 'Checks a result in each', call: CHECK, min: 2 }],
      plants: [{ bug: 'login-broken', say: 'a bank where sign-in is broken' }, { bug: 'wrong-password-accepted', say: 'a bank that lets anyone in' }],
      strong: ['Names say what must be true, not "test 1".', 'Finds things by label and role, not by id or CSS.', 'Tests a refusal as well as a success.', 'Mentions what else you would test: empty fields, lockout, keyboard use.'],
      followUps: [['What else would you test here?', 'Empty fields, lockout after several tries, that the error doesn\'t reveal which part was wrong, sign-out, session timeout, and using only the keyboard.'], ['The app has 200 tests that all sign in. What do you do?', 'Sign in once in a setup project, save `storageState`, and start the other tests already signed in. Keep a few tests that use the real form.']],
      done: 'That is a solid opening answer.',
    },
    {
      id: 'i-balances',
      title: 'Check money moved',
      minutes: 12,
      goal: 'Prove a transfer changed both accounts.',
      brief: ['"A customer moves $25 from checking to savings. Show me the money really moved."', FACTS, 'The transfer page already picks checking as "From" and savings as "To". After a transfer, the page has **two** links named Back to accounts. The receipt has the test id `transfer-success`.'],
      task: 'Transfer $25, go back to the accounts page, and check **both** balances.',
      starter: IMPORT,
      solution: `${IMPORT}${BEFORE}test('a transfer moves money from checking to savings', async ({ page }) => {\n  await page.getByRole('link', { name: 'Transfer money' }).click();\n  await page.getByLabel('Amount').fill('25');\n  await page.getByRole('button', { name: 'Transfer' }).click();\n  await expect(page.getByTestId('receipt-amount')).toHaveText('$25.00');\n  await page.getByTestId('transfer-success').getByRole('link', { name: 'Back to accounts' }).click();\n  const accounts = page.getByRole('listitem');\n  await expect(accounts.filter({ hasText: 'Checking' })).toContainText('$3,225.00');\n  await expect(accounts.filter({ hasText: 'Savings' })).toContainText('$12,425.00');\n});\n`,
      hints: ['Work out the expected numbers before you code: $3,225.00 and $12,425.00.', '"Back to accounts" matches two links after a transfer. Look inside the receipt: `page.getByTestId(\'transfer-success\').getByRole(\'link\')`.', "Find each account with `page.getByRole('listitem').filter({ hasText: 'Savings' })`."],
      needs: [{ say: 'Sends a transfer', call: ['fill'], min: 3 }, { say: 'Checks at least two texts', call: TEXT, min: 2 }],
      plants: [{ bug: 'savings-not-credited', say: 'a bank where the money leaves checking but never reaches savings' }],
      strong: ['Narrows to the receipt when two links share a name, without `.first()`.', 'Checks both sides. Money that leaves but never arrives is the worst bug here.', 'Checks exact amounts, not only "Transfer complete".', 'Points out that fixed balances need a known starting state.'],
      followUps: [['Your test assumes $3,250.00. What if other tests use this account?', 'Create a new customer for each test through the API, so every test owns its data. Or read the balance first and compare the change.'], ['Would you test every amount this way?', 'No. One or two journeys in the UI, and the amount rules at the API, where they run much faster.']],
      done: 'You checked both sides of the transfer. Many people only check one.',
    },
    {
      id: 'i-overdraft',
      title: 'Refuse an overdraft',
      minutes: 12,
      goal: 'Test a business rule, and that nothing changed.',
      brief: ['"Customers can\'t spend money they don\'t have. Test that rule."', FACTS, 'The bank answers with a warning that starts with **Insufficient funds**.'],
      task: 'Try to transfer more than checking holds. Check the warning, then check that the checking balance did **not** change.',
      starter: IMPORT,
      solution: `${IMPORT}${BEFORE}test('a transfer over the balance is refused', async ({ page }) => {\n  await page.getByRole('link', { name: 'Transfer money' }).click();\n  await page.getByLabel('Amount').fill('5000');\n  await page.getByRole('button', { name: 'Transfer' }).click();\n  await expect(page.getByRole('alert')).toContainText('Insufficient funds');\n  await page.getByRole('link', { name: 'Back to accounts' }).click();\n  const checking = page.getByRole('listitem').filter({ hasText: 'Checking' });\n  await expect(checking).toContainText('$3,250.00');\n});\n`,
      hints: ['Any amount over 3250 works.', 'Use `toContainText`, because the warning goes on after "Insufficient funds".', 'Go back with the "Back to accounts" link and check the balance is still $3,250.00.'],
      needs: [{ say: 'Tries a transfer', call: ['fill'], min: 3 }, { say: 'Checks the warning and the balance', call: TEXT, min: 2 }],
      plants: [{ bug: 'overdraft-allowed', say: 'a bank that allows overdrafts' }],
      strong: ['Checks that nothing moved, not only that a message appeared.', 'Suggests the edges: exactly the balance, and one cent more.'],
      followUps: [['Which amounts would you try?', 'Exactly the balance (allowed), one cent over (refused), zero, negative, and three decimals. The edges are where bugs live.'], ['Is the UI the right place for this rule?', 'One UI test for the message. The edge cases belong in API tests, because the server must enforce the rule even if someone skips the page.']],
      done: 'You proved the rule holds and that no money moved.',
    },
    {
      id: 'i-history',
      title: 'Find a row in a table',
      minutes: 12,
      goal: 'Work with tables and repeated rows.',
      brief: ['"After a transfer, it should show up in the account\'s history with its memo."', FACTS, 'The transfer form has a **Memo** box. After a transfer, the page has **two** links named Back to accounts. The receipt has the test id `transfer-success`. Clicking an account opens its history table.'],
      task: 'Transfer $25 with the memo **rent**. Open the checking account and check that the row with **rent** shows **-$25.00**.',
      starter: IMPORT,
      solution: `${IMPORT}${BEFORE}test('a transfer appears in the history with its memo', async ({ page }) => {\n  await page.getByRole('link', { name: 'Transfer money' }).click();\n  await page.getByLabel('Amount').fill('25');\n  await page.getByLabel('Memo').fill('rent');\n  await page.getByRole('button', { name: 'Transfer' }).click();\n  await expect(page.getByTestId('receipt-amount')).toHaveText('$25.00');\n  await page.getByTestId('transfer-success').getByRole('link', { name: 'Back to accounts' }).click();\n  await page.getByRole('link', { name: /Checking/ }).click();\n  const row = page.getByRole('row').filter({ hasText: 'rent' });\n  await expect(row).toHaveCount(1);\n  await expect(row).toContainText('-$25.00');\n});\n`,
      hints: ['Wait for the receipt before you leave the page. Then use the link inside it: `page.getByTestId(\'transfer-success\').getByRole(\'link\')`.', "Open the account with `getByRole('link', { name: /Checking/ })`.", "Find the row with `page.getByRole('row').filter({ hasText: 'rent' })`."],
      needs: [{ say: 'Fills in the amount and the memo', call: ['fill'], min: 4 }, { say: 'Finds the row by its text', code: /getByRole\(\s*['"]row['"]|getByText|getByRole\(\s*['"]cell['"]/ }, { say: 'Checks the text', call: [...TEXT, 'expect.toBeVisible'] }],
      plants: [{ bug: 'memo-lost', say: 'a bank that loses the memo' }],
      strong: ['Finds the row by content, not by position.', 'Waits for the receipt before moving on.', 'Checks the sign: money leaving is negative.'],
      followUps: [['How would you check the newest transaction comes first?', 'Read the rows in order: `await expect(rows.nth(1)).toContainText(\'rent\')`. Row 0 is the header. Here position is what you are testing, so `nth` is right.'], ['How do you check a whole column?', '`toHaveText` accepts a list, so you can compare every cell at once and in order.']],
      done: 'Tables come up often. You handled one by content, not position.',
    },
    {
      id: 'i-logout',
      title: 'Sign out for real',
      minutes: 10,
      goal: 'Think like a security tester.',
      brief: ['"Someone signs out on a library computer. Prove the next person can\'t get in."', FACTS, 'The button is called **Sign out**.'],
      task: 'Sign in, sign out, then open the bank again. It must ask you to sign in.',
      starter: IMPORT,
      solution: `${IMPORT}${BEFORE}test('signing out ends the session', async ({ page }) => {\n  await page.getByRole('button', { name: 'Sign out' }).click();\n  await expect(page.getByRole('button', { name: 'Login' })).toBeVisible();\n  await page.goto('${BANK}');\n  await expect(page.getByRole('heading', { name: 'Sign in to online banking' })).toBeVisible();\n});\n`,
      hints: ['Seeing the login form after signing out isn\'t proof. The page could just be hiding things.', 'Open the bank again with `page.goto` or `page.reload()`, then check.', 'The login page has the heading "Sign in to online banking".'],
      needs: [{ say: 'Signs in and out', call: ['click'], min: 2 }, { say: 'Opens the bank again', call: ['goto', 'reload'], min: 2 }, { say: 'Checks the result', call: CHECK }],
      plants: [{ bug: 'logout-keeps-session', say: 'a bank where signing out only looks like it worked' }],
      strong: ['Knows that the page and the server can disagree.', 'Reloads to prove the session is gone.'],
      followUps: [['How would you test this at the API?', 'Sign in, keep the cookie, sign out, then call `/accounts` with it. It should answer 401.'], ['Does this test affect other tests?', 'No. Each test gets its own browser context, with its own cookies.']],
      done: 'You caught a sign-out that only looked right.',
    },
    {
      id: 'i-lockout',
      title: 'Lock out a guesser',
      minutes: 12,
      goal: 'Repeat steps, and wait correctly between them.',
      brief: ['"Three wrong passwords should lock the name. Automate that."', `The bank is at \`${BANK}\`. It counts tries for any username, real or not.`, 'The first two tries say **Invalid username or password**. The third says **Too many failed attempts**.'],
      task: 'Use a new made-up username. Fail three times, then check the lockout message.',
      starter: IMPORT,
      solution: `${IMPORT}test('three wrong passwords lock the name', async ({ page }) => {\n  await page.goto('${BANK}');\n  await page.getByLabel('Username').fill('guest' + Date.now());\n  for (const password of ['wrong1', 'wrong2', 'wrong3']) {\n    await page.getByLabel('Password').fill(password);\n    await page.getByRole('button', { name: 'Login' }).click();\n    await expect(page.getByRole('alert')).toBeVisible();\n  }\n  await expect(page.getByRole('alert')).toContainText('Too many failed attempts');\n});\n`,
      hints: ['A `for` loop saves you from copying the steps three times.', 'After each click, wait for the alert. Otherwise the next try can start before the last one is answered.', "In the loop: fill the password, click Login, then `await expect(page.getByRole('alert')).toBeVisible();`"],
      needs: [{ say: 'Tries three times', call: ['click'], min: 3 }, { say: 'Checks the message', call: TEXT }],
      plants: [{ bug: 'no-lockout', say: 'a bank that never locks anyone out' }],
      strong: ['Uses a fresh username, so it never locks a shared account.', 'Waits for each answer before the next try.', 'Doesn\'t use a fixed pause.'],
      followUps: [['How do you test that the lock ends after 15 minutes?', 'Don\'t wait 15 minutes. Ask for a test-only way to move the server\'s clock, or test the rule in a unit test. `page.clock` only changes time in the browser, not on the server.'], ['Can this run in parallel with other tests?', 'Yes, because the username is unique. With a shared username, tests would lock each other out.']],
      done: 'You handled a loop, a race and shared data in one test.',
    },
    {
      id: 'i-api-setup',
      title: 'Set up by API, check in the UI',
      minutes: 15,
      goal: 'The answer to "how do you make UI tests faster?"',
      brief: ['"Clicking through the transfer form in every test is slow. Show me a faster way to get the data ready."', FACTS, `\`page.request\` calls the API with the **same cookies** as the page. \`GET ${BANK}api/accounts\` returns \`{ accounts: [{ id, type, balance }, ...] }\`. \`POST ${BANK}api/transfers\` takes \`{ fromAccountId, toAccountId, amount }\` and answers **201**.`],
      task: 'Sign in through the page. Use `page.request` to read the accounts and send a $25 transfer. Reload, and check savings shows **$12,425.00**.',
      starter: `${IMPORT}${BEFORE}test('a transfer made by API shows in the UI', async ({ page }) => {\n  await expect(page.getByRole('heading', { name: 'Welcome back' })).toBeVisible();\n\n});\n`,
      solution: `${IMPORT}${BEFORE}test('a transfer made by API shows in the UI', async ({ page }) => {\n  await expect(page.getByRole('heading', { name: 'Welcome back' })).toBeVisible();\n  const list = await page.request.get('${BANK}api/accounts');\n  const { accounts } = await list.json();\n  const checking = accounts.find((account) => account.type === 'checking');\n  const savings = accounts.find((account) => account.type === 'savings');\n  const transfer = await page.request.post('${BANK}api/transfers', {\n    data: { fromAccountId: checking.id, toAccountId: savings.id, amount: '25' },\n  });\n  expect(transfer.status()).toBe(201);\n  await page.reload();\n  await expect(page.getByRole('listitem').filter({ hasText: 'Savings' })).toContainText('$12,425.00');\n});\n`,
      hints: ['Read the list first: `const list = await page.request.get(...)`, then `const { accounts } = await list.json();`', "Find each account: `accounts.find((account) => account.type === 'checking')`", 'Send it with `page.request.post(url, { data: { fromAccountId: checking.id, toAccountId: savings.id, amount: \'25\' } })`, then `page.reload()`.'],
      needs: [{ say: 'Sends the transfer by API', call: ['request.post'] }, { say: 'Reloads the page', call: ['reload', 'goto'], min: 2 }, { say: 'Checks the balance in the UI', call: TEXT }],
      plants: [{ bug: 'savings-not-credited', say: 'a bank where the money never reaches savings' }],
      strong: ['Checks the set-up call worked before going on.', 'Uses the UI only for the part being tested.'],
      followUps: [['What is the risk of API set-up?', 'It skips the form, so you still need at least one test that uses the form itself.'], ['What is the difference between `request` and `page.request`?', '`page.request` shares cookies with the page, so it is signed in when the page is. `request` has its own cookies.']],
      done: 'Fast set-up by API, and one clear check in the UI.',
    },
    {
      id: 'i-review',
      title: 'Review bad code',
      minutes: 15,
      goal: 'Spot the problems, then fix them.',
      brief: ['"A teammate sent this for review. It fails half the time. Tell me what is wrong, then fix it."', 'Say every problem out loud before you change anything. There are at least six.', FACTS],
      task: 'Rewrite the test so it is reliable and easy to read. Keep what it tests: a $5 transfer shows $5.00 on the receipt.',
      starter: `${IMPORT}test('test1', async ({ page }) => {\n  await page.goto('${BANK}');\n  await page.locator('#username').fill('demo_user');\n  await page.locator('#password').fill('demo_pass');\n  await page.locator('button').first().click();\n  await page.waitForTimeout(2000);\n  await page.locator('#view-accounts > a.btn-primary').click();\n  page.locator('#amount').fill('5');\n  await page.locator('#transfer-submit').click();\n  await page.waitForTimeout(3000);\n  const done = await page.locator('#transfer-success').isVisible();\n  if (done) {\n    expect(done).toBe(true);\n  }\n});\n`,
      solution: `${IMPORT}test('a $5 transfer shows $5.00 on the receipt', async ({ page }) => {\n${SIGN_IN}\n  await page.getByRole('link', { name: 'Transfer money' }).click();\n  await page.getByLabel('Amount').fill('5');\n  await page.getByRole('button', { name: 'Transfer' }).click();\n  await expect(page.getByTestId('receipt-amount')).toHaveText('$5.00');\n});\n`,
      hints: ['Look for: the name, the locators, the waits, a missing word, and the check.', 'The `if` means the check only runs when it would pass. This test can never fail there.', 'Use `getByLabel`, `getByRole` and `getByTestId(\'receipt-amount\')`, drop both waits, and end with `toHaveText(\'$5.00\')`.'],
      needs: [{ say: 'Has no fixed waits', without: /waitForTimeout/ }, { say: 'Has no CSS or id locators', without: /\.locator\(/ }, { say: 'Has no if around the check', without: /\bif\s*\(/ }, { say: 'Has a name that says what is tested', without: /['"`]test1['"`]/ }, { say: 'Checks the amount', call: TEXT }],
      plants: [{ bug: 'wrong-amount', say: 'a bank that gets the amount wrong by $1' }],
      strong: ['Names each problem: vague name, CSS locators, fixed waits, a missing `await`, a one-time check, an `if` that hides failures, and no check of the amount.', 'Explains why each one matters, not only that it is "bad practice".'],
      followUps: [['How would you stop these from coming back?', 'Lint rules: `no-floating-promises` catches a missing `await`, and `eslint-plugin-playwright` catches fixed waits and conditional checks. Then a short team guide.'], ['Would you ever use a CSS locator?', 'Yes, when there is no role, label or text to use. First I would ask for a test id.']],
      done: 'You found the problems and fixed them. Now practice saying why each one matters.',
    },
  ];
});
