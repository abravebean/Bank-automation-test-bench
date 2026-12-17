// Turns a scan finding into a bug report: steps to recreate, expected, actual.
// Steps only use a browser and DevTools, so anyone can follow them without the scanner.

const OPEN = (page) => (page && page !== '(pasted HTML)' ? `Open ${page} in Chrome.` : 'Open the pasted HTML in Chrome (save it as a .html file and open it).');
const PHONE = 'Open DevTools › Toggle device toolbar and pick a 390×844 phone (iPhone 14).';
const SIZE_STEP = (f) => (/a phone/.test(f.title) ? PHONE
  : /a tablet/.test(f.title) ? 'Open DevTools › Toggle device toolbar and pick an 820×1180 tablet (iPad Air).'
    : 'Make the browser window 1366×900.');
const AXE = 'Run the axe DevTools browser extension, or Tab to the element with a screen reader on (VoiceOver: Cmd+F5).';

// [test on the finding, (finding, page) => { steps, expected }]. First match wins.
const FORM_STEPS = (f, page) => [
  OPEN(page),
  `Find the form: ${f.where}.`,
  f.formCase === 'odd'
    ? 'Fill every field with unusual values: a 300-character text with quotes, <b> tags and emoji, "not-an-email" for emails, -1e309 for numbers. Leave password fields empty.'
    : 'Leave every field empty.',
  'Open DevTools › Console and Network, then press the form\'s submit button and wait two seconds.',
];

const RULES = [
  [(f) => f.category === 'forms', (f, page) => ({
    steps: FORM_STEPS(f, page),
    expected: /JavaScript error/.test(f.title) ? 'The form shows a friendly message (or submits) and the console stays free of red errors.'
      : /HTTP 5xx/.test(f.title) ? 'The server answers with a success or a 4xx validation message, never a 5xx crash.'
        : /blank/.test(f.title) ? 'The page keeps its content and shows what went wrong or what happened next.'
          : /broken text/.test(f.title) ? 'Real values or a clear message, never "undefined", "NaN" or "[object Object]".'
            : 'A short, human message about what to fix, never a stack trace or technical error.',
  })],
  [(f) => f.category === 'a11y' && /axe rule/.test(f.detail), (f, page) => ({
    steps: [OPEN(page), AXE, `Look at: ${f.where || 'the elements listed'}.`],
    // axe's help text is already the rule as a requirement ("Images must have alternative text").
    expected: `${f.title.replace(/ \(\d+ elements?\)$/, '')}.`,
  })],
  [(f) => /scrolls sideways/.test(f.title), (f, page) => ({
    steps: [OPEN(page), SIZE_STEP(f), 'Swipe or scroll right, or run document.documentElement.scrollWidth - document.documentElement.clientWidth in the console.'],
    expected: 'The page fits the screen width and only scrolls up and down (console value 0).',
  })],
  [(f) => /Text is cut off/.test(f.title), (f, page) => ({
    steps: [OPEN(page), SIZE_STEP(f), `Look at: ${f.where}.`],
    expected: 'All of the text is visible, or it ends with "…" on purpose.',
  })],
  [(f) => /Text overlaps/.test(f.title), (f, page) => ({
    steps: [OPEN(page), SIZE_STEP(f), `Look at: ${f.where}.`],
    expected: 'Each piece of text has its own space and nothing is drawn on top of it.',
  })],
  [(f) => /runs off the screen/.test(f.title), (f, page) => ({
    steps: [OPEN(page), SIZE_STEP(f), `Look at: ${f.where}.`],
    expected: 'The whole bar or popup fits on the screen, including its links and buttons.',
  })],
  [(f) => /Buttons on top of each other/.test(f.title), (f, page) => ({
    steps: [OPEN(page), SIZE_STEP(f), `Look at: ${f.where}.`],
    expected: 'Each button has its own space, so the right one gets tapped.',
  })],
  [(f) => /See-through popup/.test(f.title), (f, page) => ({
    steps: [OPEN(page), SIZE_STEP(f), `Look at: ${f.where}.`],
    expected: 'The popup or banner has a solid background, so page text does not show through it.',
  })],
  [(f) => /Stretched or squashed/.test(f.title), (f, page) => ({
    steps: [OPEN(page), SIZE_STEP(f), `Look at the image: ${f.where}.`],
    expected: 'The image keeps its shape (or is cropped with object-fit: cover).',
  })],
  [(f) => /fixed box covers/.test(f.title), (f, page) => ({
    steps: [`${OPEN(page)} Use a private window so no popups were closed before.`, SIZE_STEP(f)],
    expected: 'The page content is readable without first closing a box that covers a third or more of the screen.',
  })],
  [(f) => /too small to tap/.test(f.title), (f, page) => ({
    steps: [OPEN(page), PHONE, `Try to tap: ${f.where}.`],
    expected: 'Every button and link is at least 24×24 px, so it is easy to hit with a finger.',
  })],
  [(f) => /Text too small/.test(f.title), (f, page) => ({
    steps: [OPEN(page), PHONE, `Look at: ${f.where}.`],
    expected: 'Body text is at least 12 px on a phone.',
  })],
  [(f) => /Button does nothing/.test(f.title), (f, page) => ({
    steps: [OPEN(page), SIZE_STEP(f), `Click: ${f.where || f.detail}.`],
    expected: 'Clicking the button visibly does something (opens, closes, changes the page).',
  })],
  [(f) => /Clicking a button causes/.test(f.title), (f, page) => ({
    steps: [OPEN(page), 'Open DevTools › Console.', SIZE_STEP(f), `Click: ${(f.where || '').split(':')[0]}.`],
    expected: 'The button works with no red errors in the console.',
  })],
  [(f) => /menu on a phone|Phone menu/.test(f.title), (f, page) => ({
    steps: [OPEN(page), PHONE, 'Look for a menu (☰) button and tap it.'],
    expected: 'A menu button opens the site menu with its links.',
  })],
  [(f) => /Keyboard focus/.test(f.title), (f, page) => ({
    steps: [OPEN(page), 'Click the address bar, then press Tab 15 times and watch the page.'],
    expected: 'Each link or button you Tab to shows a clear outline or highlight.',
  })],
  [(f) => /Broken image/.test(f.title), (f, page) => ({
    steps: [OPEN(page), `Find the image ${f.where}, or open DevTools › Network › Img.`],
    expected: 'The image shows.',
  })],
  [(f) => /Placeholder/.test(f.title), (f, page) => ({
    steps: [OPEN(page), `Find the text: "${f.where}".`],
    expected: 'Real content, not placeholder or code text like "undefined" or "lorem ipsum".',
  })],
  [(f) => /Broken link/.test(f.title), (f, page) => ({
    steps: [OPEN(page), `Click the link to ${f.where}.`],
    expected: 'The link opens a working page.',
  })],
  [(f) => /go nowhere/.test(f.title), (f, page) => ({
    steps: [OPEN(page), `Click the link(s): ${f.detail}.`],
    expected: 'Each link goes somewhere or is a real button.',
  })],
  [(f) => f.category === 'console', (f, page) => ({
    steps: [OPEN(page), 'Open DevTools › Console and reload.'],
    expected: 'No red errors in the console.',
  })],
  [(f) => f.category === 'network' && /HTTP \d+/.test(f.title) && /Page returned/.test(f.title), (f, page) => ({
    steps: [OPEN(page)],
    expected: 'The page loads (HTTP 200).',
  })],
  [(f) => f.category === 'network', (f, page) => ({
    steps: [OPEN(page), 'Open DevTools › Network, tick "Disable cache" and reload.', `Look for: ${f.where}.`],
    expected: 'Every request succeeds over https.',
  })],
  [(f) => f.category === 'performance', (f, page) => ({
    steps: [OPEN(page), 'Open DevTools › Network (tick "Disable cache") or Lighthouse, and reload.'],
    expected: f.detail || 'The page loads fast: under about 3 s, under 2–3 MB.',
  })],
  [(f) => /duplicate id/.test(f.title), (f, page) => ({
    steps: [OPEN(page), `In the console run: document.querySelectorAll('${(f.detail.split(',')[0] || '').replace(/ ×\d+$/, '').replace("'", "\\'")}').length`],
    expected: 'Each id is used once (1). An empty id should not be there at all.',
  })],
  [(f) => f.category === 'seo', (f, page) => ({
    steps: [OPEN(page), 'Open DevTools › Elements and look in <head> (title, meta description) and the page headings.'],
    expected: 'One <title>, one meta description and one <h1>.',
  })],
  [(f) => /viewport/.test(f.title), (f, page) => ({
    steps: [OPEN(page), PHONE],
    expected: 'The page is sized for the phone, not shown zoomed-out.',
  })],
  [(f) => f.category === 'spelling' || f.category === 'grammar', (f, page) => ({
    steps: [OPEN(page), `Find the text (Cmd+F): "${(f.where || '').replace(/^…|…$/g, '').slice(0, 80)}".`],
    expected: f.detail ? f.detail.replace(/^Did you mean: (.*)\?$/, 'Correct spelling: $1.') : 'Correct spelling and grammar.',
  })],
];

// axe's failure summary says what is wrong ("Element does not have an alt attribute"), so
// use it as the actual result instead of repeating the rule.
function axeActual(f) {
  const lines = String(f.why || '').split('\n').map((l) => l.trim()).filter((l) => l && !/^Fix (any|all) of the following/.test(l));
  if (!lines.length) return null;
  return `${(f.where || '').split('; ')[0] || 'The element'}: ${lines.slice(0, 2).join('; ')}.`.replace(/\.\.$/, '.');
}

// One plain sentence per finding: who it hurts and how. A matching ADVICE row wins over the category default.
const IMPACT_BY_CATEGORY = {
  ui: 'Visitors may find the page hard to read or use, especially on a phone.',
  a11y: 'People who use a screen reader or only a keyboard may not be able to use this part of the site.',
  links: 'Visitors who click it hit a dead end and may leave.',
  console: 'Something on the page failed behind the scenes, so a feature may not work for visitors.',
  network: 'Parts of the page may not load, or may load in an unsafe way, for visitors.',
  performance: 'The page loads slowly, so visitors on a phone or a weak connection may give up.',
  seo: 'Google may show the page badly or rank it lower, so fewer people find it.',
  spelling: 'Typos make the business look careless and can put customers off.',
  grammar: 'Mistakes in the writing make the business look careless and can put customers off.',
  forms: 'Visitors who fill in this form may lose their answers or be unable to reach you.',
};
// [test on "category: title", impact or null, fix or null]. Impact and fix are each taken from the first
// row that has one, so a fix-only row can sit before a broader impact row. Fixes are for whoever builds
// the site; `backticks` mark code, which the report shows in a <code> element. Keep each under 300 chars.
const ADVICE = [
  [/^network: Page (returned HTTP|could not be opened)/, 'The page is down, so every visitor gets an error instead of the site.', 'Check that the site is running and the address is right, and read the server or hosting logs for the error behind this status. A page that opens fine for you may be blocking automated visitors.'],
  [/^forms: .*(error message or stack trace)/, 'Visitors see a raw error, and anyone, attackers included, can read details about how the site works inside.', 'Turn off debug and detailed error output in production, show a short friendly message instead, and keep the details in the server log.'],
  [/could not run/, 'This check did not run, so this part of the site was not tested.', 'Scan again. If it keeps failing, run the axe DevTools browser extension on the page yourself.'],
  [/Broken image/, 'Visitors see an empty box or a broken picture where an image should be.', 'Fix the image address or upload the missing file. Open the address in a browser tab to check it, and match upper and lower case in the file name exactly.'],
  [/No way to open the menu/, 'Visitors on a phone cannot reach the menu, so they cannot get to other pages.', 'Add a menu button that is visible on small screens and shows the menu links when tapped: `<button aria-label="Menu" aria-expanded="false">☰</button>`.'],
  [/Phone menu button does not open/, null, 'Check that the button\'s click handler changes something that makes the links visible at phone width (a class or style that a media query does not hide again).'],
  [/Button does nothing/, 'Visitors click it and nothing happens, so they cannot do what they came to do.', 'Connect the button to something: a click handler, a form it submits, or a link. If it does work, show a sign (a message, an opened panel) so visitors can see it.'],
  [/Clicking a button causes/, 'Clicking it breaks something on the page, so visitors may get stuck.', 'Open DevTools › Console, click the button and read the red error. It names the file and line to fix, often a missing element or an undefined value.'],
  [/runs off the screen/, 'Visitors cannot reach part of the bar or popup, including links or buttons they may need.', 'Keep the box inside the screen and let it scroll: `max-width: 100%; max-height: 100dvh; overflow-y: auto;`.'],
  [/See-through popup/, 'Page text shows through the popup, so visitors struggle to read either one.', 'Give the popup a solid background, such as `background: #fff;`, instead of a transparent or semi-transparent one.'],
  [/Buttons on top of each other/, 'Visitors may tap the wrong button, because one sits on top of another.', 'Lay the buttons out with flexbox or grid and a gap, not absolute positioning, so each keeps its own space on small screens: `display: flex; gap: 8px; flex-wrap: wrap;`.'],
  [/Text is cut off/, 'Visitors cannot read all of the text, so they may miss prices or instructions.', 'If the text is cut at the bottom, use `min-height` instead of `height`, or remove `overflow: hidden`, so the box grows with its text. If it is cut at the side, let it wrap (remove `white-space: nowrap` or the fixed width). If cutting it short is intended, add `text-overflow: ellipsis` so visitors can tell.'],
  [/Text overlaps/, null, 'Remove the negative margins or absolute positioning that stack the texts, or give each its own space with flexbox or grid and a gap.'],
  [/scrolls sideways/, 'Visitors on a phone have to swipe sideways to see everything, which feels broken.', 'Find the element that is wider than the screen (named under Actual) and let it shrink or wrap. Images need `img { max-width: 100%; height: auto; }`; avoid fixed pixel widths.'],
  [/Stretched or squashed/, null, 'Set only one of width and height, or crop instead of stretching: `img { object-fit: cover; }`.'],
  [/fixed box covers/, null, 'Make the banner or sticky header a thin strip on phones, or let it scroll away with the page, so content is readable without closing it first.'],
  [/too small to tap|touch targets must be 24px/, null, 'Make each button and link at least 24×24 px (44×44 is easier to hit): `display: inline-block; min-width: 44px; min-height: 44px;`, or add padding.'],
  [/Text too small/, null, 'Use at least 12 px on phones, and 16 px for body text: `font-size: 1rem;`.'],
  [/^ui: No viewport meta tag/, null, 'Add this inside `<head>`: `<meta name="viewport" content="width=device-width, initial-scale=1">`.'],
  [/Placeholder or broken text/, null, 'Replace it with real content, or fix the code that fills it in: an empty or undefined value is being printed on the page.'],
  [/^a11y: (Zooming and scaling must not be disabled|Users should be able to zoom)/, null, 'Remove `user-scalable=no` and `maximum-scale=1` from the viewport tag: `<meta name="viewport" content="width=device-width, initial-scale=1">`.'],
  [/minimum color contrast/, 'People with weak eyesight, or anyone outside in the sun, cannot read this text.', 'Darken the text or lighten its background until the contrast ratio is at least 4.5:1 (3:1 for large text). The color picker in Chrome DevTools shows the ratio and suggests a passing color.'],
  [/color contrast|colour contrast/i, 'People with weak eyesight, or anyone outside in the sun, cannot read this text.', null],
  [/^a11y: Images must have alternative text/, null, 'Describe the picture in its alt text: `<img src="team.jpg" alt="Our team at the 2025 meetup">`. If it is purely decoration, use `alt=""`.'],
  [/^a11y: Image buttons must have alternative text/, null, 'Say what the button does: `<input type="image" src="go.png" alt="Search">`.'],
  [/^a11y: (\[role="img"\]|<svg> elements)/, null, 'Give it a name: `<svg role="img" aria-label="Sales by month">`, or `aria-labelledby` pointing at a visible caption.'],
  [/alternative text|alt text/i, 'People who use a screen reader cannot tell what this picture shows.', null],
  [/^a11y: (Form elements (must have labels|should have a visible label)|Select element must have an accessible name)/, null, 'Give the field a visible label tied to it: `<label for="email">Email</label> <input id="email" type="email">`. Use `aria-label` only when there is no room for visible text.'],
  [/must have labels|visible label/i, 'People who use a screen reader cannot tell what to type in this box.', null],
  [/^a11y: Links must have discernible text/, null, 'Give the link text, or a name if it holds only an icon: `<a href="/cart" aria-label="Shopping cart">`. For an image link, give the image alt text.'],
  [/^a11y: Buttons must have discernible text/, null, 'Give the button text, or a name if it holds only an icon: `<button aria-label="Close">×</button>`.'],
  [/^a11y: Input buttons must have discernible text/, null, 'Give it a label: `<input type="submit" value="Send">`.'],
  [/^a11y: Heading levels should only increase by one/, null, 'Do not skip heading levels: after an `<h2>` use `<h3>`, not `<h4>`. Pick the level by the page outline and style the size with CSS.'],
  [/^a11y: Page should contain a level-one heading/, null, 'Add one `<h1>` that names the page, such as `<h1>Open a business account</h1>`.'],
  [/^a11y: Headings should not be empty/, null, 'Put text in the heading, or remove the empty tag. Do not use empty headings for spacing.'],
  [/^a11y: All page content should be contained by landmarks/, null, 'Put the page content inside landmark tags: `<header>`, `<nav>`, `<main>` and `<footer>`.'],
  [/^a11y: Document should have one main landmark/, null, 'Wrap the main content of the page in one `<main>` element.'],
  [/^a11y: Document should not have more than one/, null, 'Keep one `<main>`, and one top-level `<header>` and `<footer>`. A `<header>` inside an `<article>` or `<section>` is fine.'],
  [/^a11y: <html> element must have a lang attribute/, null, 'Set the page language on the root tag: `<html lang="en">`.'],
  [/^a11y: (<html> element must have a valid value|lang attribute must have a valid value)/, null, 'Use a real language code, such as `lang="en"` or `lang="fr-CA"`.'],
  [/^a11y: Documents must have <title>/, null, 'Add a short title that is different on each page inside `<head>`: `<title>Business accounts | Acme Bank</title>`.'],
  [/duplicate id|IDs used in ARIA and labels must be unique|id attribute value must be unique/, null, 'Give every element its own id: an id may appear only once on a page. Remove empty `id=""` attributes.'],
  [/^a11y: Links must be distinguishable without relying on color/, null, 'Underline links inside text: `a { text-decoration: underline; }`, or make them stand out with more than color.'],
  [/^a11y: Frames must have an accessible name/, null, 'Describe the frame: `<iframe src="map.html" title="Map of our branch"></iframe>`.'],
  [/^a11y: Scrollable region must have keyboard access/, null, 'Make the scrolling box reachable with the Tab key: `<div tabindex="0" style="overflow: auto">`.'],
  [/^a11y: ARIA hidden element must not be focusable/, null, 'Do not put `aria-hidden="true"` on anything that holds links or buttons. Hide it fully with `display: none` or the `inert` attribute instead, or remove `aria-hidden` if people should use it.'],
  [/^a11y: Page must have means to bypass repeated blocks/, null, 'Put a skip link first on the page, `<a href="#main">Skip to main content</a>`, and give the main area `id="main"`. A `<main>` landmark or headings also satisfy this.'],
  [/^a11y: Elements should not have tabindex greater than zero/, null, 'Use `tabindex="0"` or none. Put elements in the HTML in the order people should tab through them.'],
  [/^a11y: Interactive controls must not be nested/, null, 'Do not put a button or link inside another one. Split them into two separate controls.'],
  [/^a11y: ARIA [\w ]+ (must|should) have an accessible name/, null, 'Give it a name with `aria-label="..."` or `aria-labelledby` pointing at visible text.'],
  [/^a11y: (Required ARIA|Certain ARIA roles)/, null, 'Add what axe says is missing: the required attribute (for example `aria-checked` on `role="checkbox"`) or the required child or parent role (for example `role="listitem"` inside `role="list"`). Or remove the role and use a plain HTML element instead.'],
  [/^a11y: (Elements must only use (supported|permitted) ARIA attributes|ARIA (roles used|attributes must))/, null, 'Check the ARIA attribute or role axe names in its details for spelling and allowed values, or remove it. No ARIA is better than wrong ARIA.'],
  [/^a11y: <video> elements must have captions/, null, 'Add a captions file inside the video: `<track kind="captions" src="en.vtt" srclang="en" label="English">`.'],
  [/^a11y: <video> or <audio> elements must not play automatically/, null, 'Remove the `autoplay` attribute, or show `controls` so visitors can pause or mute it.'],
  [/^a11y: Delayed refresh/, null, 'Remove the `<meta http-equiv="refresh">` tag and redirect on the server instead, or let visitors follow a link.'],
  [/^a11y: (<ul> and <ol> must only|<li> elements must be contained)/, null, 'Only put `<li>` directly inside `<ul>` or `<ol>`, and do not use `<li>` outside a list.'],
  [/^a11y: Styled <p> elements must not be used as headings/, null, 'Use a real heading tag (`<h2>` to `<h6>`) instead of a bold or large `<p>`.'],
  [/^a11y: Elements must have their visible text as part of their accessible name/, null, 'Start the `aria-label` with the words shown on screen: a button that reads "Search" can be `aria-label="Search products"`.'],
  [/Keyboard focus/, 'People who use only a keyboard cannot see where they are on the page.', 'Do not remove the focus outline. Delete `outline: none`, or style it: `:focus-visible { outline: 2px solid #1a73e8; outline-offset: 2px; }`.'],
  [/Broken link/, 'Visitors who click it land on an error page and may leave.', 'Point the link at the right address, restore the page, or redirect the old address to the new one. If the page opens fine for you, the other site may just block automated checks.'],
  [/go nowhere/, null, 'Point each link at a real address. If it only triggers something on the page, use `<button type="button">` instead of `<a href="#">`.'],
  [/^forms: .*HTTP 5xx/, 'The form crashes the server, so visitors lose what they typed and cannot reach you.', 'Check the server log for that request. Validate input on the server and answer bad or empty values with a 400 and a clear message instead of crashing.'],
  [/^forms: .*JavaScript error/, 'Submitting the form breaks the page, so visitors cannot reach you.', 'Open DevTools › Console, submit the form and read the red error. It names the file and line to fix, often a script reading a field that does not exist.'],
  [/^forms: .*broken text/, null, 'Before printing a value on the page, check it exists and show a fallback or a message when it does not.'],
  [/^forms: The page goes blank/, null, 'Check the console after submitting: a script error, or code that replaces the page with empty content. Show a confirmation or an error message in the page instead.'],
  [/^console: /, null, 'Open DevTools › Console and reload. The error names the file and line to fix; often a typo, a missing file or a value that is undefined.'],
  [/^network: Resource failed to load/, null, 'Fix the address of that file or upload the missing file. DevTools › Network shows which request fails and why.'],
  [/^network: .*insecure http/, null, 'Change those addresses from `http://` to `https://`, and check that the other host serves https.'],
  [/^performance: Large file/, null, 'Compress it: resize images to the size they are shown at and use WebP or AVIF, minify scripts and styles, and turn on gzip or brotli.'],
  [/^performance: Slow server response/, null, 'Cache the page or put a CDN in front, and look for slow database queries or an underpowered hosting plan.'],
  [/^performance: Main content (is slow|appears)/, null, 'Load the biggest image or heading first: compress the hero image, do not lazy-load it, and preload it with `<link rel="preload" as="image" href="hero.jpg">`.'],
  [/^performance: Page takes/, null, 'Defer or remove scripts you do not need, compress images and turn on caching. DevTools › Network, sorted by size or time, shows the heaviest files.'],
  [/^performance: (Layout jumps|Some layout shift)/, null, 'Reserve space before things load: `<img src="a.jpg" width="800" height="600">`, and fixed heights for banners, ads and embeds.'],
  [/^performance: Heavy page/, null, 'Compress images, drop unused scripts and fonts, and lazy-load pictures below the first screen with `loading="lazy"`.'],
  [/^performance: .* network requests/, null, 'Remove scripts, styles and fonts you do not use, combine small files, and lazy-load pictures below the first screen.'],
  [/^seo: Page has no <title>/, null, 'Add a short title that is different on each page inside `<head>`: `<title>Business accounts | Acme Bank</title>`.'],
  [/^seo: No meta description/, null, 'Add a one-sentence summary of about 150 characters inside `<head>`: `<meta name="description" content="Open a business account online in 10 minutes.">`.'],
  [/^seo: No <h1> heading/, null, 'Add one `<h1>` that names the page, such as `<h1>Open a business account</h1>`.'],
  [/^seo: .*<h1> headings/, null, 'Keep one `<h1>` for the page topic and change the others to `<h2>` or `<h3>`.'],
  [/^spelling: /, null, 'Correct the word where the text is written (the page source or your CMS). If it is a name or a term that is spelled right, you can ignore this.'],
  [/^grammar: Repeated word/, null, 'Delete the repeated word.'],
  [/^grammar: "a" before a vowel sound/, null, 'Use "an" before a vowel sound ("an apple"). If the next word starts with a consonant sound, such as "university", "a" is right.'],
  [/^grammar: "an" before a consonant sound/, null, 'Use "a" before a consonant sound ("a book"). If the next word starts with a vowel sound, such as "hour", "an" is right.'],
  [/^grammar: Missing space after/, null, 'Add a space after the punctuation mark. If it is part of a web address or code, ignore this.'],
];
const FIX_BY_CATEGORY = {
  a11y: 'Run the axe DevTools browser extension on the page, select this issue and follow its "How to fix" steps.',
};
const advice = (f, col) => (ADVICE.find((row) => row[col] && row[0].test(`${f.category}: ${f.title}`)) || [])[col];
const impact = (f) => advice(f, 1) || IMPACT_BY_CATEGORY[f.category] || '';
const fix = (f) => advice(f, 2) || FIX_BY_CATEGORY[f.category] || '';

function repro(f, page) {
  const hit = RULES.find(([test]) => test(f));
  const r = hit ? hit[1](f, page) : { steps: [OPEN(page)], expected: 'No problem.' };
  const axe = f.category === 'a11y' && axeActual(f);
  if (axe) return { ...r, impact: impact(f), fix: fix(f), actual: axe };
  const parts = [f.title, f.detail, f.where && !r.steps.join(' ').includes(f.where) ? `Where: ${f.where}` : ''].filter(Boolean);
  return { ...r, impact: impact(f), fix: fix(f), actual: `${parts.map((p) => p.replace(/\.+$/, '')).join('. ')}.` };
}

module.exports = { repro };
