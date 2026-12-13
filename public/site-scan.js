// "Scan any website" on the Bug Hunt tab. POST /api/site-scan streams progress lines, then
// the report. Shows the worst 3 bugs as cards (marked-up screenshot, steps, expected,
// actual); "Show all" reveals the rest.
(() => {
  const $ = (id) => document.getElementById(id);
  // A link sent from the showcase scan bar (?url=...) fills the box and scrolls to it.
  const sent = new URLSearchParams(location.search).get('url');
  if (sent && $('scan-url')) { $('scan-url').value = sent; $('site-scan')?.scrollIntoView(); }
  const el = (tag, text, cls) => {
    const n = document.createElement(tag);
    if (text != null) n.textContent = text;
    if (cls) n.className = cls;
    return n;
  };
  const TOP = 3;
  let rest = [];

  function card(f, page) {
    const c = el('article', null, 'scan-bug');
    c.dataset.testid = 'scan-bug';
    if (f.shot) {
      const img = el('img');
      img.src = f.shot;
      img.alt = `Screenshot of bug ${f.rank || ''} on ${f.size || 'desktop'}, with an arrow pointing at the problem`;
      img.title = 'Click to enlarge';
      img.addEventListener('click', () => img.classList.toggle('big'));
      c.append(img);
    }
    const head = el('h3');
    head.append(el('span', f.severity, `scan-chip scan-sev-${f.severity}`), document.createTextNode(` ${f.rank ? `${f.rank}. ` : ''}${f.title}`));
    c.append(head);
    if (f.where) c.append(el('p', `Where: ${f.where}`));
    c.append(el('strong', 'Steps to recreate'));
    const ol = el('ol');
    for (const st of f.steps || []) ol.append(el('li', st));
    c.append(ol, el('p', `Expected: ${f.expected}`), el('p', `Actual: ${f.actual}`));
    if (page) c.append(el('p', `Page: ${page}`, 'bh-note'));
    return c;
  }

  $('scan-more').addEventListener('click', () => {
    for (const { f, page } of rest) $('scan-bugs').append(card(f, page));
    rest = [];
    $('scan-more').hidden = true;
  });

  function progress(msg) {
    const live = $('scan-live');
    live.hidden = false;
    for (const li of live.querySelectorAll('.now')) li.classList.remove('now');
    live.append(el('li', msg, 'now'));
    live.scrollTop = live.scrollHeight;
  }

  $('scan-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const url = $('scan-url').value.trim();
    const html = $('scan-html').value.trim();
    if (!url && !html) { $('scan-status').textContent = 'Enter a link or paste some HTML.'; return; }
    $('scan-go').disabled = true;
    $('scan-bugs').replaceChildren();
    $('scan-live').replaceChildren();
    $('scan-more').hidden = true;
    $('scan-status').textContent = 'Scanning…';
    try {
      const res = await fetch('/api/site-scan', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...(url ? { url, pages: Number($('scan-pages').value) } : { html }), uiOnly: $('scan-ui-only').checked }),
      });
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || `HTTP ${res.status}`);
      // Read the stream line by line.
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buf = '';
      let report = null;
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        buf += decoder.decode(value, { stream: true });
        let nl;
        while ((nl = buf.indexOf('\n')) >= 0) {
          const msg = JSON.parse(buf.slice(0, nl));
          buf = buf.slice(nl + 1);
          if (msg.progress) progress(msg.progress);
          if (msg.error) throw new Error(msg.error);
          if (msg.report) report = msg.report;
        }
      }
      if (!report) throw new Error('The scan stopped before it finished');
      progress('done');
      $('scan-live').querySelector('.now')?.classList.remove('now');
      const s = report.summary;
      const all = report.pages.flatMap((p) => p.findings.map((f) => ({ f, page: report.pages.length > 1 ? p.target : null })))
        .sort((a, b) => (a.f.rank || 999) - (b.f.rank || 999));
      $('scan-status').textContent = `${s.findings} bugs on ${s.pages} page(s): ${s.high} high, ${s.medium} medium, ${s.low} low. Worst ${Math.min(TOP, all.length)} below.`;
      for (const { f, page } of all.slice(0, TOP)) $('scan-bugs').append(card(f, page));
      rest = all.slice(TOP);
      if (rest.length) {
        $('scan-more').textContent = `Show all ${all.length} bugs`;
        $('scan-more').hidden = false;
      }
    } catch (err) {
      $('scan-status').textContent = `Scan failed: ${err.message}`;
    } finally {
      $('scan-go').disabled = false;
    }
  });
})();
