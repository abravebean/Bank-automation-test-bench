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

  // ---------------------------------------------------------------- jump bar
  // All 5 ways are on one page. Old links used #simple, #live and #arcade tabs: send them
  // to the matching section. The jump bar marks the section you're looking at, and
  // "watch the bot think" starts by itself the first time it scrolls into view.
  const OLD = { simple: 'm-one', live: 'm-think', arcade: 'm-arcade' };
  const old = OLD[location.hash.slice(1)];
  if (old) {
    history.replaceState(null, '', `#${old}`);
    $(old).scrollIntoView();
  }
  const jumps = [...document.querySelectorAll('.jump a')];
  let thinkSeen = false;
  const spy = new IntersectionObserver((entries) => {
    for (const e of entries) {
      if (!e.isIntersecting) continue;
      jumps.forEach((a) => a.classList.toggle('on', a.getAttribute('href') === `#${e.target.id}`));
      if (e.target.id === 'm-think' && !thinkSeen) {
        thinkSeen = true;
        if (BUGS.length && !$('think-log').children.length) think('F01');
      }
    }
  }, { rootMargin: '-40% 0px -55% 0px' });
  document.querySelectorAll('.mode').forEach((s) => spy.observe(s));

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

  // ---------------------------------------------------------------- 4 · arcade
  const PALETTE = ['#f472b6', '#a78bfa', '#34d399', '#fbbf24', '#60a5fa', '#f87171', '#22d3ee', '#fb923c'];
  function sprite(id) {
    // A symmetric 8x8 pixel monster, the same for each bug every time.
    let h = [...id].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7);
    const rnd = () => ((h = (h * 1103515245 + 12345) >>> 0) >>> 16) / 65536;
    const color = PALETTE[h % PALETTE.length];
    const box = el('div', 'inv');
    box.dataset.bug = id;
    box.title = NAMES[id] || id;
    for (let y = 0; y < 8; y++) {
      const half = Array.from({ length: 4 }, (_, x) => (y === 3 && x === 2 ? false : y > 0 && y < 7 && rnd() > 0.45) || (x === 3 && y > 1 && y < 6));
      for (const on of [...half, ...half.reverse()]) {
        const px = el('i');
        if (on) px.style.background = color;
        box.append(px);
      }
    }
    box.append(el('span', '', id));
    return box;
  }
  function buildInvaders() {
    $('ar-grid').replaceChildren(...BUGS.map((b) => sprite(b.id)));
    $('ar-left').textContent = String(BUGS.length);
  }
  let playing = false;
  $('ar-go').addEventListener('click', async () => {
    if (playing) return;
    playing = true;
    buildInvaders();
    $('ar-go').disabled = true;
    $('ar-go').textContent = 'PLAYING…';
    let score = 0;
    let combo = 1;
    let left = BUGS.length;
    const show = () => {
      $('ar-score').textContent = String(score).padStart(6, '0');
      $('ar-combo').textContent = `x${combo}`;
      $('ar-left').textContent = String(left);
    };
    show();
    $('ar-say').textContent = 'Planting all 20 bugs in one bank…';
    const queue = [];
    try {
      await stream(`/suite?bugs=${BUGS.map((b) => b.id).join(',')}`, (e) => {
        if (e.type === 'cell') queue.push(e);
      });
      for (const e of queue) {
        const inv = document.querySelector(`.inv[data-bug="${e.probe}"]`);
        if (e.caught) {
          inv?.classList.add('dead');
          score += 100 * combo;
          combo = Math.min(combo + 1, 8);
          left--;
          $('ar-say').textContent = `KO! ${NAMES[e.probe] || e.probe}`;
        } else {
          inv?.classList.add('miss');
          combo = 1;
        }
        show();
        await sleep(260);
      }
      $('ar-say').textContent = left === 0 ? `PERFECT! All ${BUGS.length} bugs defeated by real tests. HIGH SCORE ${score}.` : `${BUGS.length - left} of ${BUGS.length} defeated.`;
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
  async function report(qs) {
    siteSay('Checking…');
    $('site-card').hidden = true;
    const res = await fetch(`${API}/report?${qs}`);
    const data = await res.json().catch(() => ({}));
    if (!res.ok) return siteSay(data.error || `The server answered ${res.status}`);
    siteSay('');
    renderCard(data);
  }
  $('site-form').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const url = $('site-url').value.trim();
    if (!url) return siteSay('Type your site first.');
    const res = await fetch(`${API}/report/token?url=${encodeURIComponent(url)}`);
    const data = await res.json().catch(() => ({}));
    if (!res.ok) return siteSay(data.error || 'That address did not work.');
    $('site-file').textContent = data.file;
    $('site-token').textContent = data.token;
    $('site-verify').hidden = false;
    siteSay('');
  });
  $('site-check').addEventListener('click', () => report(`url=${encodeURIComponent($('site-url').value.trim())}`));
  $('site-self').addEventListener('click', () => report('self=1'));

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
      if (thinkSeen && !$('think-log').children.length) think('F01');
    })
    .catch(() => siteSay('Could not load the bug list. Try reloading.'));
})();
