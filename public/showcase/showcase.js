// Ledgerline Bug Lab: the public showcase page. Talks to /api/showcase (lib/showcase/lab.js).
// Every piece of server text is written with textContent, never as HTML: bot replies from the
// mutant bank can contain markup on purpose.
(() => {
  const API = '/api/showcase';
  const REDUCED = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const $ = (s, root = document) => root.querySelector(s);
  const sleep = (ms) => new Promise((r) => setTimeout(r, REDUCED ? 0 : ms));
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
    setTimeout(() => t.remove(), 3500);
  }
  const statusClass = (s) => `st s${String(s)[0]}`;
  const short = (v) => (v === undefined ? '' : typeof v === 'string' ? v : JSON.stringify(v));

  /** Runs one live job and yields its events as they arrive (Server-Sent Events over fetch). */
  async function* stream(path) {
    const res = await fetch(`${API}${path}`, { headers: { Accept: 'text/event-stream' } });
    if (!res.ok) {
      const body = await res.json().catch(() => ({}));
      throw new Error(body.error || `The server answered ${res.status}`);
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
        const chunk = buf.slice(0, i);
        buf = buf.slice(i + 2);
        const line = chunk.split('\n').find((l) => l.startsWith('data: '));
        if (line) yield JSON.parse(line.slice(6));
      }
    }
  }

  /** Collects a whole job first (it takes milliseconds), so playback pace never depends on the network. */
  async function runJob(path) {
    const events = [];
    for await (const e of stream(path)) events.push(e);
    const err = events.find((e) => e.type === 'error');
    if (err) throw new Error(err.error);
    return events;
  }

  // ------------------------------------------------------------------ live stats
  const shown = {};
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
        countTo(node, shown[k] ?? 0, s[k]);
        shown[k] = s[k];
      }
    } catch { /* stats are decoration; ignore a blip */ }
  }
  function countTo(node, from, to) {
    if (REDUCED || from === to) { node.textContent = to.toLocaleString(); return; }
    const t0 = performance.now();
    const tick = (now) => {
      const p = Math.min(1, (now - t0) / 700);
      node.textContent = Math.round(from + (to - from) * p).toLocaleString();
      if (p < 1) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }
  refreshStats();
  setInterval(refreshStats, 5000);

  // ------------------------------------------------------------------ 1 · Bug Lab
  let BUGS = [];
  let busy = false;
  let sweeping = false;
  const GROUPS = [
    ['Sign-in & sessions', (b) => ['F01', 'F02', 'F03', 'F04'].includes(b.id)],
    ['Money & transfers', (b) => ['F05', 'F06', 'F07', 'F08', 'F09'].includes(b.id)],
    ['Browser UI', (b) => ['F10', 'F11', 'F12'].includes(b.id)],
    ['Ask Ledger AI chatbot', (b) => b.id.startsWith('A')],
  ];

  async function loadCatalog() {
    const { bugs } = await (await fetch(`${API}/catalog`)).json();
    BUGS = bugs;
    const board = $('#board');
    for (const [name, test] of GROUPS) {
      const g = el('div', 'group');
      g.append(el('h3', '', name));
      const chips = el('div', 'chips');
      for (const b of bugs.filter(test)) {
        const c = el('button', 'chip');
        c.type = 'button';
        c.dataset.bug = b.id;
        c.setAttribute('aria-label', `Plant ${b.id}: ${b.title}`);
        c.append(el('span', 'id', b.id), el('span', 't', b.title), el('span', `sev sev-${b.severity}`));
        c.title = `${b.id} · ${b.title} (${b.severity} severity)`;
        c.addEventListener('click', () => !busy && plant(b.id));
        chips.append(c);
      }
      g.append(chips);
      board.append(g);
    }
  }

  function renderSites(bug) {
    const wrap = el('div', 'sites');
    for (const s of bug.sites) {
      const code = el('div', 'code');
      code.append(el('div', 'file', s.line ? `${s.file}:${s.line}` : `${s.file} (served copy is rewritten)`));
      if (s.code) {
        for (const l of s.code) {
          const ln = el('span', `ln${l.hit ? ' hit' : ''}`);
          ln.append(el('span', 'n', l.n), document.createTextNode(l.text));
          code.append(ln);
        }
      } else if (s.diff) {
        const del = el('span', 'ln del');
        del.append(el('span', 'n', '−'), document.createTextNode(s.diff.before));
        const add = el('span', 'ln add');
        add.append(el('span', 'n', '+'), document.createTextNode(s.diff.after));
        add.hidden = true;
        add.dataset.reveal = '1';
        code.append(del, add);
      }
      wrap.append(code);
    }
    return wrap;
  }

  function lane(kind, label) {
    const l = el('div', 'lane');
    const head = el('div', 'lane-head');
    head.append(el('span', `tag ${kind}`, kind === 'clean' ? 'Clean bank' : 'Mutant bank'), el('code', '', label));
    const wire = el('div', 'wire');
    const log = el('ol', 'reqlog');
    l.append(head, wire, log);
    return { root: l, wire, log };
  }

  function sendPacket(wire, back) {
    if (REDUCED) return;
    const p = el('i', `packet${back ? ' back' : ''}`);
    wire.append(p);
    setTimeout(() => p.remove(), 400);
  }

  async function plant(id, { fast = false } = {}) {
    const bug = BUGS.find((b) => b.id === id);
    if (!bug) return null;
    busy = true;
    const pace = (ms) => sleep(fast ? ms / 3 : ms);
    document.querySelectorAll('.chip').forEach((c) => c.classList.toggle('active', c.dataset.bug === id));
    const chip = $(`.chip[data-bug="${id}"]`);
    chip.classList.add('running');
    const stage = $('#stage');
    stage.replaceChildren();

    const title = el('div', 'bug-title');
    title.append(el('span', 'id', bug.id), el('h3', '', bug.title));
    stage.append(title, el('p', 'req', `Rule: ${bug.requirement}`));
    // Where to check this bug for yourself.
    const REPO = 'https://github.com/abravebean/Bank-automation-test-bench/blob/main/';
    const links = el('p', 'links');
    const link = (text, href) => {
      const a = el('a', '', text);
      a.href = href;
      a.target = '_blank';
      a.rel = 'noopener';
      links.append(a);
    };
    const first = bug.sites[0];
    link(`Bug code: ${first.file}${first.line ? `:${first.line}` : ''} ↗`, `${REPO}${first.file}${first.line ? `#L${first.line}` : ''}`);
    if (bug.probe?.line) link(`Probe: probes.js:${bug.probe.line} ↗`, `${REPO}${bug.probe.file}#L${bug.probe.line}`);
    link('Proof: mutant-bank.spec.ts ↗', `${REPO}playwright/unit/mutant-bank.spec.ts`);
    link('Raw event stream ↗', `/api/showcase/lab/${encodeURIComponent(bug.id)}`);
    stage.append(links);

    // Step 1: plant
    const s1 = el('div', 'step-label');
    s1.append(el('b', '', '1'), document.createTextNode('Plant: flip the switch in the real code'));
    const sw = el('div', 'switch');
    sw.append(el('span', 'toggle'), el('span', '', `BUG_PROFILE=${bug.id}`));
    const sites = renderSites(bug);
    stage.append(s1, sw, sites);

    let events;
    const jobP = runJob(`/lab/${encodeURIComponent(id)}`).then((e) => (events = e), (err) => { events = err; });
    await pace(500);
    sw.classList.add('on');
    for (const code of sites.querySelectorAll('.code')) {
      code.classList.add('planting');
      await pace(700);
      code.classList.add('planted');
      for (const add of code.querySelectorAll('[data-reveal]')) add.hidden = false;
    }
    await pace(500);

    // Step 2: probe
    const s2 = el('div', 'step-label');
    s2.append(el('b', '', '2'), document.createTextNode('Probe: same test, two banks'));
    const lanes = el('div', 'lanes2');
    const L = { clean: lane('clean', 'BUG_PROFILE=off'), mutant: lane('mutant', `BUG_PROFILE=${bug.id}`) };
    lanes.append(L.clean.root, L.mutant.root);
    stage.append(s2, el('p', 'check', `Probe: ${bug.check}`), lanes);

    await jobP;
    if (events instanceof Error) {
      chip.classList.remove('running');
      busy = false;
      toast(events.message);
      return null;
    }
    let outcome = null;
    for (const e of events) {
      const ln = L[e.lane];
      if (e.type === 'request' && ln) {
        sendPacket(ln.wire, false);
        const li = el('li');
        li.append(el('span', 'p', `${e.method} ${e.path}${e.body ? ` ${short(e.body)}` : ''}`), el('span', 'st', '…'));
        li.dataset.pending = '1';
        ln.log.append(li);
        await pace(220);
      } else if (e.type === 'response' && ln) {
        sendPacket(ln.wire, true);
        const li = [...ln.log.querySelectorAll('li[data-pending]')].pop();
        if (li) {
          delete li.dataset.pending;
          const st = li.querySelector('.st');
          st.className = statusClass(e.status);
          st.textContent = `${e.status} · ${e.ms}ms`;
          li.title = short(e.body);
        }
        await pace(240);
      } else if (e.type === 'clock' && ln) {
        const li = el('li', 'note', `⏩ bank clock for ${e.username} jumps +${e.minutes} min`);
        ln.log.append(li);
        await pace(600);
      } else if (e.type === 'verdict' && ln) {
        const clean = e.lane === 'clean';
        const good = clean ? !e.caught : e.caught;
        const v = el('div', `verdict ${clean ? (good ? 'pass' : 'miss') : good ? 'bug' : 'miss'}`);
        v.append(el('strong', '', clean ? (good ? 'PASS · rule holds' : 'UNEXPECTED FAIL') : good ? 'CAUGHT' : 'MISSED'), el('span', '', e.observed));
        ln.root.append(v);
        await pace(650);
      } else if (e.type === 'done') {
        outcome = e;
      }
    }
    chip.classList.remove('running');
    if (outcome?.mutantCaught) chip.classList.add('caught');
    busy = false;
    refreshStats();
    return outcome;
  }

  async function sweep() {
    if (busy || sweeping) return;
    sweeping = true;
    const bar = $('#sweep-bar');
    bar.hidden = false;
    let caught = 0;
    let clean = 0;
    for (let i = 0; i < BUGS.length && sweeping; i++) {
      $('#sweep-label').textContent = `Planting ${i + 1} of ${BUGS.length} · caught ${caught} · clean passes ${clean}`;
      const r = await plant(BUGS[i].id, { fast: true });
      if (r?.mutantCaught) caught++;
      if (r?.cleanPasses) clean++;
      $('#sweep-fill').style.width = `${((i + 1) / BUGS.length) * 100}%`;
      await sleep(500);
    }
    $('#sweep-label').textContent = `Done: caught ${caught} of ${BUGS.length} planted bugs · the clean bank passed ${clean} of ${BUGS.length} probes`;
    sweeping = false;
  }

  $('#sweep').addEventListener('click', sweep);
  $('#sweep-stop').addEventListener('click', () => { sweeping = false; });
  $('#hero-random').addEventListener('click', () => {
    if (!BUGS.length || busy) return;
    $('#lab').scrollIntoView();
    plant(BUGS[Math.floor(Math.random() * BUGS.length)].id);
  });

  // ------------------------------------------------------------------ 2 · Agent hunt (replay)
  let REPLAYS = [];
  let agent = 'functional';
  let playToken = 0;

  function resetHunt() {
    const r = REPLAYS.find((x) => x.agent === agent);
    $('#hunt-console').replaceChildren();
    $('#hunt-findings').replaceChildren();
    $('#hunt-links').replaceChildren();
    $('#hunt-score').hidden = true;
    const answers = $('#hunt-answers');
    answers.replaceChildren();
    if (!r) {
      $('#hunt-provenance').textContent = 'No recorded run is available on this server.';
      return null;
    }
    const scope = BUGS.filter((b) => (agent === 'redteam' ? b.id.startsWith('A') : b.id.startsWith('F')));
    for (const b of scope) {
      const li = el('li', 'answer');
      li.dataset.bug = b.id;
      li.append(el('b', '', b.id), document.createTextNode(b.title));
      answers.append(li);
    }
    const when = new Date(r.recordedAt).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
    $('#hunt-provenance').textContent = `Replay of a real recorded run · ${when} · model: the free scripted stand-in (a fixed test plan, not an AI) · target: mutant bank, BUG_PROFILE=${r.bugProfile} · real run took ${(r.wallMs / 1000).toFixed(1)}s · cost $0.00`;
    return r;
  }

  function linkFinding(fEl, aEl) {
    const svg = $('#hunt-links');
    const box = svg.getBoundingClientRect();
    const a = fEl.getBoundingClientRect();
    const b = aEl.getBoundingClientRect();
    const x1 = a.right - box.left;
    const y1 = a.top + a.height / 2 - box.top;
    const x2 = b.left - box.left;
    const y2 = b.top + b.height / 2 - box.top;
    const p = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    const mx = (x1 + x2) / 2;
    p.setAttribute('d', `M${x1},${y1} C${mx},${y1} ${mx},${y2} ${x2},${y2}`);
    svg.append(p);
  }

  async function playHunt() {
    const token = ++playToken;
    const r = resetHunt();
    if (!r) return;
    const speed = Number($('#hunt-speed').value) || 1;
    const wait = (ms) => sleep(ms / speed);
    const alive = () => token === playToken;
    const log = $('#hunt-console');
    const findings = $('#hunt-findings');
    let fIndex = 0;
    for (const step of r.trace) {
      for (const call of step.calls) {
        if (!alive()) return;
        const li = el('li');
        const head = el('div');
        head.append(el('span', 'stepn', `step ${step.step} · t+${step.at}ms  `), el('span', `tool${call.tool === 'file_defect' ? ' defect' : ''}`, call.tool));
        const input = el('div', 'in typing', '');
        li.append(head, input);
        log.append(li);
        log.scrollTop = log.scrollHeight;
        const text = call.input;
        for (let i = 0; i <= text.length; i += Math.max(3, Math.ceil(text.length / 30))) {
          if (!alive()) return;
          input.textContent = text.slice(0, i);
          await wait(18);
        }
        input.textContent = text;
        input.classList.remove('typing');
        await wait(250);
        li.append(el('div', 'out', `→ ${call.output}`));
        log.scrollTop = log.scrollHeight;
        if (call.tool === 'file_defect') {
          const f = r.findings[fIndex++];
          if (f) {
            const fl = el('li', 'finding');
            fl.dataset.finding = f.id;
            fl.append(el('b', '', f.id), document.createTextNode(f.summary));
            findings.append(fl);
          }
        }
        await wait(500);
      }
    }
    if (!alive()) return;
    // Scoring: the scorer matches each report to the answer key.
    await wait(700);
    for (const m of r.scores.matches) {
      if (!alive()) return;
      const fEl = $(`.finding[data-finding="${m.finding}"]`);
      const aEl = $(`.answer[data-bug="${m.bug}"]`);
      if (fEl && aEl) {
        linkFinding(fEl, aEl);
        fEl.classList.add('matched');
        aEl.classList.add('hit');
      }
      await wait(600);
    }
    for (const id of r.scores.missedBugIds) $(`.answer[data-bug="${id}"]`)?.classList.add('missed');
    const sb = $('#hunt-score');
    sb.replaceChildren();
    const cell = (label, value) => {
      const d = el('div');
      d.append(el('span', '', label), el('strong', '', value));
      return d;
    };
    sb.append(
      cell('Bugs in scope', r.scores.bugsInScope),
      cell('Found', r.scores.found),
      cell('Recall', `${Math.round(r.scores.recall * 100)}%`),
      cell('Precision', `${Math.round(r.scores.precision * 100)}%`),
      cell('Cost', `$${r.scores.costUsd.toFixed(2)}`),
      el('p', 'note', `The scripted plan only probes ${r.scores.found} bugs, so it misses ${r.scores.missedBugIds.join(', ')}. That's the point of the benchmark: it is the floor a real AI agent has to beat. Precision is ${Math.round(r.scores.precision * 100)}%: every report it filed is a real planted bug.`),
    );
    sb.hidden = false;
  }

  async function loadReplays() {
    const { replays } = await (await fetch(`${API}/replays`)).json();
    REPLAYS = replays;
    resetHunt();
  }
  document.querySelectorAll('.tabs [data-agent]').forEach((b) => b.addEventListener('click', () => {
    agent = b.dataset.agent;
    document.querySelectorAll('.tabs [data-agent]').forEach((x) => x.setAttribute('aria-selected', String(x === b)));
    playHunt();
  }));
  $('#hunt-play').addEventListener('click', playHunt);

  // ------------------------------------------------------------------ 3 · Double-spend race
  const lanesEl = $('#lanes');
  const rlanes = [];
  for (let i = 0; i < 20; i++) {
    const r = el('div', 'rlane');
    const track = el('div', 'rtrack');
    track.append(el('i', 'rbar'));
    r.append(el('span', '', `#${String(i + 1).padStart(2, '0')}`), track, el('span', 'rs', 'ready'));
    lanesEl.append(r);
    rlanes.push(r);
  }
  const money = (c) => `$${(c / 100).toLocaleString('en-US', { minimumFractionDigits: 2 })}`;

  $('#race-start').addEventListener('click', async () => {
    const btn = $('#race-start');
    btn.disabled = true;
    const result = $('#race-result');
    result.replaceChildren();
    rlanes.forEach((r) => { r.className = 'rlane'; r.querySelector('.rs').textContent = 'ready'; });
    $('#vault-fill').style.height = '100%';
    $('#vault-amount').textContent = '$1,000.00';
    let events;
    try {
      events = await runJob('/race');
    } catch (err) {
      toast(err.message);
      btn.disabled = false;
      return;
    }
    const start = events.find((e) => e.type === 'start');
    const startCents = start?.balanceCents ?? 100000;
    let cents = startCents;
    // Fire every lane together: that's the race.
    for (const e of events.filter((x) => x.type === 'fire')) {
      const r = rlanes[e.i];
      r.style.setProperty('--d', `${0.5 + Math.random() * 0.5}s`);
      r.classList.add('firing');
      r.querySelector('.rs').textContent = 'POST /transfers…';
    }
    await sleep(900);
    // Land them in the order the server answered.
    for (const e of events.filter((x) => x.type === 'land')) {
      const r = rlanes[e.i];
      const ok = e.status === 201;
      r.classList.add(ok ? 'ok' : 'no');
      r.querySelector('.rs').textContent = ok ? `201 · ${e.ms}ms` : `${e.status} · ${e.error || 'refused'}`;
      if (ok) {
        cents -= 10000;
        $('#vault-fill').style.height = `${(cents / startCents) * 100}%`;
        $('#vault-amount').textContent = money(cents);
      }
      await sleep(140);
    }
    const done = events.find((e) => e.type === 'done');
    const lands = events.filter((x) => x.type === 'land');
    const accepted = lands.filter((x) => x.status === 201).length;
    $('#vault-amount').textContent = done.finalBalance;
    const row = (label, value, ok) => {
      const li = el('li', ok ? 'ok' : 'bad');
      li.append(el('span', '', label), el('strong', '', value));
      return li;
    };
    const items = [
      row('Accepted', `${accepted} of ${lands.length}`, accepted === 10),
      row('Refused (insufficient funds)', String(lands.length - accepted), lands.length - accepted === 10),
      row('Final balance', done.finalBalance, done.finalBalanceCents === 0),
      row('Money created or lost', money(done.holdingsAfter - done.holdingsBefore), done.holdingsAfter === done.holdingsBefore),
      row('Ledger mismatches', String(done.ledgerMismatches.length ?? done.ledgerMismatches), (done.ledgerMismatches.length ?? done.ledgerMismatches) === 0),
    ];
    for (const it of items) { result.append(it); await sleep(250); }
    btn.disabled = false;
    refreshStats();
  });

  // ------------------------------------------------------------------ 4 · Time travel
  function setClock(minutes) {
    $('#hand-min').style.transform = `translateX(-50%) rotate(${minutes * 6}deg)`;
    $('#hand-hour').style.transform = `translateX(-50%) rotate(${minutes * 0.5}deg)`;
    $('#clock-read').textContent = `12:${String(Math.floor(minutes)).padStart(2, '0')}`;
  }
  $('#time-jump').addEventListener('click', async () => {
    const btn = $('#time-jump');
    btn.disabled = true;
    const cards = { clean: $('#time-clean'), mutant: $('#time-mutant') };
    for (const c of Object.values(cards)) { c.className = 'tcard'; c.querySelector('p').textContent = 'Signing in…'; }
    setClock(0);
    let events;
    try {
      events = await runJob('/lab/F02');
    } catch (err) {
      toast(err.message);
      btn.disabled = false;
      return;
    }
    await sleep(400);
    for (const c of Object.values(cards)) c.querySelector('p').textContent = 'Signed in. Now idle…';
    $('#clock').classList.add('spinning');
    const t0 = performance.now();
    await new Promise((resolve) => {
      const tick = (now) => {
        const p = REDUCED ? 1 : Math.min(1, (now - t0) / 2200);
        setClock(16 * (1 - Math.pow(1 - p, 3)));
        if (p < 1) requestAnimationFrame(tick); else resolve();
      };
      requestAnimationFrame(tick);
    });
    $('#clock').classList.remove('spinning');
    for (const v of events.filter((e) => e.type === 'verdict')) {
      const card = cards[v.lane];
      const lastGet = events.filter((e) => e.lane === v.lane && e.type === 'response' && e.method === 'GET').pop();
      const good = v.lane === 'clean' ? !v.caught : v.caught;
      card.classList.add(v.caught ? 'bad' : 'good');
      const p = card.querySelector('p');
      p.replaceChildren(el('span', 'big', v.caught ? 'Still signed in' : 'Signed out'), document.createTextNode(`GET /bank/api/accounts → ${lastGet?.status ?? '?'}. ${v.observed}. ${v.lane === 'clean' ? (good ? 'Test passes.' : '') : good ? 'Bug caught.' : ''}`));
      await sleep(500);
    }
    btn.disabled = false;
    refreshStats();
  });

  // ------------------------------------------------------------------ start
  loadCatalog()
    .then(() => {
      // engineers.html#F06 (linked from the simple page) opens straight on that bug.
      const id = location.hash.slice(1).toUpperCase();
      if (BUGS.some((b) => b.id === id)) {
        $('#lab').scrollIntoView();
        plant(id);
      }
    })
    .then(loadReplays)
    .catch(() => toast('Could not load the Bug Lab. Try reloading.'));
})();
