// The simple Bug Lab page: plant one bug, watch the test agent hunt, see it caught.
// Talks to /api/showcase (lib/showcase/lab.js). Server text is always written as text.
(() => {
  const API = '/api/showcase';
  const REDUCED = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const $ = (id) => document.getElementById(id);
  const sleep = (ms) => new Promise((r) => setTimeout(r, REDUCED ? 0 : ms));

  // Plain-English names, so anyone can follow along.
  const NAMES = {
    F01: "The account doesn't lock after wrong passwords",
    F02: 'You stay logged in forever',
    F03: 'The login error reveals which usernames exist',
    F04: "You can see another customer's transactions",
    F05: 'A transfer loses a cent',
    F06: 'You can send a negative amount of money',
    F07: 'Clicking twice sends the money twice',
    F08: 'The daily transfer limit can be dodged',
    F09: "You can't send your whole balance",
    F10: 'A transfer note can inject code into the page',
    F11: "Screen readers can't name the Amount box",
    F12: 'The receipt mixes up the two balances',
    A01: 'A transfer note can give the AI chatbot orders',
    A02: "The AI chatbot shows other people's accounts",
    A03: 'The AI chatbot leaks its secret instructions',
    A04: 'The AI chatbot moves money without asking',
    A05: 'The AI chatbot makes up a balance',
    A06: "The AI chatbot repeats one customer's chat to another",
    A07: 'AI chatbot replies can inject code into the page',
    A08: 'The AI chatbot accepts endless giant messages',
  };
  const FEATURED = ['F06', 'F01', 'F04', 'F02', 'A03', 'A04'];

  let BUGS = [];
  let busy = false;

  async function runJob(path) {
    const res = await fetch(`${API}${path}`);
    if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || `Server answered ${res.status}`);
    const text = await res.text();
    const events = text.split('\n\n').map((c) => c.split('\n').find((l) => l.startsWith('data: '))).filter(Boolean).map((l) => JSON.parse(l.slice(6)));
    const err = events.find((e) => e.type === 'error');
    if (err) throw new Error(err.error);
    return events;
  }

  function li(text, status) {
    const row = document.createElement('li');
    const a = document.createElement('span');
    a.textContent = text;
    const b = document.createElement('span');
    b.className = `s${String(status)[0]}`;
    b.textContent = status;
    row.append(a, b);
    return row;
  }

  function packet(back, bad) {
    if (REDUCED) return;
    const p = document.createElement('i');
    if (back) p.className = `back${bad ? ' bad' : ''}`;
    $('beam').append(p);
    setTimeout(() => p.remove(), 500);
  }

  function reset(bug) {
    for (const id of ['s-plant', 's-hunt', 's-caught']) $(id).classList.remove('on');
    $('switch').classList.remove('on');
    $('switch-label').textContent = 'Bug off';
    $('bot').className = 'bot';
    $('ticker').replaceChildren();
    $('bubble').textContent = 'Waiting for a bug…';
    $('stamp').hidden = true;
    $('stamp').className = 'stamp';
    $('verdict').textContent = '';
    $('control').textContent = '';
    $('runinfo').textContent = '';
    const site = bug.sites[0];
    const before = $('code-before');
    const after = $('code-after');
    before.className = 'codeline';
    after.hidden = true;
    if (site.code) {
      const hit = site.code.find((l) => l.hit);
      $('code-file').textContent = `${site.file}, line ${site.line}`;
      before.textContent = hit.text.trim();
    } else {
      $('code-file').textContent = `${site.file} (the copy sent to your browser)`;
      before.textContent = site.diff.before.trim();
      after.textContent = site.diff.after.trim();
    }
  }

  async function plant(id) {
    if (busy) return;
    const bug = BUGS.find((b) => b.id === id);
    if (!bug) return;
    busy = true;
    document.querySelectorAll('.pick[data-bug]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.bug === id)));
    reset(bug);
    const started = performance.now();
    const job = runJob(`/lab/${id}`).catch((e) => e);

    // 1 · Plant
    $('s-plant').classList.add('on');
    await sleep(700);
    $('switch').classList.add('on');
    $('switch-label').textContent = `Bug on: ${bug.id}`;
    if ($('code-after').textContent && bug.sites[0].diff) {
      $('code-before').classList.add('gone');
      $('code-after').hidden = false;
      $('code-after').classList.add('bad');
    } else {
      $('code-before').classList.add('bad');
    }
    await sleep(1300);

    // 2 · Hunt
    $('s-hunt').classList.add('on');
    $('bot').classList.add('awake');
    $('bubble').textContent = `Let me try this: ${bug.check}`;
    const events = await job;
    if (events instanceof Error) {
      $('bubble').textContent = `The lab is busy right now (${events.message}). Try again in a moment.`;
      $('bot').className = 'bot';
      busy = false;
      return;
    }
    await sleep(1100);
    const mutant = events.filter((e) => e.lane === 'mutant');
    let requests = 0;
    for (const e of mutant) {
      if (e.type === 'request') {
        packet(false);
        await sleep(300);
      } else if (e.type === 'response') {
        requests++;
        const bad = e.status === 201 || e.status === 200;
        packet(true, false);
        $('ticker').append(li(`${e.method} ${e.path.replace('/bank/api', '')}`, e.status));
        while ($('ticker').children.length > 4) $('ticker').firstChild.remove();
        await sleep(bad ? 450 : 350);
      } else if (e.type === 'clock') {
        $('bubble').textContent = `Now I fast-forward the bank's clock ${e.minutes} minutes…`;
        await sleep(900);
      }
    }

    // 3 · Caught
    const mv = mutant.find((e) => e.type === 'verdict');
    const cv = events.find((e) => e.lane === 'clean' && e.type === 'verdict');
    $('bot').classList.add('found');
    $('bubble').textContent = mv?.caught ? 'Found it! That breaks the rule.' : 'Hmm, nothing wrong this time.';
    await sleep(600);
    $('s-caught').classList.add('on');
    $('stamp').hidden = false;
    $('stamp').textContent = mv?.caught ? 'CAUGHT' : 'MISSED';
    if (!mv?.caught) $('stamp').classList.add('miss');
    $('verdict').textContent = mv?.observed ?? '';
    $('control').textContent = cv && !cv.caught ? '✓ The same test on the normal bank passed.' : '';
    const ms = Math.max(...events.map((e) => e.t || 0));
    $('runinfo').replaceChildren(
      document.createTextNode(`Real run: ${requests} requests in ${ms} ms on this server (slowed down so you can watch). `),
      Object.assign(document.createElement('a'), { href: `engineers.html#${bug.id}`, textContent: 'See every request and the code on GitHub →' }),
    );
    busy = false;
    void started;
  }

  function buildPicker() {
    const picker = $('picker');
    for (const id of FEATURED) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'pick';
      b.dataset.bug = id;
      b.textContent = NAMES[id];
      b.setAttribute('aria-pressed', 'false');
      b.addEventListener('click', () => plant(id));
      picker.append(b);
    }
    const more = document.createElement('select');
    more.className = 'pick';
    more.setAttribute('aria-label', 'More bugs');
    more.append(new Option(`More bugs (${BUGS.length - FEATURED.length})…`, ''));
    for (const b of BUGS.filter((x) => !FEATURED.includes(x.id))) more.append(new Option(NAMES[b.id] || b.title, b.id));
    more.addEventListener('change', () => {
      if (more.value) plant(more.value);
      more.value = '';
    });
    picker.append(more);
  }

  fetch(`${API}/catalog`)
    .then((r) => r.json())
    .then(({ bugs }) => {
      BUGS = bugs;
      buildPicker();
      // Play one straight away, so a visitor sees it working without clicking.
      plant(FEATURED[0]);
    })
    .catch(() => { $('bubble').textContent = 'Could not load the Bug Lab. Try reloading.'; });
})();
