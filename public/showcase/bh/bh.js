// Renders ../data/bug-hunter.json in one of four simple designs (body[data-design]). Text goes in via textContent only.
(() => {
  const el = (tag, attrs = {}, ...kids) => {
    const n = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) if (v != null && v !== false) (k === 'class' ? (n.className = v) : n.setAttribute(k, v));
    for (const k of kids.flat()) if (k != null && k !== false) n.append(k instanceof Node ? k : String(k));
    return n;
  };
  const pill = (t, c = t) => el('span', { class: `pill ${c}` }, t);
  const design = document.body.dataset.design;
  const root = document.getElementById('app');
  const SEV = { high: '#d92d20', medium: '#dc8a00', low: '#8a8a8e' };

  fetch('../data/bug-hunter.json').then((r) => r.json()).then((d) => {
    const bugs = d.bugs;
    const fixed = bugs.filter((b) => b.status === 'fixed').length;
    const code = (b) => b.where && el('a', { href: `${d.repo}/blob/${d.locatedAt ?? 'main'}/${b.where.file}#L${b.where.line}`, target: '_blank', rel: 'noopener', title: `${b.where.file}:${b.where.line}` }, el('code', {}, `${b.where.file.split('/').pop()}:${b.where.line}`));
    const site = (b) => el('a', { href: b.seen.url, target: '_blank', rel: 'noopener' }, b.seen.label);
    const shot = (b) => b.screenshot && el('img', { class: 'shot', src: `../${b.screenshot}`, alt: `Screenshot: ${b.title}`, loading: 'lazy' });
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

    if (design === '1') {
      for (const b of bugs) root.append(el('div', { class: 'row' },
        el('div', { class: 't' }, el('span', { class: `dot ${b.status}`, 'aria-hidden': 'true' }), b.title),
        el('div', {}, pill(b.severity)),
        el('div', { class: 'meta' }, el('span', {}, 'Seen: ', site(b)), el('span', {}, 'Code: ', code(b)), el('span', {}, b.status === 'fixed' ? 'Fixed' : 'Open')),
        el('details', {}, el('summary', {}, 'What happened'), el('p', {}, b.detail), el('p', { class: 'muted' }, `How: ${b.seen.how}. Fix: ${b.fix}`), shot(b))));
    }
    if (design === '2') {
      root.append(el('div', { class: 'grid' }, bugs.map((b) => el('article', { class: 'card' },
        el('div', { class: 'img' }, shot(b) || 'No screenshot'),
        el('div', { class: 'b' },
          el('div', {}, pill(b.severity), ' ', status(b)),
          el('div', { class: 't' }, b.title),
          el('div', {}, b.detail),
          el('div', { class: 'muted' }, 'Seen: ', site(b)),
          el('div', { class: 'muted' }, 'Code: ', code(b)))))));
    }
    if (design === '3') {
      const col = (name, list) => el('section', { class: 'col' }, el('h2', {}, el('span', {}, name), el('span', { class: 'muted' }, list.length)),
        list.map((b) => el('div', { class: 'tile' },
          el('div', {}, pill(b.severity), ' ', el('span', { class: 'muted' }, b.area)),
          el('div', { class: 't' }, b.title),
          el('div', { class: 'muted' }, 'Seen: ', site(b)),
          el('div', { class: 'muted' }, 'Code: ', code(b), b.pr && b.status === 'fixed' ? [' · ', el('a', { href: b.pr, target: '_blank', rel: 'noopener' }, 'PR')] : ''))));
      root.append(el('div', { class: 'board' }, col('Open', bugs.filter((b) => b.status !== 'fixed')), col('Fixed', bugs.filter((b) => b.status === 'fixed'))));
    }
    if (design === '4') {
      root.append(el('div', { class: 'tw' }, el('table', {},
        el('thead', {}, el('tr', {}, ['Bug', 'Severity', 'Where on the site', 'Where in code', 'Status'].map((h) => el('th', { scope: 'col' }, h)))),
        el('tbody', {}, bugs.map((b) => el('tr', {},
          el('td', {}, el('div', { class: 't' }, b.title), el('div', { class: 'muted' }, b.detail)),
          el('td', {}, pill(b.severity)),
          el('td', {}, site(b), el('div', { class: 'muted' }, b.seen.how)),
          el('td', {}, code(b)),
          el('td', {}, status(b))))))));
    }
    root.append(el('p', { class: 'muted' }, `Code locations from ApplyPilot at ${d.locatedAt}. Found ${d.foundAt}.`));
  }).catch(() => root.append(el('p', {}, 'Could not load the bug list.')));
})();
