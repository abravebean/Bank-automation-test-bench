// Learn Playwright (/showcase/learn.html). Its simulator only earns trust if it agrees with the real
// tool, so every lesson's solution runs twice here: in real Playwright against a real Ledgerline
// server, and on the page itself, where it must also catch the lesson's planted bugs.
import { test, expect, request as playwrightRequest, type APIRequestContext, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { startBank, type RunningBank } from '../support/bug-oracles';

type Plant = { bug: string; say: string };
type Lesson = { id: string; title: string; starter: string; solution: string; hints: string[]; plants: Plant[] };
const LESSONS: Lesson[] = [...require('../../public/showcase/learn/lessons.js'), ...require('../../public/showcase/learn/lessons-interview.js')];
const CHALLENGES: (Lesson & { strong: string[]; followUps: string[][] })[] = require('../../public/showcase/learn/challenges.js');
const { DRILLS, checkDrill } = require('../../public/showcase/learn/drills.js');
const QUESTIONS: { id: string; q: string; code?: string }[] = require('../../public/showcase/learn/questions.js');
const { explainLine } = require('../../public/showcase/learn/explain.js');
const PAGE = '/showcase/learn.html';
const LIVE_URL = 'https://bank.kevinvtran.dev/bank/';

type Fixtures = { page: Page; request: APIRequestContext; [own: string]: unknown };
type Body = (fixtures: Fixtures) => Promise<void>;
type OwnFixture = (fixtures: Fixtures, use: (value: unknown) => Promise<void>) => Promise<void>;

/** Runs a learner's file with the real `page`, `request` and `expect`, one fresh browser context per test. */
async function runForReal(code: string, bank: RunningBank, page: Page) {
  const hooks: Body[] = [];
  const bodies: { fn: Body; own: [string, OwnFixture][] }[] = [];
  // A stand-in for `test` that only collects. test.extend() returns one that also carries its fixtures.
  const collector = (own: [string, OwnFixture][]): unknown =>
    Object.assign((_title: string, fn: Body) => bodies.push({ fn, own }), {
      beforeEach: (fn: Body) => hooks.push(fn),
      extend: (more: Record<string, OwnFixture>) => collector([...own, ...Object.entries(more)]),
    });
  const body = code.replace(/^import .*$/m, '').replaceAll(LIVE_URL, `${bank.origin}/bank/`);
  new Function('test', 'expect', body)(collector([]), expect.configure({ timeout: 3000 }));
  expect(bodies.length).toBeGreaterThan(0);
  for (const { fn, own } of bodies) {
    const context = await page.context().browser()!.newContext();
    const api = await playwrightRequest.newContext();
    try {
      const fresh = await context.newPage();
      fresh.setDefaultTimeout(3000);
      const fixtures: Fixtures = { page: fresh, request: api };
      const start = async (left: typeof own): Promise<void> => {
        if (left.length) {
          const [[name, setUp], ...rest] = left;
          return setUp(fixtures, async (value) => {
            fixtures[name] = value;
            await start(rest);
          });
        }
        for (const hook of hooks) await hook(fixtures);
        await fn(fixtures);
      };
      await start(own);
    } finally {
      await api.dispose();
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
  for (const lesson of [...LESSONS, ...CHALLENGES]) {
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
      await expect(page.getByRole('heading', { name: /^(Lesson done|Interview passed)$/ })).toBeVisible();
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

  test('page objects, fixtures, mocks and API calls work the same on the page and in real Playwright', async ({ page }) => {
    const code = `import { test, expect } from '@playwright/test';

class BasePage {
  constructor(page) {
    this.page = page;
  }
  heading(name) {
    return this.page.getByRole('heading', { name });
  }
}
class BankPage extends BasePage {
  constructor(page) {
    super(page);
    this.rows = page.getByRole('listitem');
  }
  async signIn(username = 'demo_user', password = 'demo_pass') {
    await this.page.goto('${LIVE_URL}');
    await this.page.getByLabel('Username').fill(username);
    await this.page.getByLabel('Password').fill(password);
    await this.page.getByRole('button', { name: 'Login' }).click();
  }
}
const steps = [];
const bankTest = test.extend({
  bank: async ({ page }, use) => {
    const bank = new BankPage(page);
    await bank.signIn();
    await use(bank);
    steps.push('cleaned up');
  },
});

bankTest('a list of texts, attributes and filters', async ({ bank, page }) => {
  await expect(bank.heading('Welcome back')).toBeVisible();
  await expect(bank.rows).toContainText(['Checking', 'Savings']);
  await expect(bank.rows.filter({ hasNotText: 'Savings' })).toHaveCount(1);
  await expect(bank.rows.filter({ has: page.getByText('$12,400.00') })).toContainText('Savings');
  await expect(page.getByLabel('Amount')).toBeHidden();
  const texts = await bank.rows.allTextContents();
  expect(texts).toHaveLength(2);
});

test('the fixture cleaned up, and answers can be faked, dropped and waited for', async ({ page }) => {
  expect(steps).toEqual(['cleaned up']);
  const bank = new BankPage(page);
  await page.route('**/bank/api/accounts', (route) => route.fulfill({ json: { accounts: [] } }));
  const answer = page.waitForResponse('**/bank/api/login');
  await bank.signIn();
  expect((await answer).status()).toBe(200);
  await expect(bank.heading('Welcome back')).toBeVisible();
  await expect(bank.rows).toHaveCount(0);
  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page.getByLabel('Username')).toBeVisible();
  await page.route('**/bank/api/login', (route) => route.abort());
  await bank.signIn();
  await expect(bank.heading('Welcome back')).toBeHidden();
  await expect(page.getByLabel('Username')).toBeVisible();
});

test('request has its own cookies, page.request shares the page\\'s', async ({ page, request }) => {
  const bank = new BankPage(page);
  await bank.signIn();
  await expect(bank.heading('Welcome back')).toBeVisible();
  expect((await request.get('${LIVE_URL}api/accounts')).status()).toBe(401);
  const mine = await page.request.get('${LIVE_URL}api/accounts');
  await expect(mine).toBeOK();
  const { accounts } = await mine.json();
  expect(accounts.map((a) => a.type)).toEqual(['checking', 'savings']);
  expect(accounts[0]).toHaveProperty('balance', '$3,250.00');
});
`;
    const bank = await startBank('off');
    try {
      await runForReal(code, bank, page);
    } finally {
      await bank.close();
    }
    await page.goto(`${PAGE}#data`);
    await runOnPage(page, code);
    await expect(page.locator('#output .pass')).toHaveCount(3);
    await expect(page.locator('#output .fail')).toHaveCount(0);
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
    const examples = QUESTIONS.filter((q) => q.code).map((q) => ({ id: q.id, solution: q.code! }));
    const drills = DRILLS.map((d: { id: string; accept: string[] }) => ({ id: d.id, solution: d.accept[0] }));
    for (const { id, solution } of [...LESSONS, ...CHALLENGES, ...examples, ...drills]) {
      solution.split('\n').forEach((text: string, i: number) => {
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
    await expect(page.locator('#progress-text')).toHaveText('1 of 18 done');
    await page.goto(`${PAGE}#${lesson.id}`);
    await expect(page.getByLabel('Your test code')).toHaveValue(lesson.solution);
  });

  test('ids are unique, and every listed answer to a drill is accepted', () => {
    for (const items of [[...LESSONS, ...CHALLENGES], DRILLS, QUESTIONS]) {
      const ids = items.map((i: { id: string }) => i.id);
      expect(new Set(ids).size).toBe(ids.length);
    }
    for (const drill of DRILLS) for (const answer of drill.accept) expect(checkDrill(drill, answer), answer).toEqual({ ok: true });
    const login = DRILLS.find((d: { id: string }) => d.id === 'role');
    expect(checkDrill(login, 'await page.getByRole("button", {name: `Login`}).click()').ok).toBe(true);
    expect(checkDrill(login, "page.getByRole('button', { name: 'Login' }).click();").message).toContain('makes the test wait');
  });

  test('drills: a wrong answer is explained, a right one is saved, a shown one comes back', async ({ page }) => {
    await page.goto(`${PAGE}#drills`);
    const answer = page.locator('#drill-code');
    const count = page.locator('#mode-drills .mode-count');
    await page.getByRole('button', { name: 'Show the answer' }).click();
    await expect(page.locator('#drill-reply .example-code')).toBeVisible();
    await expect(count).toHaveText('0 of 30');
    await page.getByRole('button', { name: 'Next' }).click();
    await expect(page.locator('#drill-say')).toHaveText('Open the page /login.');
    await answer.fill("await page.goto('/logout');");
    await answer.press('Enter');
    await expect(page.locator('#drill-reply')).toContainText('Your code says: Open the web page at "/logout".');
    await answer.fill('await page.goto("/login")');
    await answer.press('Enter');
    await expect(page.locator('#drill-reply')).toHaveText('Right. 29 to go.');
    await expect(count).toHaveText('1 of 30');
    await page.reload();
    await expect(page.locator('#drill-say')).toContainText('Import');
    await expect(count).toHaveText('1 of 30');
  });

  test('questions: known ones are saved and can be hidden', async ({ page }) => {
    await page.goto(`${PAGE}#questions`);
    const cards = page.locator('#question-list details');
    await expect(cards).toHaveCount(QUESTIONS.length);
    await cards.first().locator('summary').click();
    await cards.first().getByRole('button', { name: 'I can say this' }).click();
    await expect(cards.first()).toContainText('Known');
    await page.reload();
    await page.getByLabel("Only show the ones I don't know yet").check();
    await expect(cards).toHaveCount(QUESTIONS.length - 1);
    await expect(page.locator('#mode-questions .mode-count')).toHaveText(`1 of ${QUESTIONS.length}`);
  });

  test('mock interview: the clock starts on typing, and the review opens after passing', async ({ page }) => {
    const [first] = CHALLENGES;
    await page.clock.install();
    await page.goto(`${PAGE}#interview`);
    await expect(page.locator('#lesson-title')).toHaveText(first.title);
    await expect(page.locator('#clock')).toContainText('starts when you type');
    await page.getByLabel('Your test code').fill(first.solution);
    await page.clock.runFor(65_000);
    await expect(page.locator('#clock')).toHaveText(/^1:0\d of 10:00$/);
    await expect(page.locator('#review')).toBeHidden();
    await page.clock.resume();
    await runOnPage(page, first.solution);
    await expect(page.locator('#result')).toContainText(/Your time: 1:\d\d\. The target is 10 minutes\./);
    await expect(page.locator('#review details')).toHaveCount(first.followUps.length);
    await expect(page.locator('#mode-interview .mode-count')).toHaveText(`1 of ${CHALLENGES.length}`);
  });

  test('a note in the code doesn\'t count as writing it', async ({ page }) => {
    await page.goto(`${PAGE}#page-object`);
    const lesson = LESSONS.find((l) => l.id === 'page-object')!;
    await runOnPage(page, lesson.solution.replace(/  async signIn[\s\S]*?\n  }\n/, '  // async signIn( this.username.fill(\n').replace(/await loginPage\.signIn.*$/gm, ''));
    await expect(page.locator('#result')).toHaveClass(/bad/);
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
    for (const part of ['#open', '#drills', '#i-login', '#questions']) {
      await page.goto(PAGE + part);
      await page.setViewportSize({ width: 360, height: 740 });
      if (part === '#questions') await page.locator('#question-list summary').first().click();
      if (part === '#i-login') for (let i = 0; i < 4; i++) await page.locator('#hint').click(); // opens the answer and the review
      expect(await page.evaluate(() => document.documentElement.scrollWidth), part).toBeLessThanOrEqual(360);
      await page.setViewportSize({ width: 1280, height: 900 });
      const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
      expect(violations.map((v) => `${part} ${v.id}: ${v.nodes.map((n) => n.target).join(', ')}`)).toEqual([]);
    }
    expect(errors).toEqual([]);
  });
});
