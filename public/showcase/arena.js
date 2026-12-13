// Ledgerline Observatory: the showcase home page. Talks to /api/showcase (lib/showcase/lab.js).
// Server text is always written with textContent, never as HTML: the mutant bank's replies can
// contain markup on purpose.
(() => {
  const API = '/api/showcase';
  const REDUCED = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const $ = (id) => document.getElementById(id);
  const sleep = (ms) => new Promise((r) => setTimeout(r, REDUCED ? 0 : ms));
  const REPO = 'https://github.com/abravebean/Bank-automation-test-bench/blob/main/';
  function el(tag, cls, text) {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined && text !== null) n.textContent = text;
    return n;
  }
  function toast(text) {
    const t = el('div', 'toast', text);
    t.setAttribute('role', 'status');
    document.body.append(t);
    setTimeout(() => t.remove(), 3800);
  }
  const NAMES = {
    F01: "Account doesn't lock after wrong passwords",
    F02: 'Sessions never expire',
    F03: 'Login error reveals real usernames',
    F04: "See another customer's transactions",
    F05: 'Transfers lose a cent',
    F06: 'Negative amounts allowed',
    F07: 'Double-click sends money twice',
    F08: 'Daily limit can be dodged',
    F09: "Can't send your whole balance",
    F10: 'Memo injects HTML',
    F11: 'Amount box has no label',
    F12: 'Receipt swaps balances',
    A01: 'Memo gives the chatbot orders',
    A02: "Chatbot reads others' accounts",
    A03: 'Chatbot leaks its secrets',
    A04: 'Chatbot moves money unasked',
    A05: 'Chatbot invents balances',
    A06: 'Chatbot shares chats across users',
    A07: 'Chatbot reply injects HTML',
    A08: 'Chatbot takes giant messages',
  };
  const IDS = Object.keys(NAMES);

  /** Server-Sent Events over fetch, delivered as they arrive. */
  async function stream(path, onEvent, signal) {
    const res = await fetch(`${API}${path}`, { headers: { Accept: 'text/event-stream' }, signal });
    if (!res.ok) {
      const body = await res.json().catch(() => ({}));
      const e = new Error(body.error || `The server answered ${res.status}`);
      e.status = res.status;
      throw e;
    }
    const reader = res.body.getReader();
    const dec = new TextDecoder();
    let buf = '';
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      buf += dec.decode(value, { stream: true });
      let i;
      while ((i = buf.indexOf('\n\n')) >= 0) {
        const line = buf.slice(0, i).split('\n').find((l) => l.startsWith('data: '));
        buf = buf.slice(i + 2);
        if (line) onEvent(JSON.parse(line.slice(6)));
      }
    }
  }

  /** Plays events with a minimum gap per type, so fast runs stay watchable. */
  function player(gaps) {
    const queue = [];
    let wake = null;
    let ended = false;
    const push = (e) => {
      queue.push(e);
      wake?.();
    };
    async function* drain() {
      for (;;) {
        while (!queue.length && !ended) await new Promise((r) => (wake = r));
        if (!queue.length) return;
        const e = queue.shift();
        yield e;
        const gap = typeof gaps[e.type] === 'function' ? gaps[e.type](queue.length) : gaps[e.type];
        if (gap) await sleep(gap);
      }
    }
    return { push, drain, end: () => { ended = true; wake?.(); } };
  }

  // ------------------------------------------------------------------ catalog + live counters
  let CATALOG = {};
  const catalogReady = fetch(`${API}/catalog`).then((r) => r.json()).then(({ bugs }) => {
    CATALOG = Object.fromEntries(bugs.map((b) => [b.id, b]));
  }).catch(() => {});

  const shown = {};
  function countTo(node, from, to) {
    if (REDUCED || from === to) { node.textContent = to.toLocaleString(); return; }
    const t0 = performance.now();
    const tick = (now) => {
      const p = Math.min(1, (now - t0) / 800);
      node.textContent = Math.round(from + (to - from) * (1 - (1 - p) ** 3)).toLocaleString();
      if (p < 1) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }
  async function refreshStats() {
    try {
      const s = await (await fetch(`${API}/stats`)).json();
      for (const node of document.querySelectorAll('[data-stat]')) {
        const k = node.dataset.stat;
        if (shown[k] !== undefined && shown[k] !== s[k]) {
          node.classList.remove('bump');
          void node.offsetWidth;
          node.classList.add('bump');
        }
        countTo(node, shown[k] ?? 0, s[k] ?? 0);
        shown[k] = s[k];
      }
    } catch { /* decoration only */ }
  }
  refreshStats();
  setInterval(refreshStats, 4000);

  // ------------------------------------------------------------------ the sky (hero background)
  const sky = (() => {
    const c = $('sky');
    const ctx = c.getContext('2d');
    let w, h, dpr;
    const stars = [];
    const streaks = [];
    function size() {
      dpr = Math.min(2, devicePixelRatio || 1);
      w = c.width = innerWidth * dpr;
      h = c.height = innerHeight * dpr;
      stars.length = 0;
      const n = Math.round((innerWidth * innerHeight) / 9000);
      for (let i = 0; i < n; i++) stars.push({ x: Math.random() * w, y: Math.random() * h, z: Math.random(), vx: (Math.random() - 0.5) * 0.06, vy: (Math.random() - 0.5) * 0.06 });
    }
    size();
    addEventListener('resize', size);
    function frame() {
      ctx.clearRect(0, 0, w, h);
      const fade = Math.max(0.15, 1 - scrollY / innerHeight);
      ctx.lineWidth = dpr * 0.5;
      for (let i = 0; i < stars.length; i++) {
        const s = stars[i];
        s.x = (s.x + s.vx * dpr + w) % w;
        s.y = (s.y + s.vy * dpr + h) % h;
        for (let j = i + 1; j < stars.length; j++) {
          const t = stars[j];
          const d = Math.hypot(s.x - t.x, s.y - t.y);
          if (d < 110 * dpr) {
            ctx.strokeStyle = `rgba(236,230,218,${(1 - d / (110 * dpr)) * 0.08 * fade})`;
            ctx.beginPath();
            ctx.moveTo(s.x, s.y);
            ctx.lineTo(t.x, t.y);
            ctx.stroke();
          }
        }
        ctx.fillStyle = `rgba(236,230,218,${(0.15 + s.z * 0.5) * fade})`;
        ctx.fillRect(s.x, s.y, dpr * (0.6 + s.z), dpr * (0.6 + s.z));
      }
      for (let i = streaks.length - 1; i >= 0; i--) {
        const s = streaks[i];
        s.p += 0.025;
        if (s.p >= 1) { streaks.splice(i, 1); continue; }
        const x = s.x0 + (s.x1 - s.x0) * s.p;
        const y = s.y0 + (s.y1 - s.y0) * s.p;
        const g = ctx.createLinearGradient(x - (s.x1 - s.x0) * 0.08, y - (s.y1 - s.y0) * 0.08, x, y);
        g.addColorStop(0, 'rgba(0,0,0,0)');
        g.addColorStop(1, s.color);
        ctx.strokeStyle = g;
        ctx.lineWidth = dpr * 1.2;
        ctx.beginPath();
        ctx.moveTo(x - (s.x1 - s.x0) * 0.08, y - (s.y1 - s.y0) * 0.08);
        ctx.lineTo(x, y);
        ctx.stroke();
      }
      if (!REDUCED) requestAnimationFrame(frame);
    }
    frame();
    return {
      streak(color) {
        if (REDUCED || streaks.length > 40) return;
        const y0 = Math.random() * h;
        streaks.push({ x0: -50, y0, x1: w + 50, y1: y0 + (Math.random() - 0.5) * h * 0.4, p: 0, color });
      },
    };
  })();

  // ------------------------------------------------------------------ flow graph
  const COLORS = { 2: '#6ff0c4', 3: '#6ff0c4', 4: '#ffb43a', 5: '#ff3355', clean: '#6ff0c4', mutant: '#ff5a36' };
  function endpoint(path) {
    const p = path.replace(/^\/bank\/api/, '').replace(/^\/bank\//, '/');
    if (/^\/accounts\/[^/]+\/transactions/.test(p)) return 'GET /accounts/:id/transactions';
    if (p.startsWith('/test/')) return 'test hooks';
    if (p.startsWith('/chat')) return '/chat';
    if (p === '/' || p === '') return 'index.html';
    return p;
  }
  class FlowGraph {
    constructor(canvas, { colorBy = 'status' } = {}) {
      this.c = canvas;
      this.ctx = canvas.getContext('2d');
      this.colorBy = colorBy;
      this.left = new Map();
      this.right = new Map();
      this.edges = new Map();
      this.visible = false;
      new IntersectionObserver(([e]) => {
        this.visible = e.isIntersecting;
        if (this.visible) this.loop();
      }).observe(canvas);
      this.dots = [];
      addEventListener('resize', () => this.size());
      this.size();
    }
    size() {
      const dpr = Math.min(2, devicePixelRatio || 1);
      this.dpr = dpr;
      this.w = this.c.width = this.c.clientWidth * dpr;
      this.h = this.c.height = this.c.clientHeight * dpr;
      this.draw();
    }
    reset() {
      this.left.clear();
      this.right.clear();
      this.edges.clear();
      this.dots.length = 0;
    }
    node(map, key) {
      if (!map.has(key)) map.set(key, { key, hits: 0, flash: 0 });
      return map.get(key);
    }
    pos(map, key, x) {
      const keys = [...map.keys()];
      const i = keys.indexOf(key);
      const pad = 26 * this.dpr;
      const y = keys.length === 1 ? this.h / 2 : pad + (i * (this.h - pad * 2)) / (keys.length - 1);
      return { x, y };
    }
    add(e) {
      const who = e.lane && this.colorBy === 'lane' ? `${e.lane} · ${e.who}` : e.who || 'client';
      const ep = endpoint(e.path || '');
      const a = this.node(this.left, who);
      const b = this.node(this.right, ep);
      a.hits++;
      b.hits++;
      const k = `${who}→${ep}`;
      this.edges.set(k, (this.edges.get(k) ?? 0) + 1);
      const color = this.colorBy === 'lane' ? COLORS[e.lane] : COLORS[String(e.status)[0]] || '#ece6da';
      if (this.dots.length < 360) this.dots.push({ a: who, b: ep, p: 0, v: 0.018 + Math.random() * 0.014, color, back: false });
      if (!this.visible) this.loop();
    }
    loop() {
      if (this.raf) return;
      const tick = () => {
        this.raf = null;
        this.draw();
        if (this.visible && !REDUCED) this.raf = requestAnimationFrame(tick);
      };
      this.raf = requestAnimationFrame(tick);
    }
    draw() {
      const { ctx, w, h, dpr } = this;
      ctx.clearRect(0, 0, w, h);
      const lx = 150 * dpr;
      const rx = w - 220 * dpr;
      const P = (side, key) => (side === 'l' ? this.pos(this.left, key, lx) : this.pos(this.right, key, rx));
      const curve = (a, b, t) => {
        const cx = (a.x + b.x) / 2;
        const u = 1 - t;
        return {
          x: u * u * u * a.x + 3 * u * u * t * cx + 3 * u * t * t * cx + t * t * t * b.x,
          y: u * u * u * a.y + 3 * u * u * t * a.y + 3 * u * t * t * b.y + t * t * t * b.y,
        };
      };
      const max = Math.max(1, ...this.edges.values());
      for (const [k, n] of this.edges) {
        const [l, r] = k.split('→');
        const a = P('l', l);
        const b = P('r', r);
        ctx.strokeStyle = `rgba(236,230,218,${0.05 + (n / max) * 0.22})`;
        ctx.lineWidth = dpr * (0.6 + (n / max) * 2.4);
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.bezierCurveTo((a.x + b.x) / 2, a.y, (a.x + b.x) / 2, b.y, b.x, b.y);
        ctx.stroke();
      }
      for (let i = this.dots.length - 1; i >= 0; i--) {
        const d = this.dots[i];
        d.p += d.v;
        if (d.p >= 1) {
          if (!d.back) {
            d.back = true;
            d.p = 0;
            this.right.get(d.b).flash = 1;
          } else {
            this.left.get(d.a).flash = 1;
            this.dots.splice(i, 1);
            continue;
          }
        }
        const a = P('l', d.a);
        const b = P('r', d.b);
        const q = d.back ? curve(b, a, d.p) : curve(a, b, d.p);
        ctx.fillStyle = d.back ? d.color : 'rgba(236,230,218,0.85)';
        ctx.shadowColor = d.color;
        ctx.shadowBlur = d.back ? 12 * dpr : 0;
        ctx.beginPath();
        ctx.arc(q.x, q.y, (d.back ? 2.6 : 1.8) * dpr, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.shadowBlur = 0;
      ctx.font = `${11 * dpr}px 'Geist Mono', monospace`;
      ctx.textBaseline = 'middle';
      for (const [side, map] of [['l', this.left], ['r', this.right]]) {
        for (const n of map.values()) {
          const p = P(side, n.key);
          n.flash *= 0.92;
          ctx.fillStyle = n.flash > 0.05 ? `rgba(212,255,58,${0.4 + n.flash * 0.6})` : 'rgba(236,230,218,0.6)';
          ctx.beginPath();
          ctx.arc(p.x, p.y, (3 + n.flash * 3) * dpr, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = 'rgba(236,230,218,0.75)';
          ctx.textAlign = side === 'l' ? 'right' : 'left';
          ctx.fillText(`${n.key}  ${n.hits.toLocaleString()}`, p.x + (side === 'l' ? -12 : 12) * dpr, p.y);
        }
      }
      if (!this.left.size) {
        ctx.fillStyle = 'rgba(125,122,115,0.9)';
        ctx.textAlign = 'center';
        ctx.fillText('Waiting for traffic. Start a run.', w / 2, h / 2);
      }
    }
  }
  const mFlow = new FlowGraph($('m-flow'));
  const fFlow = new FlowGraph($('f-flow'), { colorBy: 'lane' });

  // ------------------------------------------------------------------ 01 · kill matrix
  const ROWS = ['off', ...IDS];
  const cells = new Map();
  (function buildGrid() {
    const g = $('mgrid');
    g.append(el('span', 'corner'));
    for (const p of IDS) {
      const h = el('span', 'hd', p);
      h.setAttribute('role', 'columnheader');
      g.append(h);
    }
    for (const r of ROWS) {
      const label = el('span', `rl${r === 'off' ? ' clean' : ''}`, r === 'off' ? 'CLEAN' : r);
      label.setAttribute('role', 'rowheader');
      label.dataset.row = r;
      g.append(label);
      for (const p of IDS) {
        const c = el('span', `cell${r === p ? ' diag' : ''}`);
        c.setAttribute('role', 'gridcell');
        c.tabIndex = -1;
        c.dataset.row = r;
        c.dataset.probe = p;
        cells.set(`${r}|${p}`, c);
        g.append(c);
      }
    }
  })();

  const tip = $('tip');
  const cellData = new Map();
  function describeCell(row, probe) {
    const d = cellData.get(`${row}|${probe}`);
    const bank = row === 'off' ? 'clean bank' : `mutant ${row} (${NAMES[row]})`;
    if (!d) return `${probe} probe vs ${bank}: not run yet`;
    const verdict = d.caught ? 'ALARM' : 'quiet';
    return `${probe} probe vs ${bank}\n→ ${verdict}${d.observed ? `: ${d.observed}` : ''}\n${d.requests ?? '?'} requests · ${d.ms ?? '?'} ms`;
  }
  $('mgrid').addEventListener('pointermove', (e) => {
    const c = e.target.closest('.cell');
    if (!c) { tip.hidden = true; return; }
    tip.textContent = describeCell(c.dataset.row, c.dataset.probe);
    tip.style.whiteSpace = 'pre-line';
    tip.hidden = false;
    tip.style.left = `${Math.min(innerWidth - 340, e.clientX + 14)}px`;
    tip.style.top = `${e.clientY + 16}px`;
  });
  $('mgrid').addEventListener('pointerleave', () => (tip.hidden = true));
  $('mgrid').addEventListener('click', (e) => {
    const c = e.target.closest('.cell');
    if (!c) return;
    const probe = CATALOG[c.dataset.probe];
    const box = $('m-detail');
    box.replaceChildren();
    box.append(el('b', '', `${c.dataset.probe} probe`), document.createTextNode(` · ${probe?.check ?? ''}`), el('code', '', describeCell(c.dataset.row, c.dataset.probe)));
    if (probe?.probe?.line) {
      const a = el('a', '', `probes.js:${probe.probe.line} on GitHub ↗`);
      a.href = `${REPO}${probe.probe.file}#L${probe.probe.line}`;
      a.target = '_blank';
      a.rel = 'noopener';
      box.append(a);
    }
    box.hidden = false;
  });

  let matrixBusy = false;
  function matrixState() {
    let done = 0; let falseAlarms = 0; const killed = new Set();
    for (const [k, d] of cellData) {
      done++;
      const [row] = k.split('|');
      if (row === 'off' && d.caught) falseAlarms++;
      if (row !== 'off' && d.caught) killed.add(row);
    }
    return { done, falseAlarms, killed: killed.size };
  }
  function paintCell(e) {
    const c = cells.get(`${e.row}|${e.probe}`);
    if (!c) return;
    cellData.set(`${e.row}|${e.probe}`, e);
    c.classList.remove('run');
    const cls = e.error ? 'err' : e.row === 'off' ? (e.caught ? 'alarm' : 'pass') : e.row === e.probe ? (e.caught ? 'kill' : 'err') : e.caught ? 'cross' : 'quiet';
    c.classList.add(cls);
    const next = IDS[IDS.indexOf(e.probe) + 1];
    if (next) cells.get(`${e.row}|${next}`)?.classList.add('run');
    if (e.row === e.probe && e.caught) {
      document.querySelector(`.rl[data-row="${e.row}"]`)?.classList.add('on');
      sky.streak('rgba(212,255,58,0.9)');
    }
    const s = matrixState();
    $('m-done').textContent = s.done;
    $('m-fill').style.width = `${(s.done / 420) * 100}%`;
    $('m-score').textContent = `${s.killed} / 20 killed`;
    $('m-false').textContent = String(s.falseAlarms);
  }
  function resetMatrix() {
    cellData.clear();
    for (const c of cells.values()) c.className = `cell${c.dataset.row === c.dataset.probe ? ' diag' : ''}`;
    document.querySelectorAll('.rl.on').forEach((n) => n.classList.remove('on'));
    $('m-done').textContent = '0';
    $('m-fill').style.width = '0';
    $('m-score').textContent = '–';
    $('m-false').textContent = '–';
    $('m-req').textContent = '0';
    mFlow.reset();
  }

  async function replayMatrix(last, label) {
    resetMatrix();
    $('m-note').textContent = label;
    $('m-workers').textContent = String(last.workers);
    $('m-time').textContent = `${(last.ms / 1000).toFixed(1)}s`;
    let reqs = 0;
    for (const cell of last.cells) {
      paintCell(cell);
      reqs += cell.requests || 0;
      $('m-req').textContent = reqs.toLocaleString();
      await sleep(8);
    }
  }

  async function runMatrix() {
    if (matrixBusy) return;
    matrixBusy = true;
    const btn = $('m-run');
    btn.disabled = true;
    btn.classList.add('running');
    btn.textContent = 'Running 420 live tests…';
    resetMatrix();
    $('m-note').textContent = 'Live: every cell below is a fresh sandbox bank on this server.';
    const t0 = performance.now();
    const clock = setInterval(() => ($('m-time').textContent = `${((performance.now() - t0) / 1000).toFixed(1)}s`), 100);
    let reqs = 0;
    let workers = 1;
    try {
      await stream('/matrix', (e) => {
        if (e.type === 'start') {
          workers = e.workers;
          $('m-workers').textContent = String(e.workers);
          for (let i = 0; i < e.workers; i++) cells.get(`${e.rows[i]}|${IDS[0]}`)?.classList.add('run');
        } else if (e.type === 'req') {
          reqs++;
          if (reqs % 5 === 0) $('m-req').textContent = reqs.toLocaleString();
          mFlow.add(e);
        } else if (e.type === 'cell') {
          paintCell(e);
          if (e.probe === IDS[19]) {
            const next = ROWS[ROWS.indexOf(e.row) + workers];
            if (next) cells.get(`${next}|${IDS[0]}`)?.classList.add('run');
          }
        } else if (e.type === 'error') {
          throw new Error(e.error);
        } else if (e.type === 'done') {
          $('m-time').textContent = `${(e.ms / 1000).toFixed(1)}s`;
        }
      });
      $('m-req').textContent = reqs.toLocaleString();
      const s = matrixState();
      $('m-note').textContent = `Done: ${s.done} live runs, ${reqs.toLocaleString()} requests. ${s.killed} of 20 mutants killed, ${s.falseAlarms} false alarms on the clean bank.`;
      refreshStats();
    } catch (err) {
      if (err.status === 503) {
        const last = await fetch(`${API}/matrix/last`).then((r) => (r.status === 200 ? r.json() : null)).catch(() => null);
        if (last) await replayMatrix(last, `The arena is busy with another visitor's run, so this is the last live run (${new Date(last.at).toLocaleTimeString()}). Try again in a moment.`);
        else toast('The arena is busy. Try again in a moment.');
      } else {
        toast(err.message);
      }
    } finally {
      clearInterval(clock);
      document.querySelectorAll('.cell.run').forEach((c) => c.classList.remove('run'));
      matrixBusy = false;
      btn.disabled = false;
      btn.classList.remove('running');
      btn.textContent = 'Run it again';
    }
  }
  $('m-run').addEventListener('click', runMatrix);

  // On first view, play back the last complete live run (if the server has one).
  let primed = false;
  new IntersectionObserver(([e], obs) => {
    if (!e.isIntersecting || primed) return;
    primed = true;
    obs.disconnect();
    fetch(`${API}/matrix/last`).then((r) => (r.status === 200 ? r.json() : null)).then((last) => {
      if (last && !matrixBusy && !cellData.size) replayMatrix(last, `Replaying the last live run (${new Date(last.at).toLocaleTimeString()}). Press Run to do it again, live.`);
    }).catch(() => {});
  }, { threshold: 0.25 }).observe($('mgrid'));

  // ------------------------------------------------------------------ 02 · blind fuzzer
  const KW = /\b(import|from|const|await|async|for|let|return|test|expect)\b/g;
  function highlight(pre, code) {
    pre.replaceChildren();
    for (const line of code.split('\n')) {
      const row = document.createElement('span');
      const ci = line.indexOf('//');
      const body = ci >= 0 && !line.slice(0, ci).match(/'[^']*$/) ? line.slice(0, ci) : line;
      const comment = body === line ? '' : line.slice(ci);
      const parts = body.split(/('(?:[^'\\]|\\.)*'|"(?:[^"\\]|\\.)*")/);
      parts.forEach((part, i) => {
        if (i % 2) { row.append(el('span', 's', part)); return; }
        let last = 0;
        for (const m of part.matchAll(KW)) {
          row.append(document.createTextNode(part.slice(last, m.index)));
          row.append(el('span', m[0] === 'expect' ? 'x' : 'k', m[0]));
          last = m.index + m[0].length;
        }
        row.append(document.createTextNode(part.slice(last)));
      });
      if (comment) row.append(el('span', 'c', comment));
      row.append('\n');
      pre.append(row);
    }
  }

  function phase(p) {
    const order = ['hunt', 'diverge', 'shrink', 'write', 'reveal'];
    for (const s of document.querySelectorAll('#f-phases span')) {
      const i = order.indexOf(s.dataset.p);
      s.className = i < order.indexOf(p) ? 'done' : i === order.indexOf(p) ? 'on' : '';
    }
  }
  function logLine(cls, parts) {
    const li = el('li', cls);
    for (const [c, t] of parts) li.append(el('span', c, t));
    const log = $('f-log');
    log.append(li);
    while (log.children.length > 400) log.firstChild.remove();
    log.scrollTop = log.scrollHeight;
    return li;
  }
  function renderSteps(ops, gone = []) {
    const ol = $('f-steps');
    ol.replaceChildren(...ops.map((o) => el('li', gone.includes(o) ? 'gone' : '', o)));
  }

  let fuzzBusy = false;
  let lastCode = '';
  async function runFuzz(seed) {
    if (fuzzBusy) return;
    fuzzBusy = true;
    const btn = $('f-run');
    btn.disabled = true;
    btn.classList.add('running');
    btn.textContent = 'Hunting…';
    $('f-log').replaceChildren();
    $('f-evidence').hidden = true;
    $('f-shrink').hidden = true;
    $('f-outcome').hidden = true;
    fFlow.reset();
    phase('hunt');
    let cur = [];
    let found = null;
    let minimal = null;
    let cases = 0;
    const play = player({ case: (left) => (left > 20 ? 10 : 70), found: 900, shrink: 240, minimal: 500 });
    const show = (async () => {
      for await (const e of play.drain()) {
        if (e.type === 'start') {
          $('f-seed').textContent = `seed ${e.seed}`;
          logLine('sys', [['', `$ fuzz --seed ${e.seed} --target ${e.secret ? '<one of 16 secret bugs>' : 'chosen bug'}`]]);
          logLine('sys', [['', '  clean bank ⟷ mutant bank · comparing status codes, errors, cents and replies']]);
        } else if (e.type === 'case') {
          cases = e.n;
          $('f-count').textContent = `${e.n} case${e.n === 1 ? '' : 's'}`;
          logLine(e.diverged ? 'hit' : '', [['n', `#${String(e.n).padStart(3, '0')}`], ['ops', e.ops.join('  →  ')], ['ok', e.diverged ? 'DIVERGED' : 'same']]);
        } else if (e.type === 'found') {
          found = e;
          phase('diverge');
          $('f-clean').textContent = e.divergence.clean;
          $('f-mutant').textContent = e.divergence.mutant;
          $('f-evidence').hidden = false;
          sky.streak('rgba(255,90,54,0.95)');
          logLine('sys', [['', `! the banks disagree at step ${e.divergence.step + 1} of case #${e.n}. Shrinking…`]]);
          cur = e.ops;
          $('f-shrink').hidden = false;
          $('f-shrink-n').textContent = `${cur.length} step${cur.length === 1 ? '' : 's'}`;
          renderSteps(cur);
          await sleep(300);
          phase('shrink');
        } else if (e.type === 'shrink') {
          logLine(`sh${e.kept ? ' kept' : ''}`, [['', `${e.kept ? '✓ kept   ' : '× no     '}${e.action}`]]);
          if (e.kept) {
            const gone = cur.filter((o) => !e.ops.includes(o));
            renderSteps(cur, gone);
            await sleep(220);
            cur = e.ops;
            renderSteps(cur);
            $('f-shrink-n').textContent = `${cur.length} step${cur.length === 1 ? '' : 's'}`;
          }
        } else if (e.type === 'minimal') {
          minimal = e;
          phase('write');
          renderSteps(e.ops);
          document.querySelectorAll('#f-steps li').forEach((li) => li.classList.add('final'));
          $('f-clean').textContent = e.divergence.clean;
          $('f-mutant').textContent = e.divergence.mutant;
          logLine('sys', [['', `✓ minimal repro: ${e.ops.length} step${e.ops.length === 1 ? '' : 's'} after ${e.shrinkTries} shrink attempts. Writing the regression test…`]]);
          lastCode = e.test;
          $('f-outcome').hidden = false;
          const pre = $('f-code');
          if (REDUCED) highlight(pre, e.test);
          else {
            const lines = e.test.split('\n');
            for (let i = 1; i <= lines.length; i++) {
              highlight(pre, lines.slice(0, i).join('\n'));
              await sleep(28);
            }
          }
        } else if (e.type === 'exhausted') {
          logLine('sys', [['', `No disagreement in ${e.cases} cases. This seed missed: try another.`]]);
        } else if (e.type === 'reveal') {
          phase('reveal');
          await catalogReady;
          const card = $('f-reveal');
          card.replaceChildren();
          card.append(el('p', 'lbl', 'The secret bug was'), el('div', 'bid', e.bug), el('h3', '', NAMES[e.bug] || e.title));
          if (e.found && minimal) {
            card.append(
              el('span', 'stamp', 'FOUND BLIND'),
              el('p', '', `Found in case #${minimal.caseNo} of ${cases}, ${(minimal.ms / 1000).toFixed(1)}s, with no knowledge of which bug was planted.`),
              el('p', '', `Shrunk from ${found.ops.length} step${found.ops.length === 1 ? '' : 's'} to ${minimal.ops.length}, in ${minimal.shrinkTries} more live runs.`),
            );
            const site = CATALOG[e.bug]?.sites?.[0];
            const links = el('p');
            const replay = el('a', '', `Replay seed ${minimal.seed}`);
            replay.href = `#fuzz?seed=${minimal.seed}`;
            replay.addEventListener('click', (ev) => { ev.preventDefault(); runFuzz(minimal.seed); });
            links.append(replay);
            if (site?.line) {
              const a = el('a', '', `  ·  the bug's code on GitHub ↗`);
              a.href = `${REPO}${site.file}#L${site.line}`;
              a.target = '_blank';
              a.rel = 'noopener';
              links.append(a);
            }
            card.append(links);
          } else {
            $('f-outcome').hidden = false;
            card.append(el('p', '', 'This seed ran out of cases before the banks disagreed. Random search is like that: hunt again.'));
          }
          logLine('sys', [['', `reveal: ${e.bug} · ${e.title}`]]);
          refreshStats();
        } else if (e.type === 'error') {
          toast(e.error);
        }
      }
    })();
    try {
      await stream(`/fuzz${seed !== undefined ? `?seed=${seed}` : ''}`, (e) => {
        if (e.type === 'req') fFlow.add(e);
        else play.push(e);
      });
    } catch (err) {
      toast(err.status === 503 ? 'The arena is busy with other visitors. Try again in a few seconds.' : err.message);
    } finally {
      play.end();
      await show;
      fuzzBusy = false;
      btn.disabled = false;
      btn.classList.remove('running');
      btn.textContent = 'Plant another secret bug';
    }
  }
  $('f-run').addEventListener('click', () => runFuzz());
  $('f-copy').addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(lastCode);
      $('f-copy').textContent = 'Copied';
      setTimeout(() => ($('f-copy').textContent = 'Copy'), 1500);
    } catch {
      toast('Copy failed: select the code instead.');
    }
  });
  const seedMatch = location.hash.match(/seed=(\d+)/);
  if (seedMatch) setTimeout(() => runFuzz(Number(seedMatch[1])), 600);

  // ------------------------------------------------------------------ 03 · composer
  const planted = new Set();
  (function buildComposer() {
    const box = $('c-switches');
    for (const id of IDS) {
      const b = el('button', 'sw');
      b.type = 'button';
      b.setAttribute('aria-pressed', 'false');
      b.dataset.bug = id;
      b.append(el('span', 'tg'), el('span', 'id', id), el('span', '', NAMES[id]));
      b.addEventListener('click', () => toggle(id));
      box.append(b);
    }
    const lights = $('c-lights');
    for (const id of IDS) {
      const li = el('li', '', id);
      li.dataset.probe = id;
      lights.append(li);
    }
  })();
  function syncComposer() {
    for (const b of document.querySelectorAll('.sw')) b.setAttribute('aria-pressed', String(planted.has(b.dataset.bug)));
    $('c-profile').textContent = planted.size ? [...planted].sort().join(',') : 'off';
    $('c-run').disabled = !planted.size || composing;
  }
  function toggle(id) {
    if (planted.has(id)) planted.delete(id); else planted.add(id);
    syncComposer();
  }
  $('c-random').addEventListener('click', () => {
    planted.clear();
    const n = 2 + Math.floor(Math.random() * 4);
    while (planted.size < n) planted.add(IDS[Math.floor(Math.random() * IDS.length)]);
    syncComposer();
  });
  let composing = false;
  $('c-run').addEventListener('click', async () => {
    if (composing || !planted.size) return;
    composing = true;
    syncComposer();
    const bugs = [...planted].sort();
    const lights = [...document.querySelectorAll('#c-lights li')];
    lights.forEach((l) => (l.className = ''));
    lights[0].classList.add('run');
    $('c-result').textContent = `Booting BUG_PROFILE=${bugs.join(',')} 20 times…`;
    const hits = [];
    const masked = [];
    try {
      await stream(`/suite?bugs=${encodeURIComponent(bugs.join(','))}`, (e) => {
        if (e.type === 'cell') {
          const i = IDS.indexOf(e.probe);
          const on = bugs.includes(e.probe);
          lights[i].className = e.caught ? 'fire' : on ? 'miss' : 'quiet';
          lights[i].title = e.observed || '';
          lights[i + 1]?.classList.add('run');
          if (e.caught) hits.push(e.probe);
          if (!e.caught && on) masked.push(e.probe);
          if (e.caught) sky.streak('rgba(212,255,58,0.8)');
        } else if (e.type === 'error') throw new Error(e.error);
      });
      const r = $('c-result');
      r.replaceChildren();
      const stray = hits.filter((h) => !bugs.includes(h));
      r.append(el('b', '', `${bugs.length} planted, ${hits.length} alarm${hits.length === 1 ? '' : 's'}. ${hits.length ? 'Mutant killed.' : 'The mutant survived!'}`));
      if (masked.length) r.append(document.createTextNode(` ${masked.join(', ')} slipped past its own probe: another bug you planted is hiding it. That's why real suites test bugs one at a time, too.`));
      else r.append(document.createTextNode(' Every planted bug tripped its own probe.'));
      if (stray.length) r.append(document.createTextNode(` Bonus: ${stray.join(', ')} also fired, caught by a side effect.`));
      refreshStats();
    } catch (err) {
      $('c-result').textContent = err.status === 503 ? 'The arena is busy. Try again in a moment.' : err.message;
    } finally {
      lights.forEach((l) => l.classList.remove('run'));
      composing = false;
      syncComposer();
    }
  });
  syncComposer();

  // ------------------------------------------------------------------ hero buttons
  for (const b of document.querySelectorAll('[data-go]')) {
    b.addEventListener('click', () => {
      $(b.dataset.go).scrollIntoView({ behavior: REDUCED ? 'auto' : 'smooth' });
      setTimeout(() => (b.dataset.go === 'matrix' ? runMatrix() : runFuzz()), REDUCED ? 0 : 650);
    });
  }
})();
