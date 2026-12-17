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
    expected: 'The whole popup or banner fits on the screen, including its buttons.',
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

// One plain sentence per finding: who it hurts and how. Title overrides win over the category default.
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
const IMPACT_BY_TITLE = [
  [/^network: Page (returned HTTP|could not be opened)/, 'The page is down, so every visitor gets an error instead of the site.'],
  [/^forms: .*(error message or stack trace)/, 'Visitors see a raw error, and anyone, attackers included, can read details about how the site works inside.'],
  [/could not run/, 'This check did not run, so this part of the site was not tested.'],
  [/Broken image/, 'Visitors see an empty box or a broken picture where an image should be.'],
  [/No way to open the menu/, 'Visitors on a phone cannot reach the menu, so they cannot get to other pages.'],
  [/Button does nothing/, 'Visitors click it and nothing happens, so they cannot do what they came to do.'],
  [/Clicking a button causes/, 'Clicking it breaks something on the page, so visitors may get stuck.'],
  [/runs off the screen/, 'Visitors cannot reach all of the popup, including buttons they may need to close it.'],
  [/See-through popup/, 'Page text shows through the popup, so visitors struggle to read either one.'],
  [/Buttons on top of each other/, 'Visitors may tap the wrong button, because one sits on top of another.'],
  [/Text is cut off/, 'Visitors cannot read all of the text, so they may miss prices or instructions.'],
  [/scrolls sideways/, 'Visitors on a phone have to swipe sideways to see everything, which feels broken.'],
  [/color contrast|colour contrast/i, 'People with weak eyesight, or anyone outside in the sun, cannot read this text.'],
  [/alternative text|alt text/i, 'People who use a screen reader cannot tell what this picture shows.'],
  [/must have labels|visible label/i, 'People who use a screen reader cannot tell what to type in this box.'],
  [/Keyboard focus/, 'People who use only a keyboard cannot see where they are on the page.'],
  [/Broken link/, 'Visitors who click it land on an error page and may leave.'],
  [/^forms: .*HTTP 5xx/, 'The form crashes the server, so visitors lose what they typed and cannot reach you.'],
  [/^forms: .*JavaScript error/, 'Submitting the form breaks the page, so visitors cannot reach you.'],
];
const impact = (f) => (IMPACT_BY_TITLE.find(([re]) => re.test(`${f.category}: ${f.title}`)) || [])[1] || IMPACT_BY_CATEGORY[f.category] || '';

function repro(f, page) {
  const hit = RULES.find(([test]) => test(f));
  const r = hit ? hit[1](f, page) : { steps: [OPEN(page)], expected: 'No problem.' };
  const axe = f.category === 'a11y' && axeActual(f);
  if (axe) return { ...r, impact: impact(f), actual: axe };
  const parts = [f.title, f.detail, f.where && !r.steps.join(' ').includes(f.where) ? `Where: ${f.where}` : ''].filter(Boolean);
  return { ...r, impact: impact(f), actual: `${parts.map((p) => p.replace(/\.+$/, '')).join('. ')}.` };
}

module.exports = { repro };
