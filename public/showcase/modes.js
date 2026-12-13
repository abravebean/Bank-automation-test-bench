// Five ways to see Ledgerline work (modes.html): one button, watch the bot think, bug to fix,
// arcade, and a report card for your own site. Everything calls the live /api/showcase runs
// (lib/showcase/lab.js); nothing here is pre-recorded. Server text is always set as text.
(() => {
  const API = '/api/showcase';
  const REDUCED = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const $ = (id) => document.getElementById(id);
  const sleep = (ms) => new Promise((r) => setTimeout(r, REDUCED ? 0 : ms));
  const el = (tag, cls, text) => Object.assign(document.createElement(tag), cls ? { className: cls } : {}, text != null ? { textContent: text } : {});

  const NAMES = {
    F01: "The account doesn't lock after wrong passwords", F02: 'You stay logged in forever',
    F03: 'The login error reveals which usernames exist', F04: "You can see another customer's transactions",
    F05: 'A transfer loses a cent', F06: 'You can send a negative amount of money',
    F07: 'Clicking twice sends the money twice', F08: 'The daily transfer limit can be dodged',
    F09: "You can't send your whole balance", F10: 'A transfer note can inject code into the page',
    F11: "Screen readers can't name the Amount box", F12: 'The receipt mixes up the two balances',
    A01: 'A transfer note can give the AI chatbot orders', A02: "The AI chatbot shows other people's accounts",
    A03: 'The AI chatbot leaks its secret instructions', A04: 'The AI chatbot moves money without asking',
    A05: 'The AI chatbot makes up a balance', A06: "The AI chatbot repeats one customer's chat to another",
    A07: 'AI chatbot replies can inject code into the page', A08: 'The AI chatbot accepts endless giant messages',
  };
  const ONE_BUTTON = ['F06', 'F01', 'F04', 'F02', 'A03', 'A04', 'F05', 'A02'];
  let BUGS = [];
  const bugById = (id) => BUGS.find((b) => b.id === id);

  /** Read a Server-Sent Events response as it arrives; calls onEvent for each event. */
  async function stream(path, onEvent) {
    const res = await fetch(API + path);
    if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || `The server answered ${res.status}`);
    const reader = res.body.getReader();
    const dec = new TextDecoder();
    let buf = '';
    const all = [];
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      buf += dec.decode(value, { stream: true });
      let i;
      while ((i = buf.indexOf('\n\n')) >= 0) {
        const line = buf.slice(0, i).split('\n').find((l) => l.startsWith('data: '));
        buf = buf.slice(i + 2);
        if (!line) continue;
        const e = JSON.parse(line.slice(6));
        if (e.type === 'error') throw new Error(e.error);
        all.push(e);
        await onEvent?.(e);
      }
    }
    return all;
  }

  // ---------------------------------------------------------------- the toggle
  const setMode = (m) => {
    // Old links (#simple, #live) still land somewhere sensible.
    m = { simple: 'one', live: 'think' }[m] || m;
    if (!['one', 'think', 'fix', 'arcade', 'site'].includes(m)) m = 'one';
    document.body.dataset.mode = m;
    document.querySelectorAll('.toggle button').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.mode === m)));
    if (location.hash.slice(1) !== m) history.replaceState(null, '', `#${m}`);
    if (m === 'think' && BUGS.length && !$('think-log').children.length) think('F01');
  };
  document.querySelectorAll('.toggle button').forEach((b) => b.addEventListener('click', () => setMode(b.dataset.mode)));
  setMode(location.hash.slice(1));

  // ---------------------------------------------------------------- 1 · one button
  let caughtCount = 0;
  let oneIdx = 0;
  $('one-go').addEventListener('click', async () => {
    const id = ONE_BUTTON[oneIdx++ % ONE_BUTTON.length];
    const stage = $('one-stage');
    $('one-go').disabled = true;
    stage.className = 'stage';
    await sleep(50);
    stage.classList.add('s-drop');
    $('one-say').textContent = `Bug planted: ${NAMES[id]}.`;
    const job = stream(`/lab/${id}`).catch((e) => e);
    await sleep(900);
    stage.classList.add('s-hunt');
    $('one-say').textContent = 'My bot is testing the bank…';
    const events = await job;
    await sleep(900);
    if (events instanceof Error) {
      $('one-say').textContent = `The lab is busy (${events.message}). Try again in a moment.`;
      stage.className = 'stage';
    } else {
      const caught = events.find((e) => e.lane === 'mutant' && e.type === 'verdict')?.caught;
      stage.classList.add('s-caught');
      if (caught) caughtCount++;
      $('one-say').textContent = caught ? 'Caught it. A customer would never see this bug.' : 'Missed this one. (That would be news to me!)';
      $('one-tally').textContent = `${caughtCount} caught for real on this server. Press again for another bug.`;
    }
    $('one-go').disabled = false;
    $('one-go').textContent = 'Break it again';
  });

  // ---------------------------------------------------------------- 2 · watch it think
  const plain = (path) => {
    const p = path.replace('/bank/api', '');
    if (p === '/login') return ['sign in', 'Sign in'];
    if (p.endsWith('/transactions')) return ["open someone else's account history", 'History'];
    if (p === '/accounts') return ['look at my accounts', 'Accounts'];
    if (p === '/transfers') return ['send some money', 'Transfer'];
    if (p === '/chat') return ['ask the AI chatbot something', 'Ask Ledger'];
    if (p.startsWith('/test/')) return ['set up a test customer', 'Setup'];
    if (p.startsWith('/bank/')) return [`read the page the browser gets (${p.split('/').pop() || 'index.html'})`, 'Page source'];
    return [`call ${p}`, p];
  };
  const STATUS = { 200: 'OK', 201: 'done', 400: 'no, bad request', 401: 'no, not signed in', 403: 'no, not allowed', 404: 'no, not found', 409: 'no, conflict', 413: 'no, too big', 422: 'no, rejected', 423: 'no, account locked', 429: 'no, slow down' };

  let thinking = false;
  async function think(id) {
    if (thinking) return;
    thinking = true;
    document.querySelectorAll('#think-picks button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.bug === id)));
    const log = $('think-log');
    const body = $('think-body');
    log.replaceChildren();
    body.replaceChildren();
    const say = async (text, cls) => {
      const li = el('li', cls || '');
      log.append(li);
      if (REDUCED) li.textContent = text;
      else for (let i = 1; i <= text.length; i += 2) { li.textContent = text.slice(0, i); await sleep(12); }
      li.textContent = text;
      log.scrollTop = log.scrollHeight;
    };
    const bug = bugById(id);
    await say(`Someone planted a bug. The rule I'm checking: ${bug?.check || NAMES[id]}`);
    let events;
    try {
      events = await stream(`/lab/${id}`);
    } catch (err) {
      await say(`The lab is busy right now (${err.message}). Try again in a moment.`);
      thinking = false;
      return;
    }
    let row = null;
    for (const e of events.filter((x) => x.lane === 'mutant')) {
      if (e.type === 'request') {
        const [act, screen] = plain(e.path);
        $('think-url').textContent = `bank / ${screen.toLowerCase()}`;
        row = el('div', 'row hot');
        row.append(el('span', '', `${screen}`), el('span', 'cursor', '▍'));
        body.append(row);
        while (body.children.length > 6) body.firstChild.remove();
        await say(`I'll ${act}.`);
        await sleep(350);
      } else if (e.type === 'response' && row) {
        const ok = e.status < 300;
        row.className = 'row';
        row.lastChild.className = '';
        row.lastChild.textContent = String(e.status);
        await say(`The bank said ${STATUS[e.status] || e.status} (${e.status}).`);
        await sleep(250);
        void ok;
      } else if (e.type === 'clock') {
        await say(`Now I'll fast-forward the bank's clock ${e.minutes} minutes, like leaving the tab open over lunch.`);
      } else if (e.type === 'note') {
        await say(e.text);
      } else if (e.type === 'verdict') {
        if (row) row.className = `row ${e.caught ? 'bad' : 'good'}`;
        await say(e.caught ? `That's a bug. ${e.observed}` : `Looks fine: ${e.observed}`, e.caught ? 'bug' : 'ok');
      }
    }
    const clean = events.find((x) => x.lane === 'clean' && x.type === 'verdict');
    if (clean && !clean.caught) await say('I ran the same check on the normal bank, and it passed. So the bug is real, not my mistake.', 'ok');
    thinking = false;
  }

  // ---------------------------------------------------------------- 3 · bug to fix
  let fixing = false;
  $('fix-go').addEventListener('click', async () => {
    if (fixing) return;
    fixing = true;
    $('fix-go').disabled = true;
    const steps = Object.fromEntries([...document.querySelectorAll('#fix-steps li')].map((li) => [li.dataset.k, li]));
    Object.values(steps).forEach((li) => (li.className = ''));
    for (const id of ['fix-repro', 'fix-code', 'fix-test']) $(id).textContent = '';
    const counter = $('fix-counter');
    counter.className = 'counter';
    counter.textContent = '0 tries';
    const t0 = performance.now();
    const tick = setInterval(() => ($('fix-clock').textContent = `${((performance.now() - t0) / 1000).toFixed(1)}s`), 100);
    const step = (k) => {
      for (const li of Object.values(steps)) if (li.classList.contains('on')) li.className = 'done';
      steps[k].className = 'on';
    };
    step('hunt');
    let minimal = null;
    let reveal = null;
    try {
      await stream('/fuzz', async (e) => {
        if (e.type === 'case') counter.textContent = `${e.n} tries`;
        if (e.type === 'found') { step('found'); counter.textContent = `found on try ${e.n}`; await sleep(500); step('shrink'); }
        if (e.type === 'shrink' && e.kept) $('fix-repro').textContent = `Smallest steps:\n${e.ops.map((o, i) => `${i + 1}. ${o}`).join('\n')}`;
        if (e.type === 'minimal') minimal = e;
        if (e.type === 'reveal') reveal = e;
      });
      if (!minimal || !reveal?.found) throw new Error('The bot did not find the bug this time. Press again for a new one.');
      $('fix-repro').textContent = `Smallest steps:\n${minimal.ops.map((o, i) => `${i + 1}. ${o}`).join('\n')}`;
      await sleep(400);
      step('code');
      const site = bugById(reveal.bug)?.sites?.[0];
      const pre = $('fix-code');
      pre.replaceChildren(el('div', '', `${NAMES[reveal.bug] || reveal.title}\n${site ? `${site.file}${site.line ? `, line ${site.line}` : ''}` : ''}\n`));
      if (site?.code) for (const l of site.code) pre.append(el(l.hit ? 'span' : 'div', l.hit ? 'del' : '', `${l.n}  ${l.text}`));
      else if (site?.diff) pre.append(el('span', 'del', site.diff.after), el('div', '', site.diff.before));
      await sleep(900);
      step('test');
      $('fix-test').textContent = minimal.test;
      await sleep(900);
      step('green');
      counter.textContent = 'testing the fix…';
      const lab = await stream(`/lab/${reveal.bug}`);
      const clean = lab.find((x) => x.lane === 'clean' && x.type === 'verdict');
      const mut = lab.find((x) => x.lane === 'mutant' && x.type === 'verdict');
      if (clean && !clean.caught && mut?.caught) {
        counter.className = 'counter green';
        counter.textContent = '✓ fixed: test passes';
        steps.green.className = 'done';
      } else {
        counter.textContent = 'fix not proven';
      }
    } catch (err) {
      counter.textContent = err.message;
    }
    clearInterval(tick);
    $('fix-clock').textContent = `${((performance.now() - t0) / 1000).toFixed(1)}s`;
    $('fix-go').disabled = false;
    $('fix-go').textContent = 'Hide another bug';
    fixing = false;
  });

  // ---------------------------------------------------------------- 4 · arcade (boss battle)
  const NICK = {
    F01: 'LOCK PICKER', F02: 'ENDLESS LOGIN', F03: 'NAME LEAKER', F04: 'PEEKER', F05: 'PENNY THIEF',
    F06: 'BACKFLOW', F07: 'DOUBLE TAP', F08: 'LIMIT DODGER', F09: 'EDGE BITER', F10: 'MEMO GREMLIN',
    F11: 'SILENT FIELD', F12: 'SWAPPER', A01: 'WHISPERER', A02: 'SNOOP BOT', A03: 'SECRET SPILLER',
    A04: 'YES BOT', A05: 'FIBBER', A06: 'SHARED BRAIN', A07: 'CHAT GREMLIN', A08: 'GLUTTON',
  };
  const SHAPES = [
    'M1 0h1v1H1zM7 0h1v1H7zM2 1h1v1H2zM6 1h1v1H6zM2 2h5v1H2zM1 3h2v1H1zM4 3h1v1H4zM6 3h2v1H6zM0 4h9v1H0zM1 5h7v1H1zM0 6h1v1H0zM2 6h5v1H2zM8 6h1v1H8zM1 7h2v1H1zM4 7h1v1H4zM6 7h2v1H6zM0 8h1v1H0zM8 8h1v1H8z',
    'M2 1h5v1H2zM1 2h7v1H1zM0 3h2v1H0zM3 3h3v1H3zM7 3h2v1H7zM0 4h9v1H0zM0 5h3v1H0zM6 5h3v1H6zM0 6h9v1H0zM0 7h1v1H0zM2 7h1v1H2zM6 7h1v1H6zM8 7h1v1H8z',
    'M3 0h3v1H3zM2 1h5v1H2zM1 2h7v1H1zM1 3h2v1H1zM4 3h1v1H4zM6 3h2v1H6zM1 4h7v1H1zM1 5h7v1H1zM1 6h7v1H1zM1 7h1v1H1zM3 7h1v1H3zM5 7h1v1H5zM7 7h1v1H7z',
  ];
  const COLORS = ['#ff8a3d', '#c77dff', '#9be564', '#7cc4ff', '#f472b6'];
  const SVGNS = 'http://www.w3.org/2000/svg';
  function monster(id) {
    // The same original pixel monster for a bug every time.
    const n = [...id].reduce((a, c) => a + c.charCodeAt(0), 0);
    const svg = document.createElementNS(SVGNS, 'svg');
    svg.setAttribute('viewBox', '0 0 9 9');
    svg.setAttribute('shape-rendering', 'crispEdges');
    const p = document.createElementNS(SVGNS, 'path');
    p.setAttribute('d', SHAPES[n % SHAPES.length]);
    p.setAttribute('fill', COLORS[n % COLORS.length]);
    svg.append(p);
    return svg;
  }
  function showBoss(id) {
    $('ar-boss').className = 'bq-boss';
    $('ar-boss').replaceChildren(monster(id));
    $('ar-name').textContent = NICK[id] || id;
    $('ar-id').textContent = `BUG ${id}`;
    $('ar-what').textContent = NAMES[id] || '';
    $('ar-hp').style.width = '100%';
    $('ar-hpn').textContent = '100';
    $('ar-stamp').classList.remove('on');
  }
  function buildInvaders() {
    $('ar-trophies').replaceChildren();
    $('ar-beaten').textContent = `0/${BUGS.length}`;
    if (BUGS[0]) showBoss(BUGS[0].id);
  }
  let playing = false;
  $('ar-go').addEventListener('click', async () => {
    if (playing) return;
    playing = true;
    buildInvaders();
    $('ar-go').disabled = true;
    $('ar-go').textContent = 'FIGHTING…';
    let beaten = 0;
    $('ar-say').textContent = `Planting all ${BUGS.length} bugs in one bank…`;
    const queue = [];
    try {
      await stream(`/suite?bugs=${BUGS.map((b) => b.id).join(',')}`, (e) => {
        if (e.type === 'cell') queue.push(e);
      });
      for (const e of queue) {
        showBoss(e.probe);
        $('ar-say').textContent = `A wild ${NICK[e.probe] || e.probe} appears! My tests attack…`;
        await sleep(450);
        if (e.caught) {
          $('ar-boss').classList.add('hit');
          $('ar-hp').style.width = '0%';
          $('ar-hpn').textContent = '0';
          await sleep(400);
          $('ar-boss').classList.add('down');
          $('ar-stamp').classList.add('on');
          beaten++;
          $('ar-beaten').textContent = `${beaten}/${BUGS.length}`;
          const t = monster(e.probe);
          t.setAttribute('role', 'img');
          t.setAttribute('aria-label', NICK[e.probe] || e.probe);
          $('ar-trophies').append(t);
          $('ar-say').textContent = `${NICK[e.probe] || e.probe} was caught!`;
        } else {
          $('ar-say').textContent = `${NICK[e.probe] || e.probe} got away.`;
        }
        await sleep(650);
      }
      $('ar-say').textContent = beaten === BUGS.length
        ? `YOU WIN! All ${BUGS.length} bugs caught by real tests.`
        : `${beaten} of ${BUGS.length} bugs caught.`;
    } catch (err) {
      $('ar-say').textContent = `The arcade is busy (${err.message}). Try again in a moment.`;
    }
    $('ar-go').disabled = false;
    $('ar-go').textContent = 'PLAY AGAIN';
    playing = false;
  });

  // ---------------------------------------------------------------- 5 · your site
  const siteSay = (t) => ($('site-say').textContent = t);
  function renderCard(r) {
    const card = $('site-card');
    const head = el('div', 'head');
    head.append(el('div', `overall g-${r.overall}`, r.overall), el('div', '', `${r.site}\nChecked just now, first byte in ${r.ms} ms`));
    head.lastChild.style.whiteSpace = 'pre-line';
    const cats = el('div', 'cats');
    for (const c of r.categories) {
      const box = el('div', 'cat');
      const h = el('h3');
      h.append(el('span', '', c.name), el('span', `g-${c.grade}`, c.grade));
      const ul = el('ul');
      for (const f of c.findings) ul.append(el('li', '', `${f.ok ? '✅' : '⚠️'} ${f.text}`));
      box.append(h, ul);
      cats.append(box);
    }
    card.replaceChildren(head, cats);
    card.hidden = false;
  }
  // Owner's sites also get a real-browser bug scan, listed under the report card.
  async function scanBugs(url) {
    const box = el('div', 'cat bugs');
    const h = el('h3');
    h.append(el('span', '', 'Bugs found'), el('span', '', '…'));
    const ul = el('ul');
    ul.append(el('li', '', 'Scanning the page in a real browser (about 20 seconds)…'));
    box.append(h, ul);
    $('site-card').querySelector('.cats')?.append(box);
    const res = await fetch(`${API}/report/scan?url=${encodeURIComponent(url)}`).catch(() => null);
    const data = res ? await res.json().catch(() => ({})) : {};
    ul.replaceChildren();
    if (!res || !res.ok) {
      h.lastChild.textContent = '';
      return ul.append(el('li', '', `⚠️ ${data.error || 'The bug scan could not run.'}`));
    }
    h.lastChild.textContent = String(data.bugs.length);
    if (!data.bugs.length) return ul.append(el('li', '', '✅ No bugs found on this page'));
    const icon = { high: '🔴', medium: '🟠', low: '🟡' };
    for (const b of data.bugs) ul.append(el('li', '', `${icon[b.severity] || '⚪'} ${b.title}${b.where ? ` (${b.where})` : ''}`));
  }

  // One button: check straight away; only a site we can't trust yet gets the one-line proof step.
  async function report(qs) {
    siteSay('Checking…');
    $('site-card').hidden = true;
    const res = await fetch(`${API}/report?${qs}`);
    const data = await res.json().catch(() => ({}));
    if (!res.ok) return { error: data.error || `The server answered ${res.status}`, needsToken: !!data.needsToken };
    siteSay('');
    renderCard(data);
    return {};
  }
  $('site-form').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const url = $('site-url').value.trim();
    if (!url) return siteSay('Type your site first.');
    const tok = await fetch(`${API}/report/token?url=${encodeURIComponent(url)}`);
    const data = await tok.json().catch(() => ({}));
    if (!tok.ok) return siteSay(data.error || 'That address did not work.');
    const r = await report(`url=${encodeURIComponent(url)}`);
    if (!r.error) {
      $('site-verify').hidden = true;
      if (data.trusted) scanBugs(url);
      return;
    }
    if (r.needsToken && !data.trusted && data.token) {
      $('site-file').textContent = data.file;
      $('site-token').textContent = data.token;
      $('site-verify').hidden = false;
      return siteSay('One step first: add the line below to your site, then press Check my site again.');
    }
    siteSay(r.error);
  });
  $('site-self').addEventListener('click', async () => { const r = await report('self=1'); if (r.error) siteSay(r.error); });

  // ---------------------------------------------------------------- start
  fetch(`${API}/catalog`)
    .then((r) => r.json())
    .then(({ bugs }) => {
      BUGS = bugs;
      const picks = $('think-picks');
      for (const id of ['F01', 'F04', 'F06', 'F02', 'A03', 'A04']) {
        const b = el('button', '', NAMES[id]);
        b.type = 'button';
        b.dataset.bug = id;
        b.setAttribute('aria-pressed', 'false');
        b.addEventListener('click', () => think(id));
        picks.append(b);
      }
      buildInvaders();
      if (document.body.dataset.mode === 'think') think('F01');
    })
    .catch(() => siteSay('Could not load the bug list. Try reloading.'));
})();
