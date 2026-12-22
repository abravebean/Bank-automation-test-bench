// The Learn Playwright page: shows lessons, runs the learner's code and saves progress in this browser.
(() => {
  const LESSONS = window.LEARN_LESSONS;
  const { run, BANK_URL } = window.LearnSimulator;
  const { explainLine } = window.LearnExplain;
  const $ = (id) => document.getElementById(id);
  const REDUCED = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const KEY = 'learn-playwright-v1';
  const editor = $('code');

  function el(tag, props = {}, ...children) {
    const node = Object.assign(document.createElement(tag), props);
    node.append(...children);
    return node;
  }

  /** `code` and **bold** in lesson text. */
  function rich(text) {
    return text.split(/(`[^`]+`|\*\*[^*]+\*\*)/).filter(Boolean).map((part) => {
      if (part.startsWith('`')) return el('code', { textContent: part.slice(1, -1) });
      if (part.startsWith('**')) return el('b', { textContent: part.slice(2, -2) });
      return part;
    });
  }

  // ---------------------------------------------------------------- progress (this browser only)
  let saved = { done: [], code: {} };
  try {
    const raw = JSON.parse(localStorage.getItem(KEY));
    if (Array.isArray(raw?.done) && raw.code && typeof raw.code === 'object') saved = raw;
  } catch { /* storage is blocked or unreadable: start fresh */ }
  function save() {
    try {
      localStorage.setItem(KEY, JSON.stringify(saved));
    } catch { /* storage is blocked: lessons still work, progress just isn't kept */ }
  }

  let lesson;
  let hintsShown = 0;
  let running = null; // AbortController of the current run

  // ---------------------------------------------------------------- code colours
  const TOKEN = /(\/\/.*)|('(?:[^'\\\n]|\\.)*'|"(?:[^"\\\n]|\\.)*"|`(?:[^`\\]|\\.)*`)|\b(import|from|const|let|async|await|return|if|else|for|of|function|new)\b|\b(test|expect|page)\b|(\.\w+)(?=\()/g;
  const COLOURS = ['c-note', 'c-text', 'c-word', 'c-tool', 'c-call'];
  function paint(code) {
    const out = [];
    let at = 0;
    for (const m of code.matchAll(TOKEN)) {
      out.push(code.slice(at, m.index), el('span', { className: COLOURS[m.slice(1).findIndex(Boolean)], textContent: m[0] }));
      at = m.index + m[0].length;
    }
    return [...out, code.slice(at)];
  }

  function explanation(code, line) {
    const found = explainLine(code, line);
    if (!found) return [el('p', { className: 'quiet', textContent: 'Click any line to see what it means.' })];
    const nodes = [el('p', { className: 'say' }, ...rich(found.summary))];
    if (found.parts.length) {
      nodes.push(el('dl', { className: 'parts' }, ...found.parts.flatMap((p) => [el('dt', {}, el('code', { textContent: p.code })), el('dd', {}, ...rich(p.say))])));
    }
    return nodes;
  }

  /** A read-only example whose lines are buttons. */
  function example(code) {
    const box = el('div', { className: 'explain' });
    const lines = code.split('\n').map((text, i) => {
      if (!text.trim()) return el('div', { className: 'ex-line' }, ' ');
      const button = el('button', { type: 'button', className: 'ex-line' }, ...paint(text));
      button.setAttribute('aria-pressed', 'false');
      button.addEventListener('click', () => {
        lines.forEach((l) => l.localName === 'button' && l.setAttribute('aria-pressed', String(l === button)));
        box.replaceChildren(...explanation(code, i + 1));
      });
      return button;
    });
    box.append(el('p', { className: 'quiet', textContent: 'Click any line to see what it means.' }));
    box.setAttribute('role', 'status');
    return el('div', { className: 'example-code' }, el('div', { className: 'ex-lines' }, ...lines), box);
  }

  // ---------------------------------------------------------------- editor
  let errorLine = null;
  let explained = null;
  const caretLine = () => editor.value.slice(0, editor.selectionStart).split('\n').length;

  function drawEditor() {
    const count = editor.value.split('\n').length;
    const now = caretLine();
    $('paint').replaceChildren(...paint(`${editor.value}\n`));
    $('gutter').replaceChildren(...Array.from({ length: count }, (_, i) =>
      el('span', { textContent: i + 1, className: i + 1 === errorLine ? 'bad' : i + 1 === now ? 'now' : '' })));
    editor.style.height = 'auto';
    editor.style.height = `${editor.scrollHeight}px`;
  }

  function explainCaret() {
    const line = caretLine();
    const key = `${line}\n${editor.value}`;
    if (key === explained) return;
    explained = key;
    drawEditor();
    $('explain').replaceChildren(...explanation(editor.value, line));
  }

  editor.addEventListener('input', () => {
    errorLine = null;
    saved.code[lesson.id] = editor.value;
    save();
    drawEditor();
    explainCaret();
  });
  for (const type of ['click', 'keyup', 'focus']) editor.addEventListener(type, explainCaret);
  editor.addEventListener('scroll', () => ($('paint').style.transform = `translateX(${-editor.scrollLeft}px)`));
  // Enter keeps the line's indent. Tab is left alone, so keyboard users can always leave the editor.
  editor.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      $('run').click();
    } else if (e.key === 'Enter' && !e.isComposing) {
      const before = editor.value.slice(0, editor.selectionStart).split('\n').pop();
      const indent = before.match(/^\s*/)[0] + (/[{(]\s*$/.test(before) ? '  ' : '');
      if (!indent) return;
      e.preventDefault();
      editor.setRangeText(`\n${indent}`, editor.selectionStart, editor.selectionEnd, 'end');
      editor.dispatchEvent(new Event('input'));
    }
  });
  function setCode(code) {
    editor.value = code;
    editor.setSelectionRange(0, 0);
    errorLine = null;
    explained = null;
    drawEditor();
    $('explain').replaceChildren(...explanation('', 1));
  }

  // ---------------------------------------------------------------- lesson
  function drawRail() {
    const n = saved.done.filter((id) => LESSONS.some((l) => l.id === id)).length;
    $('progress-text').textContent = `${n} of ${LESSONS.length} done`;
    $('progress-bar').style.width = `${(n / LESSONS.length) * 100}%`;
    $('download').textContent = saved.done.includes(LESSONS[LESSONS.length - 1].id) ? 'Download my tests' : 'Download the example tests';
    $('lesson-list').replaceChildren(...LESSONS.map((l, i) => {
      const done = saved.done.includes(l.id);
      const link = el('a', { href: `#${l.id}`, className: done ? 'done' : '' }, el('span', { className: 'num', ariaHidden: 'true', textContent: done ? '✓' : i + 1 }), l.title);
      if (done) link.append(el('span', { className: 'sr', textContent: ' (done)' }));
      if (l === lesson) link.setAttribute('aria-current', 'step');
      return el('li', {}, link);
    }));
  }

  function drawQuiz({ q, options, answer, why }) {
    const reply = el('p', { className: 'quiz-reply', role: 'status' });
    const buttons = options.map((text, i) => {
      const b = el('button', { type: 'button', className: 'quiz-option', textContent: text });
      b.addEventListener('click', () => {
        buttons.forEach((x) => x.classList.remove('right', 'wrong'));
        b.classList.add(i === answer ? 'right' : 'wrong');
        reply.replaceChildren(...rich(i === answer ? `Right. ${why}` : 'Not that one. Try again.'));
      });
      return b;
    });
    $('quiz').replaceChildren(el('legend', {}, ...rich(q)), ...buttons, reply);
  }

  function openLesson(id, focus) {
    running?.abort();
    lesson = LESSONS.find((l) => l.id === id) ?? LESSONS.find((l) => !saved.done.includes(l.id)) ?? LESSONS[0];
    hintsShown = 0;
    $('lesson-meta').textContent = `Lesson ${LESSONS.indexOf(lesson) + 1} of ${LESSONS.length} · about ${lesson.minutes} minutes`;
    $('lesson-title').textContent = lesson.title;
    $('lesson-goal').textContent = lesson.goal;
    $('teach').replaceChildren(...lesson.teach.map((t) => (t.code ? example(t.code) : el('p', {}, ...rich(t)))));
    $('words').replaceChildren(...lesson.words.map(([w, m]) => el('div', {}, el('dt', { textContent: w }), el('dd', { textContent: m }))));
    drawQuiz(lesson.quiz);
    $('task').replaceChildren(...rich(lesson.task));
    $('hints').replaceChildren();
    $('hint').disabled = false;
    $('hint').textContent = 'Give me a hint';
    $('result').hidden = true;
    $('output').replaceChildren(el('p', { className: 'quiet', textContent: 'Press Run and watch the bank.' }));
    setCode(saved.code[lesson.id] ?? lesson.starter);
    drawRail();
    if (focus) {
      $('lesson').focus({ preventScroll: true });
      $('lesson').scrollIntoView({ behavior: REDUCED ? 'auto' : 'smooth' });
    }
  }

  $('hint').addEventListener('click', () => {
    if (hintsShown < lesson.hints.length) {
      $('hints').append(el('li', {}, ...rich(lesson.hints[hintsShown])));
      hintsShown += 1;
      if (hintsShown === lesson.hints.length) $('hint').textContent = 'Show the answer';
      return;
    }
    $('hints').append(el('li', {}, 'One way to write it. Click a line to see what it means, then type it yourself.', example(lesson.solution.trimEnd())));
    $('hint').disabled = true;
  });
  $('reset-code').addEventListener('click', () => {
    delete saved.code[lesson.id];
    save();
    setCode(lesson.starter);
  });
  $('reset-all').addEventListener('click', (e) => {
    // Two clicks instead of a pop-up: this deletes the learner's code.
    if (e.target.dataset.sure !== 'yes') {
      e.target.dataset.sure = 'yes';
      e.target.textContent = 'Delete my progress and code?';
      setTimeout(() => {
        delete e.target.dataset.sure;
        e.target.textContent = 'Start over';
      }, 4000);
      return;
    }
    delete e.target.dataset.sure;
    e.target.textContent = 'Start over';
    saved = { done: [], code: {} };
    save();
    openLesson(LESSONS[0].id, true);
  });

  // ---------------------------------------------------------------- running
  const log = (className, ...content) => {
    const row = el('p', { className }, ...content);
    $('output').append(row);
    $('output').scrollTop = $('output').scrollHeight;
    return row;
  };

  function showError(error) {
    log('fail', `${error.line ? `Line ${error.line}: ` : ''}`, ...rich(error.message));
    if (error.raw) $('output').append(el('details', {}, el('summary', { textContent: 'What real Playwright prints' }), el('pre', { textContent: error.raw })));
  }

  function onEvent(e) {
    if (e.type === 'test') log('test-name', e.title);
    if (e.type === 'step') {
      log('step-row', e.text);
      const frameUrl = $('bank').contentWindow.location;
      $('bank-url').textContent = BANK_URL + frameUrl.hash;
    }
    if (e.type === 'test-end') {
      if (e.ok) log('pass', 'Passed');
      else showError(e.error);
    }
    if (e.type === 'point') {
      $('pointer').style.transform = `translate(${e.x}px, ${e.y}px)`;
      $('pointer').classList.add('on');
    }
  }

  const missingNeeds = (calls) => lesson.needs.filter((n) => calls.filter((c) => n.call.includes(c.replace('expect.not.', 'expect.'))).length < (n.min ?? 1));

  /** Runs the passing test on each broken bank. Returns the first bug it missed, if any. */
  async function catchBugs(code, signal) {
    for (const plant of lesson.plants) {
      const row = log('test-name', `Now on ${plant.say}…`);
      const r = await run(code, { frame: $('bank'), plant: plant.bug, signal });
      if (signal.aborted) return null;
      const caught = plant.everyTest ? r.tests.every((t) => !t.ok) : r.tests.some((t) => !t.ok);
      row.textContent = `On ${plant.say}:`;
      log(caught ? 'pass' : 'fail', caught ? 'Your test failed, as it should. Bug caught.' : 'Your test still passed. It missed the bug.');
      if (!caught) return plant;
    }
    return null;
  }

  function showResult(kind, title, ...body) {
    const box = $('result');
    box.className = `result ${kind}`;
    box.replaceChildren(el('h3', { textContent: title }), ...body);
    box.hidden = false;
    box.focus({ preventScroll: true });
    box.scrollIntoView({ block: 'nearest', behavior: REDUCED ? 'auto' : 'smooth' });
  }

  function finished() {
    if (!saved.done.includes(lesson.id)) saved.done.push(lesson.id);
    save();
    drawRail();
    const next = LESSONS[LESSONS.indexOf(lesson) + 1];
    const go = next
      ? el('a', { className: 'btn scan', href: `#${next.id}`, textContent: `Next: ${next.title}` })
      : el('a', { className: 'btn scan', href: '#local', textContent: 'Run it on your computer' });
    showResult('good', 'Lesson done', el('p', { textContent: lesson.done }), go);
  }

  $('run').addEventListener('click', async () => {
    if (running) return void running.abort();
    const mine = (running = new AbortController());
    const { signal } = mine;
    const code = editor.value;
    $('run').textContent = 'Stop';
    $('result').hidden = true;
    $('output').replaceChildren();
    errorLine = null;
    drawEditor();
    try {
      const r = await run(code, { frame: $('bank'), pace: $('slow').checked && !REDUCED ? 550 : 0, onEvent, signal });
      if (signal.aborted) return;
      $('pointer').classList.remove('on');
      if (!r.ok) {
        if (r.error) showError(r.error);
        const failed = r.error ?? r.tests.find((t) => !t.ok).error;
        errorLine = failed.line ?? null;
        drawEditor();
        showResult('bad', 'Not yet', el('p', {}, ...(failed.line ? [`Look at line ${failed.line}. `] : []), ...rich(failed.message)));
        return;
      }
      const missing = missingNeeds(r.calls);
      if (missing.length) {
        showResult('bad', 'It passes, but something is missing', el('ul', {}, ...missing.map((n) => el('li', { textContent: n.say }))));
        return;
      }
      const missed = await catchBugs(code, signal);
      if (signal.aborted) return;
      if (missed) showResult('bad', 'Your test missed a bug', el('p', { textContent: `It also passed on ${missed.say}. Add a check that would notice, about what the customer should see.` }));
      else finished();
    } finally {
      if (running === mine) {
        running = null;
        $('run').textContent = 'Run my test';
        $('pointer').classList.remove('on');
      }
    }
  });

  $('download').addEventListener('click', () => {
    const solo = LESSONS[LESSONS.length - 1];
    const code = saved.done.includes(solo.id) ? saved.code[solo.id] : solo.solution;
    const url = URL.createObjectURL(new Blob([code], { type: 'text/javascript' }));
    el('a', { href: url, download: 'my-test.spec.js' }).click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  });

  const fromHash = () => LESSONS.find((l) => `#${l.id}` === location.hash);
  addEventListener('hashchange', () => fromHash() && openLesson(fromHash().id, true));
  $('bank').src = 'learn/bank'; // set here, not in the HTML: the frame needs simulator.js to be ready
  openLesson(fromHash()?.id);
})();
