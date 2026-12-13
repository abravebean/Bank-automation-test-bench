// "Record a test" demo: replays a real Codegen recording line by line, in sync with a mini browser.
(() => {
  const screen = document.getElementById('rb-screen');
  const codeBox = document.getElementById('rec-code');
  if (!screen || !codeBox) return;
  const say = document.getElementById('rb-say');
  const cursor = document.getElementById('rb-cursor');
  const REDUCED = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const el = (name) => screen.querySelector(`[data-el="${name}"]`);
  const view = (name) => screen.querySelectorAll('.rb-view').forEach((v) => v.classList.toggle('on', v.dataset.view === name));

  // What each recorded line does on screen. Matched in order against the line text.
  const ACTIONS = [
    [/goto\(/, () => { view('login'); return ['Opening the bank', null]; }],
    [/'Username' }\)\.click/, () => ['Clicking the Username box', 'user']],
    [/'Username' }\)\.fill\('([^']*)'/, (m) => { el('user').lastElementChild.textContent = m[1]; return [`Typing ${m[1]}`, 'user']; }],
    [/'Password' }\)\.click/, () => ['Clicking the Password box', 'pass']],
    [/'Password' }\)\.fill/, () => { el('pass').lastElementChild.textContent = '•••••••••'; return ['Typing the password', 'pass']; }],
    [/'Login' }\)\.click/, () => ['Pressing Login', 'login', 'home']],
    [/'Transfer money' }\)\.click/, () => ['Clicking Transfer money', 'transfer-link', 'transfer']],
    [/'Amount' }\)\.click/, () => ['Clicking the Amount box', 'amount']],
    [/'Amount' }\)\.fill\('([^']*)'/, (m) => { el('amount').lastElementChild.textContent = m[1]; return [`Typing ${m[1]}, a negative amount`, 'amount']; }],
    [/'Transfer' }\)\.click/, () => { setTimeout(() => el('error').classList.add('on'), 400); return ['Pressing Transfer. The bank says no.', 'send']; }],
    [/expect\(/, () => ['Adding a check: the red message must show ✓', 'error', null, true]],
  ];

  function point(name) {
    const target = el(name);
    if (!target) return;
    const s = screen.getBoundingClientRect();
    const t = target.getBoundingClientRect();
    cursor.style.left = `${t.left - s.left + Math.min(t.width - 20, 60)}px`;
    cursor.style.top = `${t.top - s.top + t.height / 2}px`;
  }

  function reset() {
    view('login');
    screen.querySelectorAll('.rb-field span').forEach((x) => (x.textContent = ''));
    screen.querySelectorAll('.hot,.check').forEach((x) => x.classList.remove('hot', 'check'));
    el('error').classList.remove('on');
  }

  function render(lines, upto) {
    codeBox.replaceChildren(...lines.slice(0, upto).map((text, i) => {
      const span = document.createElement('span');
      span.textContent = text || ' ';
      if (i === upto - 1) span.className = 'new';
      return span;
    }));
  }

  async function play(raw) {
    const lines = raw.trimEnd().split('\n');
    const first = lines.findIndex((l) => l.trim().startsWith('await'));
    if (REDUCED) {
      render(lines, lines.length);
      say.textContent = 'Every line above was written by the recorder.';
      return;
    }
    for (;;) {
      reset();
      render(lines, first);
      say.textContent = 'Recording…';
      await sleep(900);
      for (let i = first; i < lines.length; i++) {
        const hit = ACTIONS.find(([re]) => re.test(lines[i]));
        screen.querySelectorAll('.hot').forEach((x) => x.classList.remove('hot'));
        if (hit) {
          const [text, target, next, isCheck] = hit[1](lines[i].match(hit[0]));
          say.textContent = text;
          if (target) {
            point(target);
            el(target).classList.add(isCheck ? 'check' : 'hot');
          }
          render(lines, i + 1);
          await sleep(isCheck ? 1600 : 1000);
          if (next) view(next);
        } else {
          render(lines, i + 1);
          await sleep(300);
        }
      }
      say.textContent = 'Done: a working test, without typing any code.';
      await sleep(3500);
    }
  }

  fetch('data/codegen-example.json').then((r) => r.json()).then((ex) => {
    const rep = document.getElementById('rec-report');
    rep.replaceChildren(...ex.report.map((t) => Object.assign(document.createElement('li'), { textContent: t })));
    document.getElementById('rec-clean').textContent = ex.clean;
    play(ex.raw);
  }).catch(() => { say.textContent = 'Could not load the example.'; });
})();
