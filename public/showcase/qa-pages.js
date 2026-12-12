// Renders the AI explorer, security and UX audit pages from their JSON (public/showcase/data/).
// Everything is written with textContent: report text comes from an agent and is never HTML.
(() => {
  const el = (tag, attrs = {}, ...kids) => {
    const n = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) {
      if (v === undefined || v === null || v === false) continue;
      if (k === 'class') n.className = v;
      else n.setAttribute(k, v);
    }
    for (const k of kids.flat()) if (k !== null && k !== undefined && k !== false) n.append(k instanceof Node ? k : String(k));
    return n;
  };
  const tag = (text, cls = '') => el('span', { class: `tag ${cls}` }, text);
  const set = (id, v) => {
    const n = document.getElementById(id);
    if (n) n.textContent = v;
  };
  const load = (file) => fetch(`data/${file}`).then((r) => (r.ok ? r.json() : Promise.reject(new Error(r.status))));
  const page = document.body.dataset.page;

  if (page === 'explorer') {
    load('explorer.json').then((d) => {
      const verified = d.findings.filter((f) => f.verdict === 'verified').length;
      set('k-findings', d.findings.length);
      set('k-verified', `${verified}/${d.findings.length}`);
      set('k-cost', `$${d.costUsd.toFixed(2)}`);
      set('k-steps', d.agents.reduce((s, a) => s + a.steps, 0));
      set('model', d.model === 'scripted' ? 'the scripted floor (no AI, $0)' : `Claude ${d.model}`);
      set('generated', new Date(d.generatedAt).toLocaleString());
      const list = document.getElementById('findings');
      for (const f of d.findings) {
        const ok = f.verdict === 'verified';
        const body = el('div', {},
          el('div', { class: 'tags' }, tag(f.severity, f.severity), tag(f.category), tag(f.agent === 'functional' ? 'functional agent' : 'red-team agent'), tag(ok ? 'test verified' : f.verdict, ok ? 'ok' : 'bad')),
          el('h3', {}, `${f.id} · ${f.summary}`),
          el('dl', {},
            el('dt', {}, 'Steps'), el('dd', {}, el('ol', {}, f.steps_to_reproduce.map((s) => el('li', {}, s)))),
            el('dt', {}, 'Expected'), el('dd', {}, f.expected_result),
            el('dt', {}, 'Actual'), el('dd', {}, f.actual_result),
            el('dt', {}, 'Technique'), el('dd', {}, f.technique ?? '–')),
          f.onBuggy ? el('details', {}, el('summary', {}, `Gate: failed on the buggy bank, ${f.onFixed?.status} on the fixed bank`), el('pre', { class: 'err' }, f.onBuggy.error ?? f.onBuggy.status)) : null,
          f.spec ? el('details', {}, el('summary', {}, `Generated Playwright test${f.spec.path ? ` · ${f.spec.path}` : ''}`), el('pre', {}, f.spec.source)) : el('p', {}, f.compileError ?? 'No regression test attached.'));
        const img = f.screenshot ? el('a', { href: f.screenshot, target: '_blank', rel: 'noopener' }, el('img', { src: f.screenshot, alt: `Screenshot attached to ${f.id}`, loading: 'lazy' })) : null;
        list.append(el('article', { class: `card${img ? '' : ' noimg'}` }, body, img));
      }
    }).catch(() => set('findings', 'Could not load data/explorer.json.'));
  }

  if (page === 'security') {
    load('security.json').then((d) => {
      const caught = d.mutants.filter((m) => m.caught).length;
      set('k-tests', d.tests.length);
      set('k-caught', `${caught}/${d.mutants.length}`);
      set('k-clean', `${d.tests.filter((t) => d.clean[t] === 'passed').length}/${d.tests.length}`);
      const head = el('tr', {}, el('th', { scope: 'col' }, 'Test'), el('th', { scope: 'col' }, 'Clean bank'), d.mutants.map((m) => el('th', { scope: 'col', title: m.title }, m.id)));
      const rows = d.tests.map((t) => el('tr', {},
        el('th', { scope: 'row', style: 'font: 14px var(--sans); text-transform: none; letter-spacing: 0; color: var(--bone-2); background: none; position: static' }, t.replace(' › ', ': ')),
        el('td', { class: `c ${d.clean[t] === 'passed' ? 'pass' : 'fail'}` }, d.clean[t] === 'passed' ? '✓' : '✗'),
        d.mutants.map((m) => el('td', { class: `c ${m.results[t] === 'failed' ? 'fail' : 'pass'}`, title: m.results[t] }, m.results[t] === 'failed' ? 'caught' : '·'))));
      document.getElementById('matrix').append(el('table', { class: 't' }, el('thead', {}, head), el('tbody', {}, rows)));
      const legend = document.getElementById('mutants');
      for (const m of d.mutants) legend.append(el('li', {}, el('b', {}, `${m.id} `), `${m.title}`, m.cwe ? ` (${m.cwe})` : '', ` · caught by ${m.caughtBy.length} test${m.caughtBy.length === 1 ? '' : 's'}`));
      const zap = document.getElementById('zap');
      if (!d.zap) {
        zap.append(el('p', {}, 'The ZAP baseline runs in GitHub Actions on every push and pull request (.github/workflows/zap-baseline.yml). Its latest report is published here once committed.'));
        set('k-zap', 'CI');
        return;
      }
      set('k-zap', `${d.zap.byRisk.High + d.zap.byRisk.Medium}`);
      zap.append(el('p', {}, `ZAP ${d.zap.version ?? ''} baseline against ${d.zap.target ?? 'the bank'}: ${d.zap.byRisk.High} high, ${d.zap.byRisk.Medium} medium, ${d.zap.byRisk.Low} low, ${d.zap.byRisk.Informational} informational.`));
      if (d.zap.alerts.length) {
        zap.append(el('div', { class: 'table-wrap' }, el('table', { class: 't' },
          el('thead', {}, el('tr', {}, ['Alert', 'Risk', 'CWE', 'Instances'].map((h) => el('th', { scope: 'col' }, h)))),
          el('tbody', {}, d.zap.alerts.map((a) => el('tr', {}, el('td', {}, a.name), el('td', {}, a.risk), el('td', {}, a.cwe ?? '–'), el('td', {}, a.count)))))));
      }
    }).catch(() => set('matrix', 'Could not load data/security.json.'));
  }

  if (page === 'ux') {
    load('ux-audit.json').then((d) => {
      const bySev = (s) => d.bugs.filter((b) => b.sev === s).length;
      set('k-issues', d.bugs.length);
      set('k-critical', bySev('Blocker') + bySev('Critical'));
      set('k-major', bySev('Major'));
      set('k-wins', d.quickWins.length);
      set('account', d.account);
      set('method', d.method);
      const byN = Object.fromEntries(d.bugs.map((b) => [b.n, b]));
      const top = document.getElementById('top10');
      d.top10.forEach((n) => {
        const b = byN[n];
        top.append(el('article', { class: `card${b.shot ? '' : ' noimg'}` },
          el('div', {},
            el('div', { class: 'tags' }, tag(b.sev, b.sev.toLowerCase()), tag(b.flow), tag(b.persona)),
            el('h3', {}, `#${b.n} ${b.t}`),
            el('dl', {},
              el('dt', {}, 'Steps'), el('dd', {}, b.steps),
              el('dt', {}, 'Expected'), el('dd', {}, b.exp),
              el('dt', {}, 'Actual'), el('dd', {}, b.act),
              el('dt', {}, 'Why it hurts'), el('dd', {}, b.why),
              el('dt', {}, 'Best fix'), el('dd', {}, b.fix),
              el('dt', {}, 'Evidence'), el('dd', {}, el('code', {}, b.ev)))),
          b.shot ? el('a', { href: b.shot, target: '_blank', rel: 'noopener' }, el('img', { src: b.shot, alt: `Screenshot: ${b.t}`, loading: 'lazy' })) : null));
      });
      const cols = ['#', 'Title', 'Flow', 'Persona', 'Severity', 'Steps', 'Expected', 'Actual', 'Why it hurts', 'Best fix', 'Evidence'];
      document.getElementById('buglist').append(el('table', { class: 't' },
        el('thead', {}, el('tr', {}, cols.map((c) => el('th', { scope: 'col' }, c)))),
        el('tbody', {}, d.bugs.map((b) => el('tr', {}, [b.n, b.t, b.flow, b.persona, b.sev, b.steps, b.exp, b.act, b.why, b.fix].map((v) => el('td', {}, v)), el('td', {}, el('code', {}, b.ev)))))));
      const score = (v) => (v === null || v === undefined ? '–' : el('span', { class: `score ${v <= 4 ? 'lo' : v <= 6 ? 'mid' : 'hi'}` }, v));
      document.getElementById('scorecard').append(el('table', { class: 't' },
        el('thead', {}, el('tr', {}, ['Flow', 'Clicks', 'Ease', 'Clarity', 'Trust', 'Friction points'].map((c) => el('th', { scope: 'col' }, c)))),
        el('tbody', {}, d.flows.map((f) => el('tr', {}, el('td', {}, el('b', {}, f.f)), el('td', {}, f.clicks ?? '–'), el('td', {}, score(f.ease)), el('td', {}, score(f.clarity)), el('td', {}, score(f.trust)), el('td', {}, f.notes))))));
      const ul = (id, items, fmt = (x) => x) => document.getElementById(id).append(...items.map((x) => el('li', {}, fmt(x))));
      ul('missing', d.missing);
      ul('wins', d.quickWins);
      ul('clean', d.clean);
      ul('redesign', d.redesign, (r) => [el('b', {}, `${r.f}: `), r.idea]);
    }).catch(() => set('top10', 'Could not load data/ux-audit.json.'));
  }
  if (page === 'bug-hunter') {
    load('bug-hunter.json').then((d) => {
      const bugs = d.bugs;
      const count = (key) => bugs.reduce((m, b) => m.set(b[key], (m.get(b[key]) ?? 0) + 1), new Map());
      const fixed = bugs.filter((b) => b.status === 'fixed').length;
      set('k-found', bugs.length);
      set('k-fixed', fixed);
      set('k-open', bugs.length - fixed);
      set('k-high', bugs.filter((b) => b.severity === 'high').length);
      // Horizontal bars: one row per label, width relative to the largest count.
      const bars = (id, rows, cls) => {
        const max = Math.max(...rows.map((r) => r[1]), 1);
        document.getElementById(id).append(...rows.map(([label, n]) => {
          const fill = el('div', { class: `fill ${cls(label)}` });
          fill.style.width = `${(n / max) * 100}%`;
          return el('div', { class: 'bar-row', role: 'img', 'aria-label': `${label}: ${n}` }, el('span', {}, label), el('div', { class: 'track' }, fill), el('span', { class: 'n' }, n));
        }));
      };
      const sev = count('severity');
      bars('c-sev', ['high', 'medium', 'low'].map((s) => [s, sev.get(s) ?? 0]), (s) => s);
      bars('c-status', [['found', bugs.length], ['fixed', fixed], ['open', bugs.length - fixed]], (s) => (s === 'found' ? '' : s));
      bars('c-area', [...count('area')].sort((a, b) => b[1] - a[1]), () => 'area');

      const blob = (w) => `${d.repo}/blob/${d.locatedAt ?? 'main'}/${w.file}#L${w.line}`;
      const tbody = document.getElementById('bugs');
      const rows = bugs.map((b) => {
        const where = b.where ? el('a', { href: blob(b.where), target: '_blank', rel: 'noopener' }, el('code', {}, `${b.where.file.split('/').pop()}:${b.where.line}`)) : '–';
        const status = b.pr && b.status === 'fixed' ? el('a', { href: b.pr, target: '_blank', rel: 'noopener' }, tag('fixed', 'fixed')) : tag(b.status, b.status);
        const tr = el('tr', { 'data-status': b.status },
          el('td', {}, el('b', {}, b.title), el('small', {}, b.fix)),
          el('td', {}, tag(b.severity, b.severity)),
          el('td', {}, b.area),
          el('td', { title: b.where ? `${b.where.file}:${b.where.line}` : '' }, where),
          el('td', {}, status));
        tr.title = b.detail;
        return tr;
      });
      tbody.append(...rows);
      if (d.locatedAt) set('located', `Locations from ApplyPilot at ${d.locatedAt}. Hover a row for what the agent saw.`);
      for (const btn of document.querySelectorAll('.chipbtn')) btn.addEventListener('click', () => {
        for (const o of document.querySelectorAll('.chipbtn')) o.setAttribute('aria-pressed', String(o === btn));
        for (const r of rows) r.hidden = btn.dataset.f !== 'all' && r.dataset.status !== btn.dataset.f;
      });
    }).catch(() => set('bugs', 'Could not load data/bug-hunter.json.'));
  }
})();
