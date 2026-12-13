// Bug Hunt tab: leaderboard, quality-vs-cost chart, bug-caught matrix and run replay,
// all from GET /api/bug-hunt/runs and /api/bug-hunt/runs/:id.
const $ = (id) => document.getElementById(id);
const el = (tag, attrs = {}, ...children) => {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'class') node.className = v;
    else if (k === 'text') node.textContent = v;
    else node.setAttribute(k, v);
  }
  for (const c of children) node.append(c);
  return node;
};
const SVG = 'http://www.w3.org/2000/svg';
const svg = (tag, attrs = {}) => {
  const node = document.createElementNS(SVG, tag);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
  return node;
};

const NOT_AI = new Set(['scripted', 'baseline-playwright', 'baseline-dashboard']);
const MODEL_ORDER = ['claude-haiku-5-5', 'claude-sonnet-5-5', 'claude-opus-5-5', 'scripted', 'baseline-playwright', 'baseline-dashboard'];
const MODEL_LABEL = {
  'claude-haiku-5-5': 'Haiku 5.5',
  'claude-sonnet-5-5': 'Sonnet 5.5',
  'claude-opus-5-5': 'Opus 5.5',
  scripted: 'Scripted plan',
  'baseline-playwright': 'Playwright suite',
  'baseline-dashboard': 'Dashboard suite',
};
// Colour = agent type (fixed order), shape = AI vs not AI, so identity never rests on colour alone.
const SERIES = {
  functional: { label: 'Functional QA agent', color: '#257de0' },
  redteam: { label: 'Red-team agent', color: '#f47230' },
};
const NOT_AI_COLOR = '#756a55';

const pct = (x) => (x === null || x === undefined ? '–' : `${Math.round(x * 100)}%`);
const usd = (x) => (x === null || x === undefined ? '–' : x < 0.01 ? `$${x.toFixed(4)}` : `$${x.toFixed(2)}`);
// Runs only pool with runs of the same agent, model and bug set (a 3-bug smoke run isn't comparable to all 20).
const configKey = (r) => `${r.agent}|${r.model}|${r.bugProfile}`;
const configLabel = (agent, model, bugProfile = 'all') => `${agent === 'redteam' ? 'Red team' : 'Functional'} · ${MODEL_LABEL[model] ?? model}${bugProfile && bugProfile !== 'all' ? ` (bugs ${bugProfile})` : ''}`;

function stats(xs) {
  const v = xs.filter((x) => Number.isFinite(x));
  if (!v.length) return { mean: null, sd: null };
  const mean = v.reduce((a, b) => a + b, 0) / v.length;
  const sd = v.length > 1 ? Math.sqrt(v.reduce((a, b) => a + (b - mean) ** 2, 0) / (v.length - 1)) : 0;
  return { mean, sd };
}

function groupConfigs(runs) {
  const groups = new Map();
  for (const r of runs) {
    const k = configKey(r);
    if (!groups.has(k)) groups.set(k, { agent: r.agent, model: r.model, bugProfile: r.bugProfile, runs: [] });
    groups.get(k).runs.push(r);
  }
  return [...groups.values()].map((g) => {
    const tp = g.runs.reduce((a, r) => a + r.truePositives, 0);
    const cost = g.runs.reduce((a, r) => a + r.costUsd, 0);
    const timesFound = {};
    for (const r of g.runs) for (const id of r.foundBugIds) timesFound[id] = (timesFound[id] ?? 0) + 1;
    return {
      ...g,
      key: configKey(g),
      label: configLabel(g.agent, g.model, g.bugProfile),
      notAi: NOT_AI.has(g.model),
      recall: stats(g.runs.map((r) => r.recall)),
      precision: stats(g.runs.map((r) => r.precision)),
      fps: stats(g.runs.map((r) => r.falsePositives)),
      cost: stats(g.runs.map((r) => r.costUsd)),
      time: stats(g.runs.map((r) => r.wallMs / 1000)),
      costPerTrueBug: tp ? cost / tp : null,
      totalCost: cost,
      timesFound,
    };
  }).sort((a, b) => a.agent.localeCompare(b.agent) || b.recall.mean - a.recall.mean || a.cost.mean - b.cost.mean);
}

function renderKpis(configs, runs, source) {
  $('kpi-configs').textContent = configs.length;
  $('kpi-runs').textContent = runs.length;
  $('kpi-source').textContent = source === 'database' ? 'from PostgreSQL' : 'from run files on disk';
  $('kpi-spend').textContent = usd(runs.reduce((a, r) => a + r.costUsd, 0));
  const best = [...configs].sort((a, b) => b.recall.mean - a.recall.mean)[0];
  $('kpi-best').textContent = pct(best?.recall.mean);
  $('kpi-best-note').textContent = best ? best.label : '';
  $('bh-kpis').hidden = false;
}

function renderLeaderboard(configs) {
  const body = $('lb-rows');
  body.innerHTML = '';
  for (const c of configs) {
    const name = el('th', { scope: 'row' }, c.label);
    if (c.notAi) name.append(' ', el('span', { class: 'bh-tag', text: 'not AI' }));
    // A single run has no spread, so it shows just the value.
    const pm = (s, f) => (s.mean === null ? '–' : c.runs.length > 1 ? `${f(s.mean)} ± ${f(s.sd)}` : f(s.mean));
    const cells = [
      String(c.runs.length),
      pm(c.recall, pct),
      pm(c.precision, pct),
      pm(c.fps, (x) => x.toFixed(1)),
      pm(c.cost, usd),
      usd(c.costPerTrueBug),
      pm(c.time, (x) => `${x.toFixed(0)}s`),
    ];
    body.append(el('tr', {}, name, ...cells.map((t) => el('td', { class: 'num', text: t }))));
  }
  $('bh-leaderboard').hidden = false;
}

function renderChart(configs) {
  const W = 760;
  const H = 360;
  const m = { top: 20, right: 150, bottom: 48, left: 56 };
  // Round the axis up to 1, 2 or 5 x 10^k so the ticks are readable amounts.
  const top = Math.max(0.01, ...configs.map((c) => c.cost.mean ?? 0)) * 1.05;
  const step = 10 ** Math.floor(Math.log10(top));
  const maxCost = [1, 2, 5, 10].map((k) => k * step).find((v) => v >= top);
  const pad = 14; // keeps $0 points off the y-axis labels
  const x = (v) => m.left + pad + (v / maxCost) * (W - m.left - m.right - pad);
  const y = (v) => H - m.bottom - v * (H - m.top - m.bottom);
  const root = svg('svg', { viewBox: `0 0 ${W} ${H}`, class: 'bh-svg', role: 'img', 'aria-label': `Recall against cost per run for ${configs.length} configurations. The leaderboard table above has the same numbers.` });

  for (const t of [0, 0.25, 0.5, 0.75, 1]) {
    root.append(svg('line', { x1: m.left, x2: W - m.right, y1: y(t), y2: y(t), class: 'bh-grid' }));
    const label = svg('text', { x: m.left - 8, y: y(t) + 4, 'text-anchor': 'end', class: 'bh-axis' });
    label.textContent = pct(t);
    root.append(label);
  }
  for (let i = 0; i <= 4; i++) {
    const v = (maxCost / 4) * i;
    const label = svg('text', { x: x(v), y: H - m.bottom + 18, 'text-anchor': 'middle', class: 'bh-axis' });
    label.textContent = maxCost < 0.1 ? `$${v.toFixed(maxCost < 0.05 ? 3 : 2)}` : `$${v.toFixed(2)}`;
    root.append(label);
  }
  const xTitle = svg('text', { x: (m.left + W - m.right) / 2, y: H - 8, 'text-anchor': 'middle', class: 'bh-axis-title' });
  xTitle.textContent = 'Mean API cost per run (agent + chatbot)';
  const yTitle = svg('text', { x: 14, y: (m.top + H - m.bottom) / 2, transform: `rotate(-90 14 ${(m.top + H - m.bottom) / 2})`, 'text-anchor': 'middle', class: 'bh-axis-title' });
  yTitle.textContent = 'Mean recall';
  root.append(xTitle, yTitle);

  const tip = el('div', { class: 'bh-tip', role: 'tooltip', hidden: '' });
  const placed = [];
  for (const c of configs) {
    if (c.recall.mean === null) continue;
    const cx = x(c.cost.mean ?? 0);
    const cy = y(c.recall.mean);
    const color = c.notAi ? NOT_AI_COLOR : SERIES[c.agent].color;
    const g = svg('g', { class: 'bh-point', tabindex: '0', 'data-config': c.key });
    if (c.recall.sd) {
      g.append(svg('line', { x1: cx, x2: cx, y1: y(Math.min(1, c.recall.mean + c.recall.sd)), y2: y(Math.max(0, c.recall.mean - c.recall.sd)), stroke: color, 'stroke-width': 2 }));
    }
    const mark = c.notAi
      ? svg('rect', { x: cx - 6, y: cy - 6, width: 12, height: 12, transform: `rotate(45 ${cx} ${cy})`, fill: '#ece5d3', stroke: color, 'stroke-width': 2 })
      : c.agent === 'redteam'
        ? svg('rect', { x: cx - 6, y: cy - 6, width: 12, height: 12, rx: 2, fill: color, stroke: '#ece5d3', 'stroke-width': 2 })
        : svg('circle', { cx, cy, r: 7, fill: color, stroke: '#ece5d3', 'stroke-width': 2 });
    g.append(mark, svg('circle', { cx, cy, r: 16, fill: 'transparent' }));
    // Direct label, nudged down if it would sit on another label.
    let ly = cy + 4;
    while (placed.some((p) => Math.abs(p - ly) < 13)) ly += 13;
    placed.push(ly);
    const label = svg('text', { x: cx + 12, y: ly, class: 'bh-point-label' });
    label.textContent = c.label;
    g.append(label);
    const show = () => {
      tip.textContent = `${c.label}: recall ${pct(c.recall.mean)} ± ${pct(c.recall.sd)}, ${usd(c.cost.mean)} per run, ${c.runs.length} run(s)`;
      tip.hidden = false;
      tip.style.left = `${(cx / W) * 100}%`;
      tip.style.top = `${(cy / H) * 100}%`;
    };
    g.addEventListener('mouseenter', show);
    g.addEventListener('focus', show);
    g.addEventListener('mouseleave', () => (tip.hidden = true));
    g.addEventListener('blur', () => (tip.hidden = true));
    root.append(g);
  }
  const legend = el('ul', { class: 'bh-legend', 'aria-label': 'Legend' },
    el('li', {}, el('span', { class: 'bh-swatch bh-swatch-circle', style: `background:${SERIES.functional.color}` }), SERIES.functional.label),
    el('li', {}, el('span', { class: 'bh-swatch', style: `background:${SERIES.redteam.color}` }), SERIES.redteam.label),
    el('li', {}, el('span', { class: 'bh-swatch bh-swatch-diamond', style: `border-color:${NOT_AI_COLOR}` }), 'Not AI (scripted plan or existing suite)'));
  const box = $('bh-chart');
  box.innerHTML = '';
  box.append(legend, el('div', { class: 'bh-chart-wrap' }, root, tip));
  if (configs.every((c) => !c.cost.mean)) {
    box.append(el('p', { class: 'bh-note', 'data-testid': 'bh-zero-cost', text: 'Every run so far cost $0: they are scripted plans and existing suites (not AI). Runs with a Claude model will spread out along the cost axis.' }));
  }
  $('bh-chart-section').hidden = false;
}

function renderMatrix(configs, bugs) {
  const head = $('matrix-head');
  const body = $('matrix-rows');
  head.innerHTML = '';
  body.innerHTML = '';
  head.append(el('tr', {}, el('th', { scope: 'col', text: 'Bug' }), ...configs.map((c) => el('th', { scope: 'col', class: 'num', text: c.label }))));
  for (const b of bugs) {
    const row = el('tr', {}, el('th', { scope: 'row' }, el('span', { class: 'bh-id', text: b.id }), ` ${b.title} `, el('span', { class: 'bh-cat', text: b.category })));
    for (const c of configs) {
      const inScope = (c.agent === 'redteam') === b.id.startsWith('A') && (!c.bugProfile || c.bugProfile === 'all' || c.bugProfile.split(',').includes(b.id));
      const n = c.timesFound[b.id] ?? 0;
      const share = n / c.runs.length;
      const td = el('td', { class: 'num bh-cell', text: inScope ? (n ? `${n}/${c.runs.length}` : '') : '·' });
      if (n) td.style.setProperty('--share', share.toFixed(2));
      td.setAttribute('aria-label', inScope ? `${b.id} found in ${n} of ${c.runs.length} runs by ${c.label}` : `${b.id} not in ${c.label}'s scope`);
      row.append(td);
    }
    body.append(row);
  }
  $('bh-matrix-section').hidden = false;
}

async function renderReplay(id) {
  const box = $('replay');
  box.textContent = 'Loading run…';
  const res = await fetch(`/api/bug-hunt/runs/${id}`);
  if (!res.ok) {
    box.textContent = 'Could not load this run.';
    return;
  }
  const run = await res.json();
  box.innerHTML = '';
  box.append(el('p', { class: 'bh-note', text: `${configLabel(run.agent, run.model, run.bugProfile)} · BUG_PROFILE=${run.bugProfile} · ${run.steps} steps · stopped: ${run.stopReason} · ${usd(run.scores.costUsd)} · ${(run.wallMs / 1000).toFixed(0)}s · recall ${pct(run.scores.recall)}, precision ${pct(run.scores.precision)}` }));

  const findings = el('ol', { class: 'bh-findings', 'data-testid': 'bh-findings' });
  for (const f of run.findings) {
    const verdict = run.scores.findingStatus?.[f.id] ?? { status: 'false-positive' };
    const badge = el('span', { class: `bh-verdict bh-${verdict.status}`, text: verdict.status === 'true-positive' ? `matches ${verdict.bug}` : verdict.status === 'duplicate' ? `duplicate of ${verdict.bug}` : 'false positive' });
    const li = el('li', {}, el('p', { class: 'bh-finding-title' }, el('strong', { text: `${f.id} ` }), f.summary, ' ', badge),
      el('p', { class: 'bh-meta', text: `${f.severity} · ${f.category}${f.technique ? ` · ${f.technique}` : ''}` }),
      el('p', {}, el('em', { text: 'Why: ' }), f.reasoning),
      el('p', {}, el('em', { text: 'Actual: ' }), f.actual_result));
    const steps = el('ol', { class: 'bh-steps' }, ...(f.steps_to_reproduce ?? []).map((s) => el('li', { text: s })));
    li.append(steps);
    const shot = f.evidence?.screenshot?.split('/').pop();
    if (run.hasScreenshots && shot) {
      const src = `/api/bug-hunt/runs/${run.id}/shots/${shot}`;
      li.append(el('a', { href: src, target: '_blank', rel: 'noopener', class: 'bh-shot' }, el('img', { src, alt: `Screenshot the agent took for ${f.id}`, loading: 'lazy', width: '320' })));
    }
    findings.append(li);
  }
  box.append(el('h3', { text: `Findings (${run.findings.length})` }), run.findings.length ? findings : el('p', { text: 'No findings filed.' }));

  if (run.trace?.length) {
    const timeline = el('ol', { class: 'bh-timeline', 'data-testid': 'bh-timeline' });
    for (const s of run.trace) {
      const d = el('details', {}, el('summary', { text: `Step ${s.step} · ${(s.calls ?? []).map((c) => c.tool).join(', ') || 'no tool'}${s.costUsd ? ` · ${usd(s.costUsd)}` : ''}` }));
      if (s.thoughts) d.append(el('p', { class: 'bh-thoughts', text: s.thoughts }));
      for (const c of s.calls ?? []) {
        d.append(el('p', { class: 'bh-meta', text: `${c.tool}(${JSON.stringify(c.input)})${c.isError ? ' · error' : ''}` }), el('pre', { class: 'bh-pre', text: c.output }));
      }
      timeline.append(el('li', {}, d));
    }
    box.append(el('h3', { text: 'Steps' }), timeline);
  }
}

async function main() {
  const res = await fetch('/api/bug-hunt/runs');
  if (!res.ok) {
    $('bh-status').textContent = 'Bug Hunt results are not available on this server.';
    return;
  }
  const { runs, source, bugs } = await res.json();
  if (!runs.length) {
    $('bh-status').textContent = 'No scored runs yet. Run: npm run eval -- --agent functional --model scripted --runs 5';
    return;
  }
  $('bh-status').hidden = true;
  const configs = groupConfigs(runs);
  renderKpis(configs, runs, source);
  renderLeaderboard(configs);
  renderChart(configs);
  renderMatrix(configs, bugs);

  const select = $('replay-run');
  const sorted = [...runs].sort((a, b) => MODEL_ORDER.indexOf(a.model) - MODEL_ORDER.indexOf(b.model) || String(b.createdAt).localeCompare(String(a.createdAt)));
  for (const r of sorted) {
    select.append(el('option', { value: r.id, text: `${configLabel(r.agent, r.model, r.bugProfile)} · ${String(r.createdAt ?? '').slice(0, 16).replace('T', ' ')} · recall ${pct(r.recall)}` }));
  }
  select.addEventListener('change', () => renderReplay(select.value));
  $('bh-replay-section').hidden = false;
  renderReplay(select.value);
}

main();
