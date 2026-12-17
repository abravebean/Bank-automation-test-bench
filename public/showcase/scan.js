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
  const AREAS = { ui: 'UI', a11y: 'Accessibility', links: 'Links', console: 'Console', network: 'Network', performance: 'Speed', seo: 'SEO', spelling: 'Spelling', grammar: 'Grammar', forms: 'Forms' };
  const areaName = (a) => AREAS[a] || a;
  const SEV = { high: 'Fix now', medium: 'Fix soon', low: 'Nice to fix' };
  const sevName = (v) => SEV[v] || v;
  const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

  function summary(r) {
    const { high, medium, low } = r.counts;
    const first = r.bugs[0]?.title;
    if (high) return `Fix now: ${plural(high, 'problem', 'problems')} that ${high === 1 ? 'breaks' : 'break'} the site for visitors. Start with "${first}".`;
    if (medium) return `Nothing is broken, but ${plural(medium, 'thing', 'things')} ${medium === 1 ? 'makes' : 'make'} the site harder to use. Start with "${first}".`;
    if (low) return `Nothing serious. ${plural(low, 'small thing', 'small things')} to tidy up.`;
    return 'No problems found. Nice work.';
  }

  function note(text, cls = '') {
    out.replaceChildren(el('p', `scan-note ${cls}`.trim(), text));
    out.hidden = false;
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
    const lines = [`## ${b.title}`, '', `**Severity:** ${sevName(b.severity)} · **Area:** ${areaName(b.area)} · **Page:** ${b.page}`, '', '### Steps to reproduce'];
    (b.steps || []).forEach((s, i) => lines.push(`${i + 1}. ${s}`));
    if (b.impact) lines.push('', '### Why it matters', b.impact);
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
    p.append(el('span', 'lbl', `${label}: `), text);
    return p;
  }

  function bugCard(b) {
    const card = el('article', 'bug-card');
    const meta = el('div', 'bug-meta');
    meta.append(el('span', `sev sev-${b.severity}`, sevName(b.severity)), el('span', 'area', areaName(b.area)));
    card.append(meta, el('h3', '', b.title));
    if (b.impact) card.append(field('Why it matters', b.impact));
    if (b.shot) {
      const btn = el('button', 'shot');
      btn.type = 'button';
      btn.title = 'Click to enlarge';
      const img = el('img');
      img.src = b.shot;
      img.alt = `Screenshot of the bug: ${b.title}`;
      btn.append(img);
      btn.addEventListener('click', () => btn.classList.toggle('full'));
      card.append(btn);
    }
    if (b.where) card.append(field('Where', b.where));
    if (b.steps?.length) {
      card.append(el('p', 'lbl', 'Steps to reproduce'));
      const ol = el('ol');
      for (const s of b.steps) ol.append(el('li', '', s));
      card.append(ol);
    }
    if (b.expected) card.append(field('Expected', b.expected));
    if (b.actual) card.append(field('Actual', b.actual));
    const btns = el('div', 'bug-btns');
    btns.append(copyButton('Copy as GitHub issue', () => issueMarkdown(b)));
    if (b.shot) {
      const a = el('a', 'btn small', 'Download screenshot');
      a.href = b.shot;
      a.download = `bugsight-${b.id}.jpg`;
      btns.append(a);
    }
    card.append(btns);
    return card;
  }

  function render(r) {
    const { grade, counts, checked } = r;
    const card = el('div', 'grade-card');
    card.append(el('div', `grade-letter grade-${grade.letter}`, grade.letter));
    const info = el('div', 'grade-info');
    info.append(
      el('p', 'score100', `${grade.score}/100 for ${r.site}`),
      el('p', '', `${counts.high} fix now, ${counts.medium} fix soon, ${counts.low} nice to fix${r.total > r.bugs.length ? ` (worst ${r.bugs.length} of ${r.total} shown)` : ''}`),
      el('p', '', `Checked ${checked.buttons} buttons, ${checked.forms} forms, ${checked.links} links on ${checked.sizes} screen sizes in ${Math.round(r.ms / 1000)}s`),
    );
    card.append(info);
    const parts = [card, el('p', 'scan-note scan-summary', summary(r))];
    if (r.bugs.length) {
      const actions = el('div', 'res-actions');
      actions.append(copyButton('Copy all as Markdown', () => reportMarkdown(r)));
      parts.push(actions, ...r.bugs.map(bugCard));
    }
    out.replaceChildren(...parts);
    out.hidden = false;
  }

  function startFeed(url) {
    const head = el('p', 'feed-head');
    const label = el('b', '', `Scanning ${url}`);
    const clock = el('span', '', '0s');
    head.append(label, clock);
    const list = el('ul', 'feed');
    out.replaceChildren(head, list);
    out.hidden = false;
    const started = Date.now();
    const tick = setInterval(() => { clock.textContent = `${Math.round((Date.now() - started) / 1000)}s`; }, 1000);
    return {
      add(msg) {
        list.querySelector('.now-line')?.classList.remove('now-line');
        const li = el('li', 'now-line', msg);
        list.append(li);
        list.scrollTop = list.scrollHeight;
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

  async function scan(raw) {
    const url = raw.trim();
    if (!url) return note('Type a site to scan, or pick an example.');
    for (const b of buttons) b.disabled = true;
    const feed = startFeed(url);
    let finished = false;
    try {
      const res = await fetch(`/api/showcase/report/scan?url=${encodeURIComponent(url)}`);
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
        else if (ev.type === 'done') { finished = true; render(ev); }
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
  // Deep link: /showcase/?scan=<url> starts a scan on load.
  const q = new URLSearchParams(location.search).get('scan');
  if (q) {
    input.value = q;
    scan(q);
  }
})();
