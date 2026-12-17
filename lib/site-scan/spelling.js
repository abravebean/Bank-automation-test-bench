// Spelling and simple grammar checks for page text. No API key: Hunspell dictionaries
// (US + UK English, so "organisation" and "organization" both pass) via nspell, plus a
// few rules for mistakes a spellchecker misses ("the the", "a error", "word,word").
const fs = require('fs');
const path = require('path');
const nspell = require('nspell');

let checkers;
function load() {
  if (checkers) return checkers;
  checkers = ['dictionary-en', 'dictionary-en-gb'].map((pkg) => {
    const dir = path.join(__dirname, '../../node_modules', pkg);
    return nspell(fs.readFileSync(path.join(dir, 'index.aff')), fs.readFileSync(path.join(dir, 'index.dic')));
  });
  return checkers;
}

// Words real sites use that the dictionaries lack. Lowercase only.
const ALLOW = new Set(`
  app apps blog blogs cookie cookies email emails online offline website websites webinar webinars
  login logout signup dropdown checkbox homepage fintech insurtech regtech wealthtech esg api apis
  cyber cybersecurity cloud saas paas iaas devops devsecops dataops mlops genai ai ml llm llms
  onboarding offboarding upskilling reskilling workstream workstreams roadmap roadmaps scalable
  stakeholder stakeholders ecosystem ecosystems omnichannel multichannel touchpoint touchpoints
  blockchain crypto tokenization tokenisation tokenized tokenised digitization digitisation
  digitalization digitalisation hyperautomation microservices fullstack frontend backend
  podcast podcasts livestream skillset mindset dataset datasets metadata analytics agentic
  linkedin youtube instagram twitter tiktok facebook whatsapp github glassdoor
  siloed incentivized incentivised leaderboard leaderboards rollout rollouts
  www http https html css javascript json url urls faq faqs pdf pdfs ceo cfo cto coo cio ciso
  etc vs ok
`.split(/\s+/).filter(Boolean));

// Words that take "an" despite a consonant letter, or "a" despite a vowel letter.
const AN_EXCEPTIONS = /^(hour|honest|honou?r|heir|herb)/i;
const A_EXCEPTIONS = /^(uni|use|usu|uti|ure|eu|one|once|ubiq|ufo|uk\b|us\b|u\.)/i;

function correct(word) {
  return load().some((c) => c.correct(word));
}

function suggest(word) {
  for (const c of load()) {
    const s = c.suggest(word);
    if (s.length) return s.slice(0, 3);
  }
  return [];
}

function snippet(text, index, len) {
  const start = Math.max(0, index - 35);
  const end = Math.min(text.length, index + len + 35);
  return (start ? '…' : '') + text.slice(start, end).replace(/\s+/g, ' ').trim() + (end < text.length ? '…' : '');
}

/**
 * text: visible page text. Returns findings with category spelling or grammar.
 * Capitalised words (names, brands), ALL-CAPS, words with digits and words used 3+
 * times on the page (house jargon) are skipped to keep false alarms low.
 */
// Edit distance, to tell a typo ("Welcom" → "welcome") from an unknown name ("Chinmoy").
function distance(a, b) {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
  }
  return d[a.length][b.length];
}

// Blank out lines that aren't English (a German teaser on an English page), keeping
// character positions. A line is foreign when it has letters outside English, or when
// most of its 4+ words are unknown to both dictionaries.
// A code sample or shell command shown on the page ("async ({ page }) => {", "npx playwright test").
const CODE_LINE = /=>|[{};]\s*$|\(\{|^\s*(npx|npm|yarn|pnpm|git|cd|curl|import|export|const|let|await|async)\s/;

function englishOnly(text) {
  return text.split('\n').map((line) => {
    const ws = line.match(/\p{L}+/gu) || [];
    if (!ws.length) return line;
    const foreignLetters = ws.some((w) => /[^A-Za-z]/.test(w) && !/^[A-Za-z]*[éèêëïîôàâçñ][A-Za-z]*$/.test(w));
    const lower = ws.filter((w) => /^[a-z]{2,}$/.test(w));
    const unknown = lower.filter((w) => !correct(w) && !ALLOW.has(w)).length;
    const foreign = foreignLetters || (lower.length >= 4 && unknown / lower.length > 0.4);
    return foreign || CODE_LINE.test(line) ? ' '.repeat(line.length) : line;
  }).join('\n');
}

function checkText(fullText, { maxFindings = 40 } = {}) {
  const text = englishOnly(String(fullText || '').slice(0, 200_000));
  const findings = [];
  const counts = new Map();
  const words = [];
  const re = /[A-Za-z][A-Za-z']*[A-Za-z]|[A-Za-z]/g;
  let m;
  while ((m = re.exec(text))) {
    const w = m[0];
    words.push({ w, i: m.index });
    const k = w.toLowerCase();
    counts.set(k, (counts.get(k) || 0) + 1);
  }

  const seen = new Set();
  for (const { w, i } of words) {
    if (findings.length >= maxFindings) break;
    const lower = w.toLowerCase().replace(/'s$/, '');
    // The word's own line. A word alone on its line is a label or a name (a company in a job
    // list, a menu item), not prose.
    const lineStart = text.lastIndexOf('\n', i - 1) + 1;
    const lineEnd = text.indexOf('\n', i) === -1 ? text.length : text.indexOf('\n', i);
    const line = text.slice(lineStart, lineEnd).trim();
    if (line === w) continue;
    // Capitalised words are usually names; only check them at the start of a sentence. At the
    // start of a line that counts only when the line reads as prose, i.e. has a lowercase word
    // ("Welcom to Ledgerline"), not a list entry of names ("Charta Health", "Palo Alto, CA").
    const afterStop = /[.!?]\s+$/.test(text.slice(Math.max(0, i - 4), i));
    const atLineStart = !text.slice(lineStart, i).trim();
    const prose = /(^|\s)[a-z]{2,}\b/.test(line);
    const startOfSentence = afterStop || (atLineStart && prose);
    const capitalised = /^[A-Z][a-z']+$/.test(w);
    if (w.length < 3 || w.length > 30 || (/[A-Z]/.test(w) && !(capitalised && startOfSentence)) || seen.has(lower) || ALLOW.has(lower)) continue;
    // Part of a URL, email, file name or code token, or cut off with an ellipsis ("sig…").
    const before = text[i - 1] || ' ';
    const after = text[i + w.length] || ' ';
    if (/[@/._\-#\d?=&]/.test(before) || /[@/_\-\d…]/.test(after) || (after === '.' && /\w/.test(text[i + w.length + 1] || ''))) continue;
    if ((counts.get(lower) || 0) >= 3) continue;
    seen.add(lower);
    if (correct(w) || correct(lower)) continue;
    const s = suggest(lower);
    // For a capitalised word, flag only a near miss ("Welcom" → "Welcome"), not an unknown name.
    if (capitalised && !s.some((x) => distance(x.toLowerCase(), lower) <= 1)) continue;
    findings.push({
      category: 'spelling',
      severity: 'low',
      title: `Possible misspelling: "${w}"`,
      detail: s.length ? `Did you mean: ${s.join(', ')}?` : 'Not in the US or UK English dictionary.',
      where: snippet(text, i, w.length),
      text: w, // lets the screenshot point at the word
    });
  }

  const grammar = [
    { re: /\b([A-Za-z]{2,})[ \t]+\1\b/gi, title: (x) => `Repeated word: "${x[0]}"`, skip: (x) => /^(that|had|is|bye|no|very|ha|so|yes)$/i.test(x[1]) },
    { re: /\b(a)[ \t]+([aeiou][a-z]+)/gi, title: (x) => `"a" before a vowel sound: "${x[0]}" (should be "an"?)`, skip: (x) => A_EXCEPTIONS.test(x[2]) },
    { re: /\b(an)[ \t]+([b-df-hj-np-tv-z][a-z]+)/gi, title: (x) => `"an" before a consonant sound: "${x[0]}" (should be "a"?)`, skip: (x) => AN_EXCEPTIONS.test(x[2]) || /^[A-Z]/.test(x[2]) },
    { re: /\b[a-z]{2,},[a-z]{2,}\b/g, title: (x) => `Missing space after comma: "${x[0]}"` },
    { re: /\b[a-z]{3,}[.!?][A-Z][a-z]{2,}\b/g, title: (x) => `Missing space after full stop: "${x[0]}"` },
  ];
  for (const g of grammar) {
    let x;
    let n = 0;
    while ((x = g.re.exec(text)) && n < 10) {
      if (g.skip && g.skip(x)) continue;
      n++;
      findings.push({ category: 'grammar', severity: 'low', title: g.title(x), detail: '', where: snippet(text, x.index, x[0].length), text: x[0] });
    }
  }
  return findings;
}

module.exports = { checkText };
