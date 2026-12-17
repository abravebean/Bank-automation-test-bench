// Bugsight scanner: GET /api/showcase/report/scan?url=... answers with a server-sent-events style
// stream (progress events, then one "done" or "error"). We read it with fetch so errors that come
// before the stream (400, 429) arrive as plain JSON.
(() => {
  const $ = (id) => document.getElementById(id);
  const el = (tag, cls, text) => {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  };
  const form = $('scan-form');
  const input = $('hero-url');
  const out = $('scan-out');
  const buttons = [$('scan-go'), ...document.querySelectorAll('[data-scan]')];
  // Screen readers hear only step changes and the end, not every repaint of the panel.
  const statusEl = $('scan-status');
  const status = (text) => { if (statusEl) statusEl.textContent = text; };
  const AREAS = { ui: 'UI', a11y: 'Accessibility', links: 'Links', console: 'Console', network: 'Network', performance: 'Speed', seo: 'SEO', spelling: 'Spelling', grammar: 'Grammar', forms: 'Forms' };
  const areaName = (a) => AREAS[a] || a;
  const SEV = { high: 'Fix now', medium: 'Fix soon', low: 'Nice to fix' };
  const sevName = (v) => SEV[v] || v;
  const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
  const SEV_HELP = {
    high: 'These break the site for some visitors. Fix them first.',
    medium: 'The site works, but these make it harder to use.',
    low: 'Small things. Tidy them up when you have time.',
  };
  // The 8 checks a visitor saw on the home page, and the bug areas each one covers.
  const CHECKS = [
    { name: 'Layout and buttons', areas: ['ui'] },
    { name: 'Forms', areas: ['forms'] },
    { name: 'Accessibility', areas: ['a11y'] },
    { name: 'Links and images', areas: ['links'] },
    { name: 'Hidden errors', areas: ['console', 'network'] },
    { name: 'Spelling', areas: ['spelling', 'grammar'] },
    { name: 'Speed', areas: ['performance'] },
    { name: 'Search engines', areas: ['seo'] },
  ];
  const checkOf = (area) => CHECKS.find((c) => c.areas.includes(area)) || null;
  // What the scan does, in order. Progress messages from the server are matched to a step.
  const STEPS = [
    { re: /opening the page/i, label: 'Open the site in a real browser' },
    { re: /layout and accessibility/i, label: 'Check the layout and accessibility' },
    { re: /pressing tab|clicking|form/i, label: 'Click the buttons and try the forms' },
    { re: /\blinks?\b/i, label: 'Check every link' },
    { re: /tablet|phone/i, label: 'Check tablet and phone sizes' },
    { re: /screenshot/i, label: 'Take screenshots of the problems' },
  ];
  // Accessibility rule names are written for developers; say what they mean to a visitor.
  const PLAIN = [
    [/^Elements must meet minimum color contrast/i, 'Some text is hard to read (low contrast)'],
    [/^Heading levels should only increase by one/i, 'Headings skip a level'],
    [/^Images must have alternat(e|ive) text/i, 'Images have no text description'],
    [/^Form elements must have labels/i, 'A form field has no label'],
    [/^Links must have discernible text/i, 'A link has no name a screen reader can read'],
    [/^Buttons must have discernible text/i, 'A button has no name a screen reader can read'],
    [/^Document should have one main landmark/i, 'The page has no main section marked'],
    [/^All page content should be contained by landmarks/i, 'Some content sits outside the marked page sections'],
    [/^<html> element must have a lang attribute/i, 'The page does not say what language it is in'],
    [/^Page should contain a level-one heading/i, 'The page has no main heading'],
    [/^Zooming and scaling must not be disabled/i, 'Visitors cannot zoom in on a phone'],
    [/^Ensure.*touch targets?|^Touch targets? /i, 'Some buttons are too small to tap'],
  ];
  function plainTitle(title) {
    const t = String(title);
    const count = t.match(/\((\d+) elements?\)\s*$/);
    for (const [re, plain] of PLAIN) {
      if (re.test(t)) return count && count[1] !== '1' ? `${plain} (${count[1]} places)` : plain;
    }
    return t;
  }

  // The verdict a visitor reads first: a headline, one line on what to do, and a tone for the color.
  function verdict(r) {
    const { high, medium, low } = r.counts;
    const first = r.bugs[0] ? plainTitle(r.bugs[0].title) : '';
    if (high) return { tone: 'bad', head: 'Something on this site is broken', line: `${plural(high, 'problem', 'problems')} ${high === 1 ? 'stops' : 'stop'} some visitors from using the site. Start with "${first}".` };
    if (medium) return { tone: 'warn', head: 'The site works, with some rough edges', line: `Nothing is broken, but ${plural(medium, 'thing', 'things')} ${medium === 1 ? 'makes' : 'make'} it harder to use. Start with "${first}".` };
    if (low) return { tone: 'ok', head: 'Looks good', line: `Nothing serious: ${plural(low, 'small thing', 'small things')} to tidy up when you have time.` };
    return { tone: 'great', head: 'No problems found', line: 'Every check passed. Nice work.' };
  }

  function note(text, cls = '') {
    out.classList.remove('has-result');
    out.replaceChildren(el('p', `scan-note ${cls}`.trim(), text));
    out.hidden = false;
    if (cls === 'scan-err') status(text);
  }

  function copyText(text) {
    if (navigator.clipboard?.writeText) {
      return navigator.clipboard.writeText(text).catch(() => fallbackCopy(text));
    }
    return Promise.resolve(fallbackCopy(text));
  }
  function fallbackCopy(text) {
    const ta = el('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.append(ta);
    ta.select();
    let ok = false;
    try { ok = document.execCommand('copy'); } catch { /* ignore */ }
    ta.remove();
    if (!ok) throw new Error('copy failed');
  }

  // "Since your last scan": a bug's key is its area plus its title with numbers blanked, so
  // "3 links are broken" and "5 links are broken" count as the same bug.
  // A multi-page scan also keys by page, and is saved apart from 1-page scans, so going deeper
  // never reports bugs on pages the last scan didn't look at as "new".
  const bugKey = (b, multi) => `${b.area}|${String(b.title).replace(/\d+/g, '#')}${multi ? `|${(b.pages || [b.page]).map(pagePath).join(',')}` : ''}`;
  const lastKey = (site, pages) => `bugsight:last:${site}${pages > 1 ? `:${pages}` : ''}`;
  function ago(ms) {
    const m = Math.round(ms / 60000);
    if (m < 1) return 'just now';
    if (m < 60) return `${plural(m, 'minute', 'minutes')} ago`;
    const h = Math.round(m / 60);
    return h < 48 ? `${plural(h, 'hour', 'hours')} ago` : `${plural(Math.round(h / 24), 'day', 'days')} ago`;
  }
  // Returns { line, isNew(bug) } or null on a first scan; saves this scan for next time.
  function sinceLast(r) {
    const multi = r.pages > 1;
    const keys = [...new Set(r.bugs.map((b) => bugKey(b, multi)))];
    let prev = null;
    try { prev = JSON.parse(localStorage.getItem(lastKey(r.site, r.pages))); } catch { /* private mode or bad data */ }
    try { localStorage.setItem(lastKey(r.site, r.pages), JSON.stringify({ at: Date.now(), keys })); } catch { /* private mode */ }
    if (!prev || !Array.isArray(prev.keys)) return null;
    const before = new Set(prev.keys);
    const now = new Set(keys);
    const fixed = prev.keys.filter((k) => !now.has(k)).length;
    const fresh = keys.filter((k) => !before.has(k)).length;
    const same = keys.length - fresh;
    const parts = [[fixed, 'fixed'], [fresh, 'new'], [same, 'still there']].filter(([n]) => n).map(([n, w]) => `${n} ${w}`);
    return {
      line: `Since your last scan (${ago(Date.now() - Number(prev.at || 0))}): ${parts.join(', ') || 'nothing to compare'}.`,
      isNew: (b) => !before.has(bugKey(b, multi)),
    };
  }

  function copyButton(label, getText) {
    const b = el('button', 'btn small', label);
    b.type = 'button';
    let timer;
    b.addEventListener('click', async () => {
      clearTimeout(timer);
      try {
        await copyText(getText());
        b.textContent = 'Copied';
      } catch {
        b.textContent = 'Copy failed';
      }
      timer = setTimeout(() => { b.textContent = label; }, 1800);
    });
    return b;
  }

  function issueMarkdown(b) {
    const plain = plainTitle(b.title);
    const lines = [`## ${plain}`, '', `**Severity:** ${sevName(b.severity)} · **Area:** ${areaName(b.area)} · **Page${b.pages ? 's' : ''}:** ${(b.pages || [b.page]).join(', ')}`, '', '### Steps to reproduce'];
    (b.steps || []).forEach((s, i) => lines.push(`${i + 1}. ${s}`));
    if (b.impact) lines.push('', '### Why it matters', b.impact);
    if (b.fix) lines.push('', '### How to fix', b.fix);
    if (plain !== b.title) lines.push('', `**Rule:** ${b.title}`);
    lines.push('', '### Expected', b.expected || '', '', '### Actual', b.actual || '', '', '### Where', b.where || '', '', '---', 'Found by Bugsight.');
    if (b.shot) lines.push('Screenshot: attach the downloaded screenshot.');
    return lines.join('\n');
  }

  function reportMarkdown(r) {
    const head = `# Bugsight report for ${r.site}\n\nGrade ${r.grade.letter} (${r.grade.score}/100) · ${r.counts.high} fix now, ${r.counts.medium} fix soon, ${r.counts.low} nice to fix · ${r.url}`;
    return [head, ...r.bugs.map((b) => issueMarkdown(b))].join('\n\n');
  }

  function field(label, text) {
    const p = el('p');
    p.append(el('span', 'lbl', `${label}: `), ...[].concat(text));
    return p;
  }

  // `backticks` in a fix mark code: odd pieces go in <code> (textContent), the rest stay text.
  function fixParts(text) {
    return String(text).split('`').map((part, i) => (i % 2 ? el('code', '', part) : part));
  }

  const pagePath = (u) => { try { const x = new URL(u); return x.pathname + x.search; } catch { return String(u || '/'); } };
  // "/", "/a/" and "/b/" for a bug found on several pages.
  const onPages = (b) => {
    const p = (b.pages || [b.page]).map(pagePath);
    return p.length > 1 ? `${p.slice(0, -1).join(', ')} and ${p[p.length - 1]}` : p[0];
  };

  function bugCard(b, isNew, multi) {
    const card = el('article', `bug-card edge-${b.severity}`);
    const body = el('div', 'bug-body');
    const meta = el('div', 'bug-meta');
    meta.append(el('span', `sev sev-${b.severity}`, sevName(b.severity)), el('span', 'area', checkOf(b.area)?.name || areaName(b.area)));
    if (isNew) meta.append(el('span', 'new-badge', 'New since last scan'));
    if (multi) meta.append(el('span', 'on-page', `On ${onPages(b)}`));
    const plain = plainTitle(b.title);
    body.append(meta, el('h4', '', plain));
    if (b.impact) body.append(el('p', 'bug-why', b.impact));
    if (b.fix) {
      const fix = el('div', 'fix');
      fix.append(el('span', 'lbl', 'How to fix'), el('p', '', ''));
      fix.lastChild.append(...fixParts(b.fix));
      body.append(fix);
    }
    // Steps, expected and actual, and where: what a developer needs, folded away for everyone else.
    const tech = el('details', 'bug-tech');
    tech.append(el('summary', '', 'Technical details for developers'));
    if (plain !== b.title) tech.append(field('Rule', b.title));
    if (b.where) tech.append(field('Where', b.where));
    if (b.steps?.length) {
      tech.append(el('p', 'lbl', 'Steps to reproduce'));
      const ol = el('ol');
      for (const st of b.steps) ol.append(el('li', '', st));
      tech.append(ol);
    }
    if (b.expected) tech.append(field('Expected', b.expected));
    if (b.actual) tech.append(field('Actual', b.actual));
    if (tech.children.length > 1) body.append(tech);
    const btns = el('div', 'bug-btns');
    btns.append(copyButton('Copy as GitHub issue', () => issueMarkdown(b)));
    if (b.shot) {
      const a = el('a', 'btn small', 'Download screenshot');
      a.href = b.shot;
      a.download = `bugsight-${b.id}.jpg`;
      btns.append(a);
    }
    body.append(btns);
    card.append(body);
    if (b.shot) {
      const btn = el('button', 'shot');
      btn.type = 'button';
      btn.setAttribute('aria-expanded', 'false');
      const img = el('img');
      img.src = b.shot;
      img.alt = `Screenshot: ${plain}`;
      const hint = el('span', 'shot-hint', 'Click to enlarge');
      btn.append(img, hint);
      btn.addEventListener('click', () => {
        const open = card.classList.toggle('shot-open');
        btn.setAttribute('aria-expanded', String(open));
        hint.textContent = open ? 'Click to shrink' : 'Click to enlarge';
      });
      card.append(btn);
    }
    return card;
  }

  // One tile per check: passed, or how many problems and how bad. A tile with problems filters the list.
  function scoreboard(r, onPick) {
    const wrap = el('div', 'board');
    const tiles = [];
    for (const c of CHECKS) {
      const mine = r.bugs.filter((b) => c.areas.includes(b.area));
      const worst = ['high', 'medium', 'low'].find((v) => mine.some((b) => b.severity === v));
      const tile = el(mine.length ? 'button' : 'div', `tile ${worst ? `tile-${worst}` : 'tile-pass'}`);
      const status = mine.length ? `${plural(mine.length, 'problem', 'problems')}${worst === 'high' ? ', fix now' : ''}` : 'Passed';
      tile.append(el('span', 'tile-icon', worst ? '!' : '\u2713'), el('b', '', c.name), el('span', 'tile-status', status));
      if (mine.length) {
        tile.type = 'button';
        tile.setAttribute('aria-pressed', 'false');
        tile.title = `Show only ${c.name.toLowerCase()} problems`;
        tile.addEventListener('click', () => {
          const on = tile.getAttribute('aria-pressed') !== 'true';
          for (const t of tiles) t.setAttribute('aria-pressed', 'false');
          tile.setAttribute('aria-pressed', String(on));
          onPick(on ? c : null);
        });
        tiles.push(tile);
      }
      wrap.append(tile);
    }
    return wrap;
  }

  // Bugs grouped by how urgent they are, each group with one line on what that means.
  function bugGroups(r, since, multi) {
    const wrap = el('div', 'bug-groups');
    for (const sev of ['high', 'medium', 'low']) {
      const list = r.bugs.filter((b) => b.severity === sev);
      if (!list.length) continue;
      const sec = el('section', `bug-group group-${sev}`);
      const h = el('h3', 'group-head');
      h.append(el('span', `sev sev-${sev}`, sevName(sev)), el('span', 'group-count', plural(list.length, 'problem', 'problems')));
      sec.append(h, el('p', 'group-help', SEV_HELP[sev]), ...list.map((b) => bugCard(b, since?.isNew(b), multi)));
      wrap.append(sec);
    }
    return wrap;
  }

  function render(r, { fresh = false } = {}) {
    const { grade, counts, checked } = r;
    const multi = r.pages > 1;
    const v = verdict(r);
    const head = el('section', `verdict tone-${v.tone}`);
    head.setAttribute('aria-labelledby', 'verdict-title');
    const badge = el('div', `grade-badge grade-${grade.letter}`);
    badge.append(el('span', 'grade-letter', grade.letter), el('span', 'grade-score', `${grade.score}/100`));
    const words = el('div', 'verdict-words');
    const title = el('h2', 'verdict-title', v.head);
    title.id = 'verdict-title';
    title.tabIndex = -1;
    const scope = multi
      ? `${r.pages} pages · ${checked.buttons} buttons, ${checked.forms} forms and ${checked.links} links on ${checked.sizes} screen sizes · ${Math.round(r.ms / 1000)}s`
      : `${checked.buttons} buttons, ${checked.forms} ${checked.forms === 1 ? 'form' : 'forms'} and ${checked.links} links on ${checked.sizes} screen sizes · ${Math.round(r.ms / 1000)}s`;
    words.append(el('p', 'verdict-site', r.site), title, el('p', 'verdict-line', v.line), el('p', 'verdict-meta', `Checked ${scope}`));
    head.append(badge, words);

    const how = el('details', 'how-graded');
    how.append(
      el('summary', '', 'How is this graded?'),
      el('p', '', 'Every site starts at 100. Each problem takes points off: 12 for "Fix now", 5 for "Fix soon" and 1 for "Nice to fix". 90 or more is an A, 75 a B, 60 a C and 40 a D; below that is an F.'),
      el('p', '', `This scan: ${counts.high} fix now, ${counts.medium} fix soon, ${counts.low} nice to fix.${r.total > r.bugs.length ? ` The ${r.bugs.length} most serious of ${r.total} problems are shown below.` : ''}`),
    );

    const parts = [head, how];
    const since = fresh ? sinceLast(r) : null;
    if (since) parts.push(el('p', 'since-last', since.line));

    const actions = el('div', 'res-actions');
    if (r.bugs.length) {
      const all = copyButton('Copy all as GitHub issues', () => reportMarkdown(r));
      all.classList.add('primary-action');
      actions.append(all);
    }
    actions.append(copyButton('Copy link to this report', () => location.href));
    if (fresh && !multi) {
      const deeper = el('button', 'btn small deeper', `Also scan 2 more pages of ${r.site}`);
      deeper.type = 'button';
      deeper.addEventListener('click', () => { input.value = r.url; scan(r.url, 3); });
      actions.append(deeper);
    }
    parts.push(actions);

    const checksHead = el('h3', 'res-h', 'What Bugsight checked');
    parts.push(checksHead);
    let groups = bugGroups(r, since, multi);
    const filterNote = el('p', 'filter-note');
    filterNote.hidden = true;
    const board = scoreboard(r, (check) => {
      const shown = check ? { ...r, bugs: r.bugs.filter((b) => check.areas.includes(b.area)) } : r;
      const next = bugGroups(shown, since, multi);
      groups.replaceWith(next);
      groups = next;
      filterNote.hidden = !check;
      filterNote.textContent = check ? `Showing only ${check.name.toLowerCase()} problems. Click the tile again to see all.` : '';
    });
    parts.push(board);
    if (r.bugs.length) {
      parts.push(el('h3', 'res-h', 'What to fix'), filterNote, groups);
    } else {
      parts.push(el('p', 'all-clear', 'All 8 checks passed on every screen size. There is nothing to fix.'));
    }
    out.replaceChildren(...parts);
    out.classList.add('has-result');
    out.hidden = false;
    status(`Scan finished. ${v.head}. Grade ${grade.letter}, ${grade.score} out of 100.`);
    if (fresh) title.focus({ preventScroll: true });
    for (const s of document.querySelectorAll('.hide-on-result')) s.hidden = true;
  }

  // A checklist of the scan's steps with a progress bar, instead of a raw log.
  function startFeed(url, pages) {
    out.classList.remove('has-result');
    const box = el('div', 'progress');
    const top = el('div', 'progress-top');
    const label = el('p', 'progress-title');
    label.append(el('b', '', 'Scanning '), el('span', 'progress-url', url));
    const clock = el('span', 'progress-clock', '0s');
    top.append(label, clock);
    const bar = el('div', 'bar');
    bar.setAttribute('role', 'progressbar');
    bar.setAttribute('aria-label', 'Scan progress');
    bar.setAttribute('aria-valuemin', '0');
    bar.setAttribute('aria-valuemax', '100');
    const fill = el('span', 'bar-fill');
    bar.append(fill);
    const pageLine = el('p', 'progress-page');
    pageLine.hidden = pages < 1 || pages === 1;
    const list = el('ol', 'scan-steps');
    const items = STEPS.map((st) => {
      const li = el('li', 'step');
      li.append(el('span', 'step-dot'), el('span', 'step-label', st.label), el('span', 'step-now'));
      list.append(li);
      return li;
    });
    const hint = el('p', 'progress-hint', `This usually takes about ${pages > 1 ? '1 to 2 minutes' : '30 seconds'}. Bugsight only looks: it never logs in, buys or sends anything real.`);
    box.append(top, bar, pageLine, list, hint);
    out.replaceChildren(box);
    out.hidden = false;
    for (const s of document.querySelectorAll('.hide-on-result')) s.hidden = false;
    const started = Date.now();
    const tick = setInterval(() => { clock.textContent = `${Math.round((Date.now() - started) / 1000)}s`; }, 1000);
    const seenPages = [];
    let at = -1;
    const paint = () => {
      items.forEach((li, i) => {
        li.className = `step ${i < at ? 'done' : i === at ? 'active' : ''}`.trim();
        if (i === at) li.setAttribute('aria-current', 'step'); else li.removeAttribute('aria-current');
      });
      const pageIdx = Math.max(0, seenPages.length - 1);
      const pct = Math.min(97, Math.round(((pageIdx + (at + 0.5) / STEPS.length) / Math.max(1, pages)) * 100));
      fill.style.width = `${pct}%`;
      bar.setAttribute('aria-valuenow', String(pct));
    };
    paint();
    return {
      add(msg) {
        // Several pages: "/pricing: checking links" names the page being checked.
        const m = String(msg).match(/^(\/\S*): (.*)$/);
        const text = m ? m[2] : String(msg);
        if (m && !seenPages.includes(m[1])) {
          seenPages.push(m[1]);
          pageLine.hidden = false;
          pageLine.textContent = `Page ${seenPages.length} of ${pages}: ${m[1]}`;
        }
        const i = STEPS.findIndex((st) => st.re.test(text));
        if (i >= 0 && i !== at) {
          at = i;
          status(`${m ? `Page ${seenPages.length} of ${pages}. ` : ''}${STEPS[i].label}.`);
        }
        if (at >= 0) items[at].querySelector('.step-now').textContent = text.charAt(0).toUpperCase() + text.slice(1);
        paint();
      },
      stop: () => clearInterval(tick),
    };
  }

  // Parse one SSE block (lines between blank lines). Returns the event object or null.
  function parseBlock(block) {
    const data = block.split('\n').filter((l) => l.startsWith('data:')).map((l) => l.slice(5).replace(/^ /, '')).join('\n');
    if (!data) return null;
    try { return JSON.parse(data); } catch { return null; }
  }

  async function scan(raw, pages = 1) {
    const url = raw.trim();
    if (!url) return note('Type a site to scan, or pick an example.');
    for (const b of buttons) b.disabled = true;
    const feed = startFeed(url, pages);
    let finished = false;
    try {
      const res = await fetch(`/api/showcase/report/scan?url=${encodeURIComponent(url)}${pages > 1 ? `&pages=${pages}` : ''}`);
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        return note(data.error || `The scan failed (the server answered ${res.status}).`, 'scan-err');
      }
      const reader = res.body.getReader();
      const dec = new TextDecoder();
      let buf = '';
      const handle = (ev) => {
        if (!ev) return;
        if (ev.type === 'progress') feed.add(ev.msg);
        else if (ev.type === 'done') {
          finished = true;
          render(ev, { fresh: true });
          if (ev.reportId) history.replaceState(null, '', `?report=${ev.reportId}&site=${encodeURIComponent(ev.site)}`);
        }
        else if (ev.type === 'error') { finished = true; note(ev.error || 'The scan failed.', 'scan-err'); }
      };
      for (;;) {
        const { value, done } = await reader.read();
        buf += dec.decode(value || new Uint8Array(), { stream: !done }).replace(/\r\n/g, '\n');
        const blocks = buf.split('\n\n');
        buf = blocks.pop();
        for (const blk of blocks) handle(parseBlock(blk));
        if (done) break;
      }
      if (buf.trim()) handle(parseBlock(buf));
      if (!finished) note('The scan stopped before it finished. Try again.', 'scan-err');
    } catch {
      note('The scan could not reach the server. Try again in a moment.', 'scan-err');
    } finally {
      feed.stop();
      for (const b of buttons) b.disabled = false;
    }
  }

  form.addEventListener('submit', (ev) => {
    ev.preventDefault();
    scan(input.value);
  });
  for (const b of document.querySelectorAll('[data-scan]')) {
    b.addEventListener('click', () => {
      input.value = b.dataset.scan;
      scan(b.dataset.scan);
    });
  }
  // Shared link: /showcase/?report=<id> shows a saved report without scanning again.
  async function loadReport(id, site) {
    for (const b of buttons) b.disabled = true;
    note('Loading the report...');
    try {
      const res = await fetch(`/api/showcase/report/scan/r/${encodeURIComponent(id)}`);
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        note(data.error || 'This report has expired. Scan the site again to get a fresh one.', 'scan-err');
        if (site) {
          const again = el('button', 'btn small', 'Scan it again');
          again.type = 'button';
          again.addEventListener('click', () => { history.replaceState(null, '', location.pathname); input.value = site; scan(site); });
          out.append(again);
        }
        return;
      }
      render(data);
    } catch {
      note('The report could not be loaded. Try again in a moment.', 'scan-err');
    } finally {
      for (const b of buttons) b.disabled = false;
    }
  }

  // Deep link: /showcase/?scan=<url> starts a scan on load.
  const params = new URLSearchParams(location.search);
  const q = params.get('scan');
  const deepPages = Number(params.get('pages')) || 1;
  if (params.get('report')) {
    loadReport(params.get('report'), params.get('site') || '');
  } else if (q) {
    input.value = q;
    scan(q, deepPages);
  }
})();
