// Tickets page: one card per finding, rendered in the chosen tracker format, with Copy buttons.
// Data comes from window.TICKETS_DATA (a saved audit report, opened from disk) or from
// data/<?data=file>.json on the showcase (default applypilot-tickets.json).
(() => {
  const { renderTicket } = window.LedgerlineTickets;
  let format = 'github';
  let data = null;
  let base = '';
  const $ = (id) => document.getElementById(id);
  const el = (tag, attrs = {}, ...kids) => {
    const n = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
    n.append(...kids.filter((k) => k !== null && k !== undefined));
    return n;
  };
  // Only web and file links: a findings file could carry a javascript: or data: URL.
  const safe = (u, schemes) => { try { const x = new URL(u, base || location.href); return schemes.includes(x.protocol) ? x.href : null; } catch { return null; } };
  const href = (p) => safe(p, ['http:', 'https:', 'file:']);

  function toast(msg) {
    const t = $('toast');
    t.textContent = msg;
    t.classList.add('on');
    clearTimeout(toast.timer);
    toast.timer = setTimeout(() => t.classList.remove('on'), 1800);
  }

  async function copy(text) {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      // Older browsers and some file:// pages: copy through a hidden text area.
      const ta = el('textarea', { 'aria-hidden': 'true', style: 'position:fixed;opacity:0' });
      ta.value = text;
      document.body.append(ta);
      ta.select();
      document.execCommand('copy');
      ta.remove();
    }
    toast('Copied');
  }

  const ticketText = (f) => renderTicket(f, format, base);

  function card(f) {
    const shot = f.evidence?.find((e) => e.type === 'screenshot');
    const verified = !!f.repro?.verified;
    const pre = el('pre', { class: 'text', tabindex: '0', 'aria-label': `${f.id} ticket text` }, ticketText(f));
    const btn = el('button', { type: 'button', class: 'copy' }, `Copy ${f.id}`);
    btn.addEventListener('click', () => copy(ticketText(f)));
    const fix = f.status ? el('span', { class: `badge ${f.status}` }, f.status) : null;
    const prUrl = f.fix_pr && safe(f.fix_pr, ['http:', 'https:']);
    const pr = prUrl ? el('a', { href: prUrl, target: '_blank', rel: 'noopener' }, 'fix PR') : null;
    return el('article', { class: 'ticket', id: f.id, 'data-severity': f.severity },
      el('header', {},
        el('span', { class: `sev ${f.severity}` }, f.severity),
        el('h2', {}, el('span', { class: 'id' }, f.id), ' ', f.title),
        el('span', { class: `badge ${verified ? 'verified' : 'pending'}` }, verified ? 'Verified' : 'Needs confirmation'),
        fix, pr),
      el('div', { class: 'body' },
        shot && href(shot.path) ? el('a', { class: 'shot', href: href(shot.path), target: '_blank', rel: 'noopener' }, el('img', { src: href(shot.path), alt: `Screenshot for ${f.id}: ${f.actual}`, loading: 'lazy' })) : null,
        pre),
      el('footer', {}, btn, ...(f.evidence ?? []).filter((e) => e.type !== 'screenshot' && href(e.path)).map((e) => el('a', { href: href(e.path), target: '_blank', rel: 'noopener' }, e.type === 'other' ? e.path.split('/').pop() : e.type))));
  }

  function render() {
    $('tickets').replaceChildren(...data.findings.map(card));
  }

  document.querySelectorAll('[data-format]').forEach((b) => b.addEventListener('click', () => {
    format = b.dataset.format;
    document.querySelectorAll('[data-format]').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
    render();
  }));
  $('copy-all').addEventListener('click', () => copy(data.findings.map(ticketText).join(format === 'github' ? '\n---\n\n' : '\n\n')));

  function show(d) {
    data = d;
    base = d.evidence_base ?? base;
    $('target').textContent = `Tickets for ${new URL(d.target).host}`;
    const v = d.findings.filter((f) => f.repro?.verified).length;
    $('summary').textContent = `${d.findings.length} ticket${d.findings.length === 1 ? '' : 's'}, ${v} verified · ${d.target} · ${new Date(d.generated_at).toLocaleString()}`;
    render();
  }

  if (window.TICKETS_DATA) return show(window.TICKETS_DATA);
  const name = (new URLSearchParams(location.search).get('data') || 'applypilot-tickets.json').replace(/[^\w.-]/g, '');
  const url = new URL(`data/${name}`, location.href);
  base = new URL('.', url).href;
  fetch(url).then((r) => (r.ok ? r.json() : Promise.reject(new Error(r.status)))).then(show)
    .catch(() => { $('summary').textContent = `Could not load data/${name}.`; });
})();
