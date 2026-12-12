// Turns a scan finding into a bug report: steps to recreate, expected, actual.
// Steps only use a browser and DevTools, so anyone can follow them without the scanner.

const OPEN = (page) => (page && page !== '(pasted HTML)' ? `Open ${page} in Chrome.` : 'Open the pasted HTML in Chrome (save it as a .html file and open it).');
const PHONE = 'Open DevTools › Toggle device toolbar and pick a 390×844 phone (iPhone 14).';
const AXE = 'Run the axe DevTools browser extension, or Tab to the element with a screen reader on (VoiceOver: Cmd+F5).';

// [test on the finding, (finding, page) => { steps, expected }]. First match wins.
const RULES = [
  [(f) => f.category === 'a11y' && /axe rule/.test(f.detail), (f, page) => ({
    steps: [OPEN(page), AXE, `Look at: ${f.where || 'the elements listed'}.`],
    // axe's help text is already the rule as a requirement ("Images must have alternative text").
    expected: `${f.title.replace(/ \(\d+ elements?\)$/, '')}.`,
  })],
  [(f) => /scrolls sideways on a phone/.test(f.title), (f, page) => ({
    steps: [OPEN(page), PHONE, 'Swipe left, or run document.documentElement.scrollWidth - document.documentElement.clientWidth in the console.'],
    expected: 'The page fits the screen width and only scrolls up and down (console value 0).',
  })],
  [(f) => /scrolls sideways on desktop/.test(f.title), (f, page) => ({
    steps: [`${OPEN(page)} Make the window 1366 px wide.`, 'Scroll right, or run document.documentElement.scrollWidth - document.documentElement.clientWidth in the console.'],
    expected: 'No sideways scrollbar (console value 0).',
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

function repro(f, page) {
  const hit = RULES.find(([test]) => test(f));
  const r = hit ? hit[1](f, page) : { steps: [OPEN(page)], expected: 'No problem.' };
  return { ...r, actual: [f.title, f.detail, f.where && !r.steps.join(' ').includes(f.where) ? `Where: ${f.where}` : ''].filter(Boolean).join('. ') };
}

module.exports = { repro };
