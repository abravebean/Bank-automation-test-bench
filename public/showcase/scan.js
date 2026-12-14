// Hero "Scan for bugs": runs the real-browser bug scan (GET /api/showcase/report/scan) right on
// the home page and lists what it found. The public scan covers kevinvtran.dev sites; any other
// site is sent to "Try it on your site", which proves ownership first.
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

  function note(text, link) {
    const p = el('p', 'scan-note', text);
    if (link) {
      const a = el('a', '', link.text);
      a.href = link.href;
      p.append(' ', a);
    }
    out.replaceChildren(p);
    out.hidden = false;
  }

  function bugItem(b) {
    const d = el('details');
    const s = el('summary');
    s.append(el('span', `sev sev-${b.severity}`, b.severity), b.title);
    d.append(s);
    if (b.where) d.append(el('p', '', `Where: ${b.where}`));
    if (b.steps?.length) {
      d.append(el('p', '', 'Steps to recreate:'));
      const ol = el('ol');
      for (const st of b.steps) ol.append(el('li', '', st));
      d.append(ol);
    }
    if (b.expected) d.append(el('p', '', `Expected: ${b.expected}`));
    if (b.actual) d.append(el('p', '', `Actual: ${b.actual}`));
    const li = el('li');
    li.append(d);
    return li;
  }

  function show({ site, bugs, total }) {
    const count = (sev) => bugs.filter((b) => b.severity === sev).length;
    const head = el('p', 'scan-head', bugs.length
      ? `${total} bug${total === 1 ? '' : 's'} on ${site}: ${count('high')} high, ${count('medium')} medium, ${count('low')} low${total > bugs.length ? ` (worst ${bugs.length} shown)` : ''}. Click one for steps to recreate it.`
      : `No bugs found on ${site}.`);
    const list = el('ol');
    for (const b of bugs) list.append(bugItem(b));
    out.replaceChildren(head, list);
    out.hidden = false;
  }

  async function scan(raw) {
    const url = raw.trim();
    if (!url) return note('Type a site to scan, or pick an example.');
    for (const b of buttons) b.disabled = true;
    const started = Date.now();
    note(`Scanning ${url} in a real browser on desktop, tablet and phone. This takes about a minute…`);
    const tick = setInterval(() => {
      out.querySelector('.scan-note').textContent = `Scanning ${url} in a real browser… ${Math.round((Date.now() - started) / 1000)}s`;
    }, 1000);
    try {
      const res = await fetch(`/api/showcase/report/scan?url=${encodeURIComponent(url)}`);
      const data = await res.json().catch(() => ({}));
      clearInterval(tick);
      if (res.status === 403) return note(`${data.error || 'That site cannot be scanned here.'} For a site you own,`, { text: 'get a report card here →', href: 'modes.html#site' });
      if (!res.ok) return note(data.error || `The scan failed (the server answered ${res.status}).`);
      show(data);
    } catch {
      clearInterval(tick);
      note('The scan could not reach the server. Try again in a moment.');
    } finally {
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
  // Deep link: /showcase/?scan=bank.kevinvtran.dev starts a scan on load.
  const q = new URLSearchParams(location.search).get('scan');
  if (q) {
    input.value = q;
    scan(q);
  }
})();
