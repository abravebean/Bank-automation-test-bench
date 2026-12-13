// Landing page: hero animation plus two live buttons that run real tests on this server.
(() => {
  const API = '/api/showcase';
  const $ = (id) => document.getElementById(id);
  const REDUCED = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  // Plain names for the 20 bugs (fallback if the catalog can't load).
  let bugs = Array.from({ length: 20 }, (_, i) => ({ id: i < 12 ? `F${String(i + 1).padStart(2, '0')}` : `A0${i - 11}`, title: 'a hidden bug' }));

  async function runJob(path) {
    const res = await fetch(API + path);
    if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || `Server answered ${res.status}`);
    const text = await res.text();
    const events = text.split('\n\n').map((c) => c.split('\n').find((l) => l.startsWith('data: '))).filter(Boolean).map((l) => JSON.parse(l.slice(6)));
    const err = events.find((e) => e.type === 'error');
    if (err) throw new Error(err.error);
    return events;
  }

  // ---- Hero: the radar sweeps to each of the bank's 20 bugs, it lights up, then gets caught.
  const grid = $('windows');
  const robot = $('robot');
  const angles = [];
  const tiles = bugs.map((_, i) => {
    const w = document.createElement('div');
    w.className = 'blip';
    const a = (i * 137.5) % 360; // spread blips around the dial
    const r = 16 + ((i * 7) % 5) * 7; // % of dial size from the centre
    const rad = ((a - 90) * Math.PI) / 180;
    w.style.left = `${50 + r * Math.cos(rad)}%`;
    w.style.top = `${50 + r * Math.sin(rad)}%`;
    angles.push(a);
    grid.append(w);
    return w;
  });
  let turn = 0;
  let paused = false;

  function aim(i) {
    // Always sweep clockwise to the blip's angle.
    const cur = ((turn % 360) + 360) % 360;
    turn += ((angles[i] - cur + 360) % 360) || 360;
    robot.style.setProperty('--a', `${turn}deg`);
  }

  function short(title) {
    return title.length > 60 ? `${title.slice(0, 57)}…` : title;
  }

  async function loop() {
    if (REDUCED) {
      tiles.forEach((t) => t.classList.add('ok'));
      $('caught').textContent = '20';
      $('now').textContent = 'All 20 bugs caught';
      return;
    }
    for (;;) {
      tiles.forEach((t) => (t.className = 'blip'));
      $('caught').textContent = '0';
      for (let i = 0; i < tiles.length; i++) {
        while (paused) await sleep(200);
        aim(i);
        robot.className = 'sweep scan';
        tiles[i].classList.add('bug');
        $('now').textContent = `Found: ${short(bugs[i].title)}`;
        await sleep(700);
        tiles[i].className = 'blip ok';
        robot.className = 'sweep found';
        $('caught').textContent = String(i + 1);
        await sleep(250);
      }
      $('now').textContent = 'All 20 caught. Starting again…';
      robot.className = 'sweep';
      await sleep(2500);
    }
  }

  fetch(`${API}/catalog`).then((r) => r.json()).then((d) => {
    if (Array.isArray(d.bugs) && d.bugs.length) bugs = d.bugs.slice(0, 20);
  }).catch(() => {}).finally(loop);

  // ---- "Catch a bug live": really runs one test on a fresh bank with a random bug on.
  $('hero-go').addEventListener('click', async (ev) => {
    const btn = ev.currentTarget;
    const out = $('hero-result');
    const i = Math.floor(Math.random() * bugs.length);
    const bug = bugs[i];
    btn.disabled = true;
    paused = true;
    tiles.forEach((t) => t.classList.remove('live'));
    tiles[i].className = 'blip bug live';
    aim(i);
    robot.className = 'sweep scan';
    out.textContent = `Planting bug ${bug.id} in a brand-new bank and testing it…`;
    const t0 = performance.now();
    try {
      const events = await runJob(`/lab/${bug.id}`);
      const ms = Math.round(performance.now() - t0);
      const mv = events.find((e) => e.lane === 'mutant' && e.type === 'verdict');
      const cv = events.find((e) => e.lane === 'clean' && e.type === 'verdict');
      const calls = events.filter((e) => e.type === 'response').length;
      tiles[i].className = `blip ${mv?.caught ? 'ok' : 'bug'} live`;
      robot.className = 'sweep found';
      out.replaceChildren();
      const head = document.createElement('b');
      head.textContent = mv?.caught ? `Caught in ${(ms / 1000).toFixed(1)}s. ` : `Missed this time (${ms} ms). `;
      if (!mv?.caught) head.style.color = 'var(--red)';
      const rest = document.createElement('span');
      rest.textContent = `Bug: ${bug.title}. The test sent ${calls} real requests across a normal bank and a bugged one. ${cv && !cv.caught ? 'The same test passed on the normal bank.' : ''}`;
      out.append(head, rest);
    } catch (err) {
      out.textContent = `Couldn't run it right now: ${err.message}`;
      tiles[i].classList.remove('live');
    } finally {
      btn.disabled = false;
      setTimeout(() => {
        tiles[i].classList.remove('live');
        paused = false;
      }, 2500);
    }
  });

  // ---- Examples: "Run it live" fills both phones with what the real banks answered.
  document.querySelectorAll('.example[data-bug]').forEach((card) => {
    const btn = card.querySelector('[data-run]');
    btn.addEventListener('click', async () => {
      const id = card.dataset.bug;
      const verdict = card.querySelector('[data-verdict]');
      btn.disabled = true;
      card.classList.add('running');
      verdict.textContent = 'Starting two fresh banks and running the test…';
      const t0 = performance.now();
      try {
        const events = await runJob(`/lab/${id}`);
        const ms = Math.round(performance.now() - t0);
        for (const lane of ['clean', 'mutant']) {
          const v = events.find((e) => e.lane === lane && e.type === 'verdict');
          const box = card.querySelector(`[data-lane="${lane}"]`);
          if (!v || !box) continue;
          box.classList.remove('ok', 'bad');
          box.classList.add(v.caught ? 'bad' : 'ok');
          box.textContent = `${v.caught ? '✗ Bug seen: ' : '✓ OK: '}${v.observed}`;
          const tag = document.createElement('span');
          tag.className = 'live-tag';
          tag.textContent = 'LIVE';
          box.append(tag);
        }
        const mv = events.find((e) => e.lane === 'mutant' && e.type === 'verdict');
        const cv = events.find((e) => e.lane === 'clean' && e.type === 'verdict');
        verdict.textContent = `Live result (${ms} ms): ${mv?.caught ? 'CAUGHT on the bugged bank' : 'not caught on the bugged bank'}, ${cv && !cv.caught ? 'passed on the normal one' : 'flagged on the normal one'}.`;
      } catch (err) {
        verdict.textContent = `Couldn't run it right now: ${err.message}`;
      } finally {
        btn.disabled = false;
        btn.textContent = 'Run it again';
        card.classList.remove('running');
      }
    });
  });

})();
