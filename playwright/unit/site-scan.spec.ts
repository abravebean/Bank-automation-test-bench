import { test, expect } from '@playwright/test';
import * as fs from 'node:fs';
import * as path from 'node:path';
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { scanSite } = require('../../lib/site-scan');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { checkText } = require('../../lib/site-scan/spelling');

const fixture = (name: string) => fs.readFileSync(path.join(__dirname, '../fixtures/site-scan', name), 'utf8');
const titles = (r: any) => r.pages.flatMap((p: any) => p.findings.map((f: any) => `${f.category}: ${f.title}`));

test.describe('@site-scan site scanner', () => {
  test('finds every planted bug in pasted HTML', async () => {
    const r = await scanSite({ html: fixture('buggy-page.html') });
    const t = titles(r).join('\n');
    for (const want of [
      /spelling: .*"Welcom"/, /spelling: .*"recieve"/, /grammar: Repeated word: "the the"/, /grammar: .*"a error"/,
      /grammar: Missing space after comma/, /grammar: Missing space after full stop/,
      /ui: Broken image/, /ui: Page scrolls sideways on desktop, a tablet and a phone/,
      /ui: Placeholder or broken text/, /ui: No viewport meta tag/, /links: 1 link\(s\) go nowhere/,
      /a11y: Images must have alternative text/, /a11y: Form elements must have labels/, /a11y: .*lang attribute/,
      /console: JavaScript error/,
      // UI checks at desktop, tablet and phone size, with clicks.
      /ui: Text is cut off on desktop, a tablet and a phone/, /ui: Text overlaps other text on desktop/, /ui: Stretched or squashed image on desktop/,
      /ui: A fixed box covers much of the screen on desktop, a tablet and a phone/, /ui: Buttons or links too small to tap on a phone/,
      /ui: Text too small to read on a phone/, /ui: Button does nothing when clicked on desktop \(1\)/,
      /ui: Clicking a button causes a JavaScript error on desktop/, /ui: No way to open the menu on a phone/,
      /a11y: Keyboard focus can't be seen/,
    ]) expect(t).toMatch(want);
    const shots = r.pages[0].metrics.shots;
    for (const size of ['desktop', 'tablet', 'phone']) expect(shots[size]).toMatch(/^data:image\/jpeg;base64,/);
    expect(r.summary.high).toBeGreaterThan(0);
    // Every finding is also a bug report.
    for (const f of r.pages[0].findings) {
      expect(f.steps.length, f.title).toBeGreaterThan(0);
      expect(f.expected, f.title).toBeTruthy();
      expect(f.actual, f.title).toContain(f.title);
    }
    const typo = r.pages[0].findings.find((f: any) => f.title.includes('"recieve"'));
    expect(typo.expected).toBe('Correct spelling: receive, relieve.');
  });

  test('reports nothing on a clean page', async () => {
    const r = await scanSite({ html: fixture('clean-page.html') });
    expect(titles(r)).toEqual([]);
  });

  test('UI-only mode skips spelling, links, speed and SEO', async () => {
    const r = await scanSite({ html: fixture('buggy-page.html') }, { uiOnly: true });
    const cats = new Set(r.pages[0].findings.map((f: any) => f.category));
    expect([...cats].sort()).toEqual(['a11y', 'console', 'links', 'ui']);
    expect(titles(r).join('\n')).not.toMatch(/spelling|grammar|seo|performance/);
  });

  test('spelling skips names, jargon, URLs and British spellings', () => {
    const text = 'Capco helps clients with fintech. Visit capco.com or email info@capco.com. Our organisation is colour-blind friendly. Barclays and Lloyds agree.';
    expect(checkText(text)).toEqual([]);
  });

  // False alarms seen on a real site (capco.com, 2026-12-12).
  test('spelling skips German lines, author names, URL parameters and dropdown labels', () => {
    const text = [
      'Wie KI die Versicherung grundlegend verändert und welche Chancen sich ergeben',
      'Ein digitale Plattform, die Banken begleiten kann',
      'Chinmoy Costa',
      'Read more at example.com/page?guccounter=1',
      'Belgium\nBelgium - Brussels',
      'Our siloed teams use Glassdoor and Gartner.',
    ].join('\n');
    expect(checkText(text)).toEqual([]);
    expect(checkText('Welcom to the site.\nWe recieve mail.').map((f: any) => f.title)).toEqual([
      'Possible misspelling: "Welcom"', 'Possible misspelling: "recieve"',
    ]);
  });
});
