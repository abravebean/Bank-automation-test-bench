import { test, expect } from '@playwright/test';
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as http from 'node:http';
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
      if (!f.why) expect(f.actual, f.title).toContain(f.title);
    }
    for (const f of r.pages[0].findings) expect(f.actual, f.title).not.toMatch(/\.\./);
    const alt = r.pages[0].findings.find((f: any) => /alternative text/.test(f.title));
    expect(alt.actual).toMatch(/does not have an alt attribute/);
    const typo = r.pages[0].findings.find((f: any) => f.title.includes('"recieve"'));
    expect(typo.expected).toBe('Correct spelling: receive, relieve.');
  });

  test('layout findings get specific bug-report steps', () => {
    const { repro } = require('../../lib/site-scan/repro');
    for (const [title, size] of [
      ['A fixed bar or popup runs off the screen on a phone', /390×844/], ['See-through popup or banner on desktop', /1366×900/], ['Buttons on top of each other on a phone', /390×844/],
    ] as const) {
      const r = repro({ category: 'ui', title, detail: 'Some detail.', where: '#cookie' }, 'https://x.test/');
      expect(r.steps, title).toHaveLength(3);
      expect(r.steps[1]).toMatch(size);
      expect(r.steps[2]).toBe('Look at: #cookie.');
      expect(r.expected, title).not.toBe('No problem.');
      expect(r.actual, title).toBe(`${title}. Some detail.`);
    }
  });

  test('more pages never means the start page again under another name (/index.html, /?, a trailing slash)', async () => {
    const body: Record<string, string> = { '/': '<a href="/index.html">Home</a> <a href="/?">Top</a> <a href="/about">About</a> <a href="/about/">About</a> <a href="/shop">Shop</a>' };
    const server = http.createServer((req, res) => {
      res.setHeader('content-type', 'text/html');
      res.end(`<!doctype html><html lang="en"><head><title>t</title><meta name="viewport" content="width=device-width"></head><body><main><h1>t</h1>${body[(req.url || '/').split('?')[0]] || '<p>ok</p>'}</main></body></html>`);
    });
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    try {
      const r = await scanSite({ url: `http://127.0.0.1:${(server.address() as any).port}/`, pages: 3 }, { annotate: 0, checkLinks: false, uiOnly: true });
      expect(r.pages.map((p: any) => new URL(p.target).pathname)).toEqual(['/', '/about', '/shop']);
    } finally {
      server.close();
    }
  });

  test('reports nothing on a clean page', async () => {
    const r = await scanSite({ html: fixture('clean-page.html') });
    expect(titles(r)).toEqual([]);
  });

  // Things that fooled the first version on a real site (capco.com, 2026-12-12), plus the
  // broken cookie banner it missed there.
  test('no false alarms for hidden skip links, button menus, clipped overflow, icon links or footnotes; catches a broken banner', async () => {
    const r = await scanSite({ html: fixture('tricky-page.html') }, { uiOnly: true, annotate: 0 });
    expect(titles(r).sort()).toEqual([
      'ui: A fixed bar or popup runs off the screen on desktop, a tablet and a phone',
      'ui: Buttons on top of each other on desktop, a tablet and a phone',
      'ui: See-through popup or banner on a phone',
    ]);
  });

  test('the worst bugs get a screenshot with an arrow on the problem, and progress is reported', async () => {
    const progress: string[] = [];
    const r = await scanSite({ html: fixture('buggy-page.html') }, { uiOnly: true, annotate: 3, onProgress: (m: string) => progress.push(m) });
    const top = r.pages[0].findings.filter((f: any) => f.rank).sort((a: any, b: any) => a.rank - b.rank);
    expect(top.map((f: any) => f.rank)).toEqual([1, 2, 3]);
    for (const f of top) {
      expect(f.shot, f.title).toMatch(/^data:image\/jpeg;base64,/);
      expect(f.pointed, f.title).toBe(true); // all three point at an element
    }
    expect(r.pages[0].findings.filter((f: any) => f.shot)).toHaveLength(3);
    expect(progress.join('\n')).toMatch(/opening the page[\s\S]*phone layout[\s\S]*drawing screenshots of the top 3 bugs/);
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

  // Benchmark false alarm (github.com, 2026-12-16): "de facto". A real typo beside the Latin stays.
  test('spelling skips Latin phrases in English (de facto, bona fide, ad hoc) but not the typo next to them', () => {
    const text = 'It is the de facto tool. Bona fide offers, ad hoc fixes, the status quo and vice versa, a priori. This sentance has a typo.';
    expect(checkText(text).map((f: any) => f.text)).toEqual(['sentance']);
  });

  // Benchmark false alarms (2026-12-16): usernames, brands, newer words, foreign words, "a UN".
  test('spelling and grammar skip usernames, newer words and "a UN"; typos stay at most 5, closest first', () => {
    const text = [
      'Posted by slopinthebag and jarboot and todsacerdoti about the new chatbot and the changelog.',
      'We fundraise for stablecoins and shoppable docuseries, and the uptime of the repo is great.',
      'Nvidia and Banksy and yeetosaurusrex joined a UN panel with a Uruguayan guest, a UK team and a USB hub.',
    ].join('\n');
    expect(checkText(text)).toEqual([]);
    expect(checkText('We send a error and a apple.').map((f: any) => f.title)).toHaveLength(2);
    const many = 'recieve, wich, seperate, definately, occured, untill, adress, begining'.split(', ').map((w) => `We ${w} it.`).join('\n');
    expect(checkText(many).filter((f: any) => f.category === 'spelling')).toHaveLength(5);
  });

  test('text inside non-English lang elements is not spell-checked', async () => {
    const r = await scanSite({ html: fixture('lang-page.html') });
    expect(titles(r).join('\n')).not.toMatch(/spelling|grammar/);
  });

  test('link text is not spell-checked, but a typo in the paragraph beside it is', async () => {
    const t = titles(await scanSite({ html: fixture('link-page.html') })).join('\n');
    expect(t).not.toMatch(/"wich"/);
    expect(t).toMatch(/spelling: .*"recieve"/);
    // Link text "rec" and "sepa" must not cut words apart ("ieve", "rate" would be fake typos).
    expect(t).toMatch(/spelling: .*"seperate"/);
    expect(t).not.toMatch(/"ieve"|"rate note"|"note"/);
  });

  test('a non-English page (html lang="de") gets no spelling and no inline-script placeholder findings', async () => {
    const t = titles(await scanSite({ html: fixture('lang-de-page.html') })).join('\n');
    expect(t).not.toMatch(/spelling|grammar|placeholder|undefined|NaN/i);
  });

  test('spelling catches swapped neighbouring letters (Damerau distance 1)', () => {
    const t = checkText('We beleive it.\nMy freind is here.\nWe acheive it.').map((f: any) => f.title);
    expect(t).toEqual(['Possible misspelling: "beleive"', 'Possible misspelling: "freind"', 'Possible misspelling: "acheive"']);
  });

  // False alarms seen on bank.kevinvtran.dev and applypilot.kevinvtran.dev (2026-12-13): company
  // names on their own line in a job list, code samples, and a word cut off with an ellipsis.
  test('spelling skips company names in lists, code samples and cut-off words', () => {
    const text = [
      'Sales Development Representative', 'Sales', 'Clera', 'Chicago, Illinois, United States',
      'Machine Learning Engineer L2', 'Twilio', 'Remote - US', 'Cerebras', 'Muon Space', 'Charta Health',
      'Palo Alto, CA, United States', 'ibotta', 'Hybrid - Denver, Colorado',
      "test('test', async ({ page }) => {", 'Copy it to tests/negative.spec.ts and run:', 'npx playwright test',
      'Lockout not enforced after repeated failed sig…', '2d ago A', 'Agile Delivery Lead', 'an', 'Senior Engineer',
    ].join('\n');
    expect(checkText(text)).toEqual([]);
    // Real typos in sentences, and in a list line that reads as prose, are still caught.
    expect(checkText('Clera\nWelcom to our job board.\nApply now to recieve updates.').map((f: any) => f.title)).toEqual([
      'Possible misspelling: "Welcom"', 'Possible misspelling: "recieve"',
    ]);
  });
});

test('@site-scan every finding gets a plain-words impact; a title override beats the category default', () => {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const { repro } = require('../../lib/site-scan/repro');
  const impactOf = (category: string, title: string) => repro({ category, title, detail: '', where: '', severity: 'low' }, 'https://a.test/').impact;
  const cats = ['ui', 'a11y', 'links', 'console', 'network', 'performance', 'seo', 'spelling', 'grammar', 'forms'];
  for (const c of cats) expect(impactOf(c, 'Something generic'), c).toMatch(/\S/);
  expect(impactOf('ui', 'Something generic')).not.toBe(impactOf('ui', 'Button does nothing when clicked on desktop (1)'));
  expect(impactOf('ui', 'Button does nothing when clicked on desktop (1)')).toMatch(/nothing happens/);
  expect(impactOf('a11y', 'Images must have alternative text')).toMatch(/screen reader/);
  expect(impactOf('forms', 'Form JavaScript error')).toMatch(/Submitting the form/);
  expect(impactOf('links', 'Broken link (404)')).toMatch(/error page/);
});

// Every title the scanner can produce (finding() calls in index.js, ui.js, forms.js, spelling.js) names its own fix.
test('@site-scan every finding title gets its own how-to-fix, and common axe rules do not fall back to the generic one', () => {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const { repro } = require('../../lib/site-scan/repro');
  const fixOf = (category: string, title: string) => repro({ category, title, detail: '', where: '', severity: 'low' }, 'https://a.test/').fix as string;
  const titles: Array<[string, string]> = [
    ['network', 'Page returned HTTP 404'], ['network', 'Page could not be opened'], ['ui', 'Broken image'], ['ui', 'Placeholder or broken text on the page'],
    ['links', '2 link(s) go nowhere (href="#" or empty)'], ['a11y', '2 duplicate id(s)'], ['seo', 'Page has no <title>'], ['seo', 'No meta description'],
    ['ui', 'No viewport meta tag'], ['seo', 'No <h1> heading'], ['seo', '2 <h1> headings (expected 1)'], ['a11y', 'Accessibility check could not run'],
    ['console', 'JavaScript error in the console'], ['network', 'Resource failed to load (404)'], ['network', '2 insecure http:// request(s) on an https page'],
    ['performance', 'Large file: 3.1 MB'], ['performance', 'Slow server response: 2000 ms to first byte'], ['performance', 'Main content is slow to appear: LCP 5000 ms'],
    ['performance', 'Main content appears a bit slowly: LCP 3000 ms'], ['performance', 'Page takes 9.0 s to fully load'], ['performance', 'Layout jumps around while loading (CLS 0.3)'],
    ['performance', 'Some layout shift while loading (CLS 0.2)'], ['performance', 'Heavy page: 6.0 MB downloaded'], ['performance', '200 network requests on one page'],
    ['links', 'Broken link (404)'],
    ['ui', 'Page scrolls sideways on a phone (40px too wide)'], ['ui', 'Text is cut off on a phone (2 places)'], ['ui', 'Text overlaps other text on a phone'],
    ['ui', 'Stretched or squashed image on a phone'], ['ui', 'A fixed bar or popup runs off the screen on a phone'], ['ui', 'Buttons on top of each other on a phone'],
    ['ui', 'See-through popup or banner on a phone'], ['ui', 'A fixed box covers much of the screen on a phone'], ['ui', 'Buttons or links too small to tap on a phone (3)'],
    ['ui', 'Text too small to read on a phone'], ['ui', 'Clicking a button causes a JavaScript error on a phone'], ['ui', 'Button does nothing when clicked on a phone (2)'],
    ['ui', 'No way to open the menu on a phone'], ['ui', 'Phone menu button does not open the menu'], ['a11y', "Keyboard focus can't be seen (3 of the first 15 Tab stops)"],
    ['forms', 'Submitting the form causes a JavaScript error'], ['forms', 'Form submit makes the server fail (HTTP 5xx)'],
    ['forms', 'Submitting the form shows an error message or stack trace to visitors'], ['forms', 'Submitting the form shows broken text (undefined, NaN or [object Object])'],
    ['forms', 'The page goes blank after submitting the form'],
    ['spelling', 'Possible misspelling: "recieve"'], ['grammar', 'Repeated word: "the the"'], ['grammar', '"a" before a vowel sound: "a apple" (should be "an"?)'],
    ['grammar', '"an" before a consonant sound: "an book" (should be "a"?)'], ['grammar', 'Missing space after comma: "yes,no"'], ['grammar', 'Missing space after full stop: "end.Next"'],
  ];
  const fallback = fixOf('a11y', 'Some rule nobody wrote advice for (1 element)');
  expect(fallback).toMatch(/axe DevTools/);
  const axeOwn = /could not run|Keyboard focus|duplicate id/;
  expect(titles.filter(([c, t]) => !fixOf(c, t) || (c === 'a11y' && fixOf(c, t) === fallback && !axeOwn.test(t)))).toEqual([]);
  // Common axe rules, by their help text.
  const axeHelp = ['Images must have alternative text', 'Elements must meet minimum color contrast ratio thresholds', 'Form elements must have labels', 'Links must have discernible text',
    'Buttons must have discernible text', 'Heading levels should only increase by one', 'All page content should be contained by landmarks', 'Document should have one main landmark',
    '<html> element must have a lang attribute', '<html> element must have a valid value for the lang attribute', 'Page should contain a level-one heading',
    'Documents must have <title> element to aid in navigation', 'Zooming and scaling must not be disabled', 'Select element must have an accessible name', 'Frames must have an accessible name',
    'Image buttons must have alternative text', 'Links must be distinguishable without relying on color', 'Headings should not be empty', 'Page must have means to bypass repeated blocks'];
  expect(axeHelp.filter((h) => fixOf('a11y', `${h} (2 elements)`) === fallback)).toEqual([]);
  expect(fixOf('a11y', 'Images must have alternative text (1 element)')).toContain('<img src="team.jpg" alt="Our team at the 2025 meetup">');
  // Enhanced contrast is a 7:1 rule, so it must not borrow the 4.5:1 advice.
  expect(fixOf('a11y', 'Elements must meet enhanced color contrast ratio thresholds (1 element)')).toBe(fallback);
  expect(fixOf('ui', 'Something generic')).toBe('');
  expect([...titles.map(([c, t]) => fixOf(c, t)), ...axeHelp.map((h) => fixOf('a11y', h))].filter((x) => x.length > 300)).toEqual([]);
});
