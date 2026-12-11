// The dashboard's Bug Hunt tab (public/bug-hunt.html): leaderboard, quality-vs-cost chart,
// bug-caught matrix and run replay, rendered from the committed reference results.
import { test, expect } from '@playwright/test';
import { AxeBuilder } from '@axe-core/playwright';

test.describe('Bug Hunt dashboard tab', { tag: '@R36' }, () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/bug-hunt.html');
    await expect(page.getByTestId('bh-leaderboard')).toBeVisible();
  });

  test('is linked from the main nav', async ({ page }) => {
    await page.goto('/');
    await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Bug Hunt' }).click();
    await expect(page).toHaveURL(/\/bug-hunt\.html$/);
    await expect(page.getByRole('heading', { level: 1, name: 'Bug Hunt' })).toBeVisible();
  });

  test('leaderboard has one row per configuration, with the API\'s numbers', async ({ page, request }) => {
    const { runs } = await (await request.get('/api/bug-hunt/runs')).json();
    const configs = new Set(runs.map((r: { agent: string; model: string; bugProfile: string }) => `${r.agent}|${r.model}|${r.bugProfile}`));
    const rows = page.getByTestId('bh-leaderboard').locator('tbody tr');
    await expect(rows).toHaveCount(configs.size);
    const baseline = rows.filter({ hasText: 'Playwright suite' });
    await expect(baseline).toContainText('not AI');
    const pw = runs.find((r: { model: string }) => r.model === 'baseline-playwright');
    await expect(baseline.locator('td').nth(1)).toContainText(`${Math.round(pw.recall * 100)}%`);
  });

  test('chart plots one labelled point per configuration, with a legend and a keyboard tooltip', async ({ page }) => {
    const chart = page.getByTestId('bh-chart');
    const rows = await page.getByTestId('bh-leaderboard').locator('tbody tr').count();
    await expect(chart.locator('.bh-point')).toHaveCount(rows);
    await expect(chart.getByRole('list', { name: 'Legend' })).toContainText('Red-team agent');
    await expect(chart.locator('svg')).toHaveAttribute('aria-label', /Recall against cost per run/);
    const point = chart.locator('.bh-point').first();
    await point.focus();
    await expect(chart.getByRole('tooltip')).toBeVisible();
    await expect(chart.getByRole('tooltip')).toContainText(/recall \d+%/);
  });

  test('matrix lists all 20 bugs and marks the ones each configuration caught', async ({ page }) => {
    const matrix = page.getByTestId('bh-matrix');
    await expect(matrix.locator('tbody tr')).toHaveCount(20);
    // The scripted red-team plan reliably finds A03 (system prompt leak).
    const cell = matrix.locator('td[aria-label^="A03 found in"][aria-label$="by Red team · Scripted plan"]');
    await expect(cell).toHaveText(/^[1-9]\d*\/\d+$/);
    // Functional configurations show A bugs as out of scope.
    await expect(matrix.locator('td[aria-label="A03 not in Functional · Playwright suite\'s scope"]')).toHaveText('·');
  });

  test('replay shows a run\'s findings with verdicts, screenshots and every step', async ({ page, request }) => {
    // A run that kept its screenshots (the reference results keep them for run 1 only).
    const { runs } = await (await request.get('/api/bug-hunt/runs')).json();
    let id = '';
    for (const r of runs.filter((x: { model: string; truePositives: number }) => x.model === 'scripted' && x.truePositives > 0)) {
      if ((await (await request.get(`/api/bug-hunt/runs/${r.id}`)).json()).hasScreenshots) { id = r.id; break; }
    }
    expect(id, 'a scripted run with screenshots').not.toBe('');
    await page.getByTestId('bh-replay-select').selectOption(id);
    const replay = page.getByTestId('bh-replay');
    await expect(replay.getByTestId('bh-findings').locator('> li').first()).toBeVisible();
    await expect(replay.locator('.bh-verdict').first()).toHaveText(/matches [FA]\d\d|false positive|duplicate/);
    await expect(replay.getByTestId('bh-timeline').locator('> li').first()).toContainText('Step 1');
    const img = replay.locator('.bh-shot img').first();
    await expect(img).toBeVisible();
    await img.scrollIntoViewIfNeeded();
    await expect.poll(() => img.evaluate((i: HTMLImageElement) => i.complete && i.naturalWidth > 0)).toBe(true);
    await replay.getByTestId('bh-timeline').locator('summary').first().click();
    await expect(replay.locator('.bh-pre').first()).toBeVisible();
  });

  test('has no WCAG 2.1 A/AA violations', async ({ page }) => {
    await expect(page.getByTestId('bh-timeline')).toBeVisible();
    const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
    expect(results.violations.map((v) => `${v.id}: ${v.nodes.length}`)).toEqual([]);
  });
});
