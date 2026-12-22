// Learn Playwright (/showcase/learn.html). Its simulator only earns trust if it agrees with the real
// tool, so every lesson's solution runs twice here: in real Playwright against a real Ledgerline
// server, and on the page itself, where it must also catch the lesson's planted bugs.
import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { startBank, type RunningBank } from '../support/bug-oracles';

type Plant = { bug: string; say: string };
type Lesson = { id: string; title: string; starter: string; solution: string; hints: string[]; plants: Plant[] };
const LESSONS: Lesson[] = require('../../public/showcase/learn/lessons.js');
const { explainLine } = require('../../public/showcase/learn/explain.js');
const PAGE = '/showcase/learn.html';
const LIVE_URL = 'https://bank.kevinvtran.dev/bank/';

type Body = (fixtures: { page: Page }) => Promise<void>;

/** Runs a learner's file with the real `page` and `expect`, one fresh browser context per test. */
async function runForReal(code: string, bank: RunningBank, page: Page) {
  const hooks: Body[] = [];
  const bodies: Body[] = [];
  const fakeTest = Object.assign((_title: string, fn: Body) => bodies.push(fn), { beforeEach: (fn: Body) => hooks.push(fn) });
  const body = code.replace(/^import .*$/m, '').replaceAll(LIVE_URL, `${bank.origin}/bank/`);
  new Function('test', 'expect', body)(fakeTest, expect.configure({ timeout: 3000 }));
  expect(bodies.length).toBeGreaterThan(0);
  for (const fn of bodies) {
    const context = await page.context().browser()!.newContext();
    try {
      const fresh = await context.newPage();
      fresh.setDefaultTimeout(3000);
      for (const hook of hooks) await hook({ page: fresh });
      await fn({ page: fresh });
    } finally {
      await context.close();
    }
  }
}

async function runOnPage(page: Page, code: string) {
  await page.getByLabel('Your test code').fill(code);
  await page.getByLabel('Slow, so I can watch').uncheck();
  await page.getByRole('button', { name: 'Run my test' }).click();
  await expect(page.locator('#result')).toBeVisible({ timeout: 20_000 });
}

const inTest = (steps: string) =>
  `import { test, expect } from '@playwright/test';\n\ntest('t', async ({ page }) => {\n  await page.goto('${LIVE_URL}');\n${steps}\n});\n`;

test.describe('Learn Playwright', { tag: '@R38' }, () => {
  for (const lesson of LESSONS) {
    test(`"${lesson.title}": the solution passes in real Playwright`, async ({ page }) => {
      const bank = await startBank('off');
      try {
        await runForReal(lesson.solution, bank, page);
      } finally {
        await bank.close();
      }
    });

    test(`"${lesson.title}": the solution finishes the lesson on the page, the starter doesn't`, async ({ page }) => {
      await page.goto(`${PAGE}#${lesson.id}`);
      await expect(page.locator('#lesson-title')).toHaveText(lesson.title);
      await runOnPage(page, lesson.starter);
      await expect(page.locator('#result')).toHaveClass(/bad/);
      await runOnPage(page, lesson.solution);
      await expect(page.getByRole('heading', { name: 'Lesson done' })).toBeVisible();
      await expect(page.getByText('Bug caught.')).toHaveCount(lesson.plants.length);
    });
  }

  // Mistakes learners make: the page and real Playwright must both say no.
  const MISTAKES = [
    { name: 'a vague locator', steps: "  await page.getByText('Ledgerline').click();", says: /strict mode violation/ },
    { name: 'the wrong button name', steps: "  await page.getByRole('button', { name: 'Log in' }).click();", says: /Timeout/i },
    { name: 'an exact label in the wrong case', steps: "  await page.getByLabel('username', { exact: true }).fill('x');", says: /Timeout/i },
    { name: 'the wrong words', steps: "  await expect(page.getByRole('heading')).toHaveText('Sign in');", says: /toHaveText/ },
    { name: 'something hidden', steps: "  await expect(page.getByTestId('btn-logout')).toBeVisible();", says: /toBeVisible/ },
  ];
  for (const { name, steps, says } of MISTAKES) {
    test(`${name} fails the same way on the page and in real Playwright`, async ({ page }) => {
      const bank = await startBank('off');
      try {
        await expect(runForReal(inTest(steps), bank, page)).rejects.toThrow(says);
      } finally {
        await bank.close();
      }
      await page.goto(PAGE);
      await runOnPage(page, inTest(steps));
      await expect(page.getByText(/^Line 5: /)).toBeVisible();
      await page.getByText('What real Playwright prints').click();
      await expect(page.locator('#output pre')).toHaveText(says);
    });
  }

  test('finding, counting and reading things gives the same answers on the page and in real Playwright', async ({ page }) => {
    const code = inTest(`  await expect(page.getByRole('textbox')).toHaveCount(2);
  await expect(page.getByRole('heading')).toHaveCount(1);
  await expect(page.getByRole('button')).toHaveCount(1);
  await expect(page.getByText('Ledgerline')).toHaveCount(3);
  await expect(page.getByRole('alert')).toBeHidden();
  await page.getByRole('textbox', { name: 'Password' }).fill('demo_pass');
  await page.getByLabel('username').fill('demo_user');
  await expect(page.locator('#username')).toHaveValue('demo_user');
  await page.getByLabel('Password').press('Enter');
  await expect(page).toHaveURL(/#\\/accounts$/);
  await expect(page.getByRole('listitem')).toHaveCount(2);
  const savings = page.getByRole('listitem').filter({ hasText: 'Savings' });
  await expect(savings).toContainText('$12,400.00');
  const text = await page.getByRole('listitem').first().textContent();
  expect(text).toContain('Everyday Checking');
  await page.getByRole('listitem').nth(0).getByRole('link').click();
  await expect(page.getByRole('row')).toHaveCount(2);
  await expect(page.getByRole('cell', { name: 'Opening deposit' })).toBeVisible();
  await page.getByRole('link', { name: 'Back to accounts' }).click();
  await page.getByRole('link', { name: 'Transfer money' }).click();
  await page.getByLabel('From').selectOption({ index: 1 });
  await page.getByLabel('To', { exact: true }).selectOption({ index: 0 });
  await page.getByLabel('Amount').fill('-5');
  await page.getByRole('button', { name: 'Transfer' }).click();
  await expect(page.getByRole('alert')).toContainText('Enter an amount');
  await expect(page.getByTestId('receipt-amount')).not.toBeVisible();
  for (const amount of ['0', '99999']) {
    await page.getByLabel('Amount').fill(amount);
    await page.getByRole('button', { name: 'Transfer' }).click();
    await expect(page.getByRole('alert')).toHaveText(/Amount must be|Insufficient funds/);
  }`);
    const bank = await startBank('off');
    try {
      await runForReal(code, bank, page);
    } finally {
      await bank.close();
    }
    await page.goto(`${PAGE}#open`);
    await runOnPage(page, code);
    // It checks no title, so the lesson isn't done, but every step must have worked.
    await expect(page.locator('#result')).toContainText('It passes, but something is missing');
  });

  test('a test that checks the wrong thing passes but misses the planted bug, and the page says so', async ({ page }) => {
    await page.goto(`${PAGE}#check`);
    // Checks something, but before signing in, so it can't notice a broken sign-in.
    const checksTooEarly = inTest(`  await expect(page.getByLabel('Username')).toBeVisible();
  await page.getByLabel('Username').fill('demo_user');
  await page.getByLabel('Password').fill('demo_pass');
  await page.getByRole('button', { name: 'Login' }).click();`);
    await runOnPage(page, checksTooEarly);
    await expect(page.getByRole('heading', { name: 'Your test missed a bug' })).toBeVisible();
  });

  test('a missing await, an endless loop and a misspelled command are explained, with the line', async ({ page }) => {
    await page.goto(PAGE);
    await runOnPage(page, inTest("  page.getByLabel('Username').fill('x');"));
    await expect(page.locator('#result')).toContainText('Look at line 5. await is missing here');
    await runOnPage(page, inTest('  while (true) {}'));
    await expect(page.locator('#result')).toContainText('loop that never ends');
    await runOnPage(page, inTest("  await page.getByLable('Username').fill('x');"));
    await expect(page.locator('#result')).toContainText('Did you mean getByLabel?');
  });

  test('clicking a line explains it, in the example and in the learner\'s own code', async ({ page }) => {
    await page.goto(`${PAGE}#act`);
    await page.locator('#teach').getByRole('button', { name: /fill\('demo_user'\)/ }).click();
    await expect(page.locator('#teach .say')).toHaveText('Type "demo_user" into the box labelled "Username".');
    await page.getByLabel('Your test code').fill(inTest("  await page.getByRole('button', { name: 'Login' }).click();"));
    await page.getByLabel('Your test code').press('ArrowUp');
    await page.getByLabel('Your test code').press('ArrowUp');
    await expect(page.locator('#explain .say')).toHaveText('Click the button named "Login".');
  });

  test('every line of every solution has an explanation', () => {
    for (const { id, solution } of LESSONS) {
      solution.split('\n').forEach((text, i) => {
        if (!text.trim()) return;
        const found = explainLine(solution, i + 1);
        expect(found?.summary, `${id} line ${i + 1}: ${text}`).toBeTruthy();
        expect(found.summary, `${id} line ${i + 1}: ${text}`).not.toMatch(/Part of the code|Work out|undefined/);
      });
    }
  });

  test('hints come one at a time, then the answer; progress and code survive a reload', async ({ page }) => {
    const lesson = LESSONS[0];
    await page.goto(PAGE);
    for (let i = 1; i <= lesson.hints.length; i++) {
      await page.locator('#hint').click();
      await expect(page.locator('#hints > li')).toHaveCount(i);
    }
    await page.getByRole('button', { name: 'Show the answer' }).click();
    await expect(page.locator('#hints .example-code')).toBeVisible();
    await runOnPage(page, lesson.solution);
    await page.reload();
    await expect(page.locator('#progress-text')).toHaveText('1 of 10 done');
    await page.goto(`${PAGE}#${lesson.id}`);
    await expect(page.getByLabel('Your test code')).toHaveValue(lesson.solution);
  });

  test('only the practice bank can be framed, and only by this site', async ({ request }) => {
    const practice = (await request.get('/showcase/learn/bank')).headers();
    expect(practice['x-frame-options']).toBe('SAMEORIGIN');
    expect(practice['content-security-policy']).toContain("frame-ancestors 'self'");
    const live = (await request.get('/bank/')).headers();
    expect(live['x-frame-options']).toBe('DENY');
    expect(live['content-security-policy']).toContain("frame-ancestors 'none'");
  });

  test('the page passes axe, has no script errors and fits a phone', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
    await page.setViewportSize({ width: 360, height: 740 });
    await page.goto(PAGE);
    await runOnPage(page, LESSONS[0].solution);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
    await page.setViewportSize({ width: 1280, height: 900 });
    const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
    expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(', ')}`)).toEqual([]);
    expect(errors).toEqual([]);
  });
});
