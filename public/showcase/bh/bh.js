// Renders ../data/bug-hunter.json in simple cards: screenshot, severity, plain-words fix, Explore more. Text goes in via textContent only.
(() => {
  const el = (tag, attrs = {}, ...kids) => {
    const n = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) if (v != null && v !== false) (k === 'class' ? (n.className = v) : n.setAttribute(k, v));
    for (const k of kids.flat()) if (k != null && k !== false) n.append(k instanceof Node ? k : String(k));
    return n;
  };
  const pill = (t, c = t) => el('span', { class: `pill ${c}` }, t);
    const root = document.getElementById('app');
  const SCRIPT = document.currentScript.src;
  const SEV = { high: '#d92d20', medium: '#dc8a00', low: '#8a8a8e' };

  fetch(new URL('../data/bug-hunter.json', SCRIPT)).then((r) => r.json()).then((d) => {
    const bugs = d.bugs;
    const fixed = bugs.filter((b) => b.status === 'fixed').length;
    const code = (b) => b.where && el('a', { href: `${d.repo}/blob/${d.locatedAt ?? 'main'}/${b.where.file}#L${b.where.line}`, target: '_blank', rel: 'noopener', title: `${b.where.file}:${b.where.line}` }, el('code', {}, `${b.where.file.split('/').pop()}:${b.where.line}`));
    const site = (b) => el('a', { href: b.seen.url, target: '_blank', rel: 'noopener' }, b.seen.label);
    const shot = (b) => b.screenshot && el('img', { class: 'shot', src: new URL(`../${b.screenshot}`, SCRIPT).href, alt: `Screenshot: ${b.title}`, loading: 'lazy' });
    const status = (b) => (b.pr && b.status === 'fixed' ? el('a', { href: b.pr, target: '_blank', rel: 'noopener' }, pill('fixed')) : pill(b.status));

    const stats = el('div', { class: 'stats' },
      el('div', { class: 'stat' }, el('b', {}, bugs.length), el('span', {}, 'found')),
      el('div', { class: 'stat' }, el('b', {}, fixed), el('span', {}, 'fixed')),
      el('div', { class: 'stat' }, el('b', {}, bugs.length - fixed), el('span', {}, 'open')));
    const stack = (parts) => {
      const total = parts.reduce((s, p) => s + p[1], 0) || 1;
      const bar = el('div', { class: 'stack', role: 'img', 'aria-label': parts.map(([l, n]) => `${l} ${n}`).join(', ') });
      for (const [, n, c] of parts) { const i = el('i'); i.style.width = `${(n / total) * 100}%`; i.style.background = c; bar.append(i); }
      const leg = el('div', { class: 'legend' }, parts.map(([l, n, c]) => { const s = el('span', {}, `${l} ${n}`); s.style.setProperty('--c', c); return s; }));
      return [bar, leg];
    };
    const bySev = ['high', 'medium', 'low'].map((s) => [s, bugs.filter((b) => b.severity === s).length, SEV[s]]);
    const byStatus = [['fixed', fixed, '#12805c'], ['open', bugs.length - fixed, '#d92d20']];
    const areas = [...new Set(bugs.map((b) => b.area))];
    const PAL = ['#2b59c3', '#7a5af8', '#0e9384', '#dc6803', '#c11574', '#475467', '#a3a3a3'];
    const byArea = areas.map((a, i) => [a, bugs.filter((b) => b.area === a).length, PAL[i % PAL.length]]).sort((a, b) => b[1] - a[1]);
    const minis = el('div', { class: 'minis' },
      el('div', { class: 'mini' }, el('h3', {}, 'Severity'), stack(bySev)),
      el('div', { class: 'mini' }, el('h3', {}, 'Status'), stack(byStatus)),
      el('div', { class: 'mini' }, el('h3', {}, 'Area'), stack(byArea)));

    root.append(stats, minis);

    const filter = el('div', { class: 'filter', role: 'group', 'aria-label': 'Show' }, ['All', 'Open', 'Fixed'].map((f, i) => el('button', { type: 'button', 'aria-pressed': String(i === 0), 'data-f': f.toLowerCase() }, f)));
    const cards = bugs.map((b) => el('article', { class: 'card', 'data-status': b.status === 'fixed' ? 'fixed' : 'open' },
      el('div', { class: 'img' }, shot(b) || el('div', { class: 'stand' }, b.stand ?? b.area)),
      el('div', { class: 'b' },
        el('div', {}, pill(b.severity), ' ', pill(b.status === 'fixed' ? 'fixed' : 'open')),
        el('h2', { class: 't' }, b.title),
        el('p', { class: 'fix' }, el('b', {}, b.status === 'fixed' ? 'Fix: ' : 'Next: '), b.fixSimple),
        el('details', {}, el('summary', {}, 'Explore more'),
          el('dl', {},
            el('dt', {}, 'What happened'), el('dd', {}, b.detail),
            el('dt', {}, 'Where on the site'), el('dd', {}, site(b), ' · ', b.seen.how),
            el('dt', {}, 'Where in the code'), el('dd', {}, code(b)),
            el('dt', {}, 'Code change'), el('dd', {}, b.fix, b.pr ? [' ', el('a', { href: b.pr, target: '_blank', rel: 'noopener' }, 'See the pull request')] : ''))))));
    root.append(filter, el('div', { class: 'grid' }, cards));
    for (const btn of filter.querySelectorAll('button')) btn.addEventListener('click', () => {
      for (const o of filter.querySelectorAll('button')) o.setAttribute('aria-pressed', String(o === btn));
      for (const c of cards) c.hidden = btn.dataset.f !== 'all' && c.dataset.status !== btn.dataset.f;
    });
    root.append(el('p', { class: 'muted' }, `Code locations from ApplyPilot at ${d.locatedAt}. Found ${d.foundAt}.`));
  }).catch(() => root.append(el('p', {}, 'Could not load the bug list.')));
})();
