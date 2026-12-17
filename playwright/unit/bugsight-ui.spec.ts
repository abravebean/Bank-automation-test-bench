import { test, expect, type Page } from '@playwright/test';
import * as fs from 'node:fs';
import * as http from 'node:http';
import * as path from 'node:path';
import type { AddressInfo } from 'node:net';

// The Bugsight page (public/showcase/index.html + scan.js) against a recorded scan stream: what a visitor
// sees while it runs (a checklist of steps) and after (verdict, the 8 checks, problems grouped by urgency).

const ROOT = path.join(__dirname, '../../public/showcase');
const TYPES: Record<string, string> = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml' };
let server: http.Server;
let base = '';

test.beforeAll(async () => {
  server = http.createServer((req, res) => {
    const rel = decodeURIComponent((req.url || '/').split('?')[0]).replace(/^\/showcase\/?/, '') || 'index.html';
    const file = path.join(ROOT, rel);
    if (!file.startsWith(ROOT) || !fs.existsSync(file)) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream' });
    res.end(fs.readFileSync(file));
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/showcase/`;
});
test.afterAll(() => new Promise<void>((r) => server.close(() => r())));

const bug = (id: string, severity: string, area: string, title: string) => ({
  id, severity, area, title,
  impact: `Why ${title} matters.`,
  fix: 'Set `max-width: 100%` on it.',
  where: '.rb-rec',
  page: 'https://example.com/',
  steps: ['Open https://example.com/ in Chrome.', 'Look at .rb-rec.'],
  expected: 'It fits.',
  actual: 'It does not fit.',
});
const DONE = {
  type: 'done', site: 'example.com', url: 'https://example.com/', grade: { letter: 'B', score: 82 },
  counts: { high: 1, medium: 1, low: 1 }, total: 3, checked: { buttons: 4, forms: 1, links: 20, sizes: 3 }, ms: 21000, pages: 1, reportId: 'abc',
  bugs: [
    bug('1', 'high', 'ui', 'A fixed bar runs off the screen on a phone'),
    bug('2', 'medium', 'a11y', 'Elements must meet minimum color contrast ratio thresholds (3 elements)'),
    bug('3', 'low', 'performance', 'Large file: 1.6 MB'),
  ],
};
const sse = (events: object[]) => events.map((e) => `data: ${JSON.stringify(e)}\n\n`).join('');
const PROGRESS = ['Opening the page on desktop', 'Checking layout and accessibility', 'Submitting form 1 (empty)'].map((msg) => ({ type: 'progress', msg }));

async function scanWith(page: Page, body: string) {
  await page.route('**/api/showcase/report/scan?**', (route) => route.fulfill({ status: 200, contentType: 'text/event-stream', body }));
  await page.goto(base);
  await page.fill('#hero-url', 'https://example.com');
  await page.click('#scan-go');
}

test('while scanning: a checklist of the six steps and a progress bar, not a log', async ({ page }) => {
  let release: () => void = () => {};
  const held = new Promise<void>((r) => { release = r; });
  await page.route('**/api/showcase/report/scan?**', async (route) => {
    await held; // answered only after the checks below: the visitor is looking at the checklist
    await route.fulfill({ status: 200, contentType: 'text/event-stream', body: sse([...PROGRESS, DONE]) });
  });
  await page.goto(base);
  await page.fill('#hero-url', 'https://example.com');
  await page.click('#scan-go');
  const steps = page.locator('.scan-steps > li');
  await expect(steps).toHaveCount(6);
  await expect(steps.first()).toContainText('Open the site in a real browser');
  await expect(page.locator('[role=progressbar]')).toBeVisible();
  await expect(page.locator('.progress-hint')).toContainText('about 30 seconds');
  release();
  await expect(page.locator('.verdict')).toBeVisible();
});

test('result: verdict first, the 8 checks, problems grouped by urgency in plain words', async ({ page }) => {
  await scanWith(page, sse([...PROGRESS, DONE]));
  const verdict = page.locator('.verdict');
  await expect(verdict.locator('.verdict-title')).toHaveText('Something on this site is broken');
  await expect(verdict).toContainText('82/100');
  await expect(page.locator('#verdict-title')).toBeFocused();
  await expect(page.locator('#scan-status')).toContainText('Scan finished');

  // The scoreboard: every check listed, passed or with its problems.
  await expect(page.locator('.board .tile')).toHaveCount(8);
  await expect(page.locator('.tile-pass')).toHaveCount(5);
  await expect(page.locator('.tile-high')).toContainText('Layout and buttons');
  await expect(page.locator('.tile-high')).toContainText('fix now');

  // Groups in order of urgency, each with a line on what it means.
  await expect(page.locator('.group-head .sev')).toHaveText(['Fix now', 'Fix soon', 'Nice to fix']);
  await expect(page.locator('.group-help').first()).toContainText('Fix them first');

  // A developer's rule name becomes plain words; the rule stays in the folded technical details.
  const contrast = page.locator('.bug-card', { hasText: 'hard to read' });
  await expect(contrast.locator('h4')).toHaveText('Some text is hard to read (low contrast) (3 places)');
  const tech = contrast.locator('details.bug-tech');
  await expect(tech.getByText('Steps to reproduce')).toBeHidden();
  await tech.locator('summary').click();
  await expect(tech).toContainText('Elements must meet minimum color contrast ratio thresholds');
  await expect(tech.getByText('Steps to reproduce')).toBeVisible();

  // "What it checks" on the home page gives way to the scoreboard.
  await expect(page.getByRole('heading', { name: 'What it checks' })).toBeHidden();
});

test('a check with problems filters the list, and clicking it again shows everything', async ({ page }) => {
  await scanWith(page, sse([DONE]));
  const speed = page.locator('button.tile', { hasText: 'Speed' });
  await speed.click();
  await expect(speed).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('.bug-card')).toHaveCount(1);
  await expect(page.locator('.bug-card h4')).toHaveText('Large file: 1.6 MB');
  await expect(page.locator('.filter-note')).toContainText('Showing only speed problems');
  await speed.click();
  await expect(page.locator('.bug-card')).toHaveCount(3);
  await expect(page.locator('.filter-note')).toBeHidden();
});

test('a clean site says so plainly', async ({ page }) => {
  await scanWith(page, sse([{ ...DONE, grade: { letter: 'A', score: 100 }, counts: { high: 0, medium: 0, low: 0 }, total: 0, bugs: [] }]));
  await expect(page.locator('.verdict-title')).toHaveText('No problems found');
  await expect(page.locator('.tile-pass')).toHaveCount(8);
  await expect(page.locator('.all-clear')).toContainText('All 8 checks passed');
});

test('a stream that ends without a result says the scan stopped', async ({ page }) => {
  await scanWith(page, sse(PROGRESS));
  await expect(page.locator('.scan-note.scan-err')).toContainText('stopped before it finished');
  await expect(page.locator('#scan-status')).toContainText('stopped before it finished');
});
