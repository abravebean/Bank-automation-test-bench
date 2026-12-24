// The Learn Playwright page: shows lessons, runs the learner's code and saves progress in this browser.
(() => {
  const LESSONS = window.LEARN_LESSONS;
  const CHALLENGES = window.LEARN_CHALLENGES;
  const QUESTIONS = window.LEARN_QUESTIONS;
  const { DRILLS, checkDrill } = window.LearnDrills;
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
  // drills and questions hold the ids the learner has got right; times holds the best time per mock interview.
  const blank = () => ({ done: [], code: {}, drills: [], questions: [], times: {} });
  let saved = blank();
  try {
    const raw = JSON.parse(localStorage.getItem(KEY));
    if (Array.isArray(raw?.done) && raw.code && typeof raw.code === 'object') saved = { ...blank(), ...raw };
  } catch { /* storage is blocked or unreadable: start fresh */ }
  function save() {
    try {
      localStorage.setItem(KEY, JSON.stringify(saved));
    } catch { /* storage is blocked: lessons still work, progress just isn't kept */ }
  }

  let lesson; // the open lesson or mock interview: both use the same editor and bank
  let mode;
  const isChallenge = () => CHALLENGES.includes(lesson);
  let hintsShown = 0;
  let running = null; // AbortController of the current run

  // ---------------------------------------------------------------- code colours
  const TOKEN = /(\/\/.*)|('(?:[^'\\\n]|\\.)*'|"(?:[^"\\\n]|\\.)*"|`(?:[^`\\]|\\.)*`)|\b(import|from|const|let|async|await|return|if|else|for|of|function|new|class|extends|constructor|this|export|default)\b|\b(test|expect|page|request)\b|(\.\w+)(?=\()/g;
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
    startClock();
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
  const count = (items, ids) => items.filter((x) => ids.includes(x.id)).length;

  function drawModes() {
    const totals = { lessons: [LESSONS, saved.done], drills: [DRILLS, saved.drills], interview: [CHALLENGES, saved.done], questions: [QUESTIONS, saved.questions] };
    for (const [name, [items, ids]] of Object.entries(totals)) {
      const link = $(`mode-${name}`);
      link.querySelector('.mode-count').textContent = `${count(items, ids)} of ${items.length}`;
      if (name === mode) link.setAttribute('aria-current', 'page');
      else link.removeAttribute('aria-current');
    }
  }

  function drawRail() {
    const items = isChallenge() ? CHALLENGES : LESSONS;
    const n = count(items, saved.done);
    $('rail').setAttribute('aria-label', isChallenge() ? 'Mock interviews' : 'Lessons');
    $('progress-text').textContent = `${n} of ${items.length} done`;
    $('progress-bar').style.width = `${(n / items.length) * 100}%`;
    $('download').textContent = saved.done.includes('solo') ? 'Download my tests' : 'Download the example tests';
    $('lesson-list').replaceChildren(...items.map((l, i) => {
      const done = saved.done.includes(l.id);
      const link = el('a', { href: `#${l.id}`, className: done ? 'done' : '' }, el('span', { className: 'num', ariaHidden: 'true', textContent: done ? '✓' : i + 1 }), l.title);
      if (done) link.append(el('span', { className: 'sr', textContent: ' (done)' }));
      if (l === lesson) link.setAttribute('aria-current', 'step');
      return el('li', { className: l.id === 'pick-one' ? 'part-two' : '' }, link);
    }));
    drawModes();
  }

  // ---------------------------------------------------------------- the clock in a mock interview
  let clock = null; // { from, timer } while it runs
  const minutes = (ms) => `${Math.floor(ms / 60000)}:${String(Math.floor(ms / 1000) % 60).padStart(2, '0')}`;
  function stopClock() {
    clearInterval(clock?.timer);
    const spent = clock ? Date.now() - clock.from : null;
    clock = null;
    return spent;
  }
  /** Starts on the first change to the code, so reading the task is free. */
  function startClock() {
    if (!isChallenge() || clock || reviewed) return;
    const from = Date.now();
    const draw = () => {
      $('clock').textContent = `${minutes(Date.now() - from)} of ${lesson.minutes}:00`;
      $('clock').classList.toggle('late', Date.now() - from > lesson.minutes * 60000);
    };
    clock = { from, timer: setInterval(draw, 1000) };
    draw();
  }
  function drawClock() {
    $('clock').hidden = !isChallenge();
    $('clock').classList.remove('late');
    const best = saved.times[lesson.id];
    $('clock').textContent = `${best ? `Best time ${minutes(best)}. ` : ''}The ${lesson.minutes}-minute clock starts when you type.`;
  }

  /** After a mock interview: what a strong answer does, and what the interviewer asks next. */
  let reviewed = false;
  function drawReview() {
    reviewed = true;
    $('review').hidden = false;
    $('review').replaceChildren(
      el('h3', { textContent: 'What a strong answer does' }),
      el('ul', {}, ...lesson.strong.map((t) => el('li', {}, ...rich(t)))),
      el('h3', { textContent: 'They may ask next' }),
      ...lesson.followUps.map(([q, a]) => el('details', { className: 'card' }, el('summary', {}, ...rich(q)), el('p', {}, ...rich(a)))),
      el('h3', { textContent: 'One good solution' }),
      example(lesson.solution.trimEnd())
    );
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
    stopClock();
    lesson = byId(id);
    const items = isChallenge() ? CHALLENGES : LESSONS;
    hintsShown = 0;
    reviewed = false;
    $('review').hidden = true;
    $('lesson-meta').textContent = `${isChallenge() ? 'Mock interview' : 'Lesson'} ${items.indexOf(lesson) + 1} of ${items.length} · about ${lesson.minutes} minutes`;
    $('lesson-title').textContent = lesson.title;
    $('lesson-goal').textContent = lesson.goal;
    $('teach').replaceChildren(...(lesson.teach ?? lesson.brief).map((t) => (t.code ? example(t.code) : el('p', {}, ...rich(t)))));
    $('words').replaceChildren(...(lesson.words ?? []).map(([w, m]) => el('div', {}, el('dt', { textContent: w }), el('dd', {}, ...rich(m)))));
    $('quiz').hidden = $('words').hidden = isChallenge();
    if (lesson.quiz) drawQuiz(lesson.quiz);
    drawClock();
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
      startClock();
      $('hints').append(el('li', {}, ...rich(lesson.hints[hintsShown])));
      hintsShown += 1;
      if (hintsShown === lesson.hints.length) $('hint').textContent = 'Show the answer';
      return;
    }
    $('hints').append(el('li', {}, 'One way to write it. Click a line to see what it means, then type it yourself.', example(lesson.solution.trimEnd())));
    $('hint').disabled = true;
    if (isChallenge()) {
      stopClock();
      drawReview();
    }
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
    saved = blank();
    save();
    location.hash = '';
    location.hash = LESSONS[0].id;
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

  /** Needs look at the steps that ran, or at the code without its notes. */
  const missingNeeds = (calls, code) => lesson.needs.filter((n) => {
    const bare = code.replace(/^\s*\/\/.*$/gm, '').replace(/([;{}(),])\s*\/\/.*$/gm, '$1');
    if (n.code) return !n.code.test(bare);
    if (n.without) return n.without.test(bare);
    return calls.filter((c) => n.call.includes(c.replace('expect.not.', 'expect.'))).length < (n.min ?? 1);
  });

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
    const items = isChallenge() ? CHALLENGES : LESSONS;
    const next = items[items.indexOf(lesson) + 1];
    const said = [el('p', { textContent: lesson.done })];
    if (isChallenge()) {
      const spent = stopClock();
      if (spent !== null) {
        saved.times[lesson.id] = Math.min(spent, saved.times[lesson.id] ?? Infinity);
        said.unshift(el('p', { textContent: `Your time: ${minutes(spent)}. The target is ${lesson.minutes} minutes.` }));
      }
      drawReview();
    }
    save();
    drawRail();
    const go = next
      ? el('a', { className: 'btn scan', href: `#${next.id}`, textContent: `Next: ${next.title}` })
      : isChallenge()
        ? el('a', { className: 'btn scan', href: '#questions', textContent: 'Practice the questions' })
        : el('a', { className: 'btn scan', href: '#interview', textContent: 'Try a mock interview' });
    if (lesson.id === 'solo') said.push(el('p', {}, 'You know the basics. You can ', el('a', { href: '#local', textContent: 'run this file on your computer' }), ' now, or go on to what interviews ask.'));
    showResult('good', isChallenge() ? 'Interview passed' : 'Lesson done', ...said, go);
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
      const missing = missingNeeds(r.calls, code);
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
    const solo = LESSONS.find((l) => l.id === 'solo');
    const code = saved.done.includes(solo.id) ? saved.code[solo.id] : solo.solution;
    const url = URL.createObjectURL(new Blob([code], { type: 'text/javascript' }));
    el('a', { href: url, download: 'my-test.spec.js' }).click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  });

  // ---------------------------------------------------------------- drills
  let drill;
  const nextDrill = () => {
    const from = DRILLS.indexOf(drill) + 1;
    const round = [...DRILLS.slice(from), ...DRILLS.slice(0, from)];
    return round.find((d) => !saved.drills.includes(d.id)) ?? round[0];
  };
  function openDrill(next, focus) {
    drill = next;
    const n = count(DRILLS, saved.drills);
    $('drill-meta').textContent = `${drill.topic} · ${n} of ${DRILLS.length} written from memory`;
    $('drill-say').replaceChildren(...rich(drill.say));
    const input = $('drill-code');
    input.value = '';
    input.rows = drill.accept[0].split('\n').length + 1;
    $('drill-reply').replaceChildren();
    $('drill-check').hidden = false;
    $('drill-show').hidden = false;
    $('drill-next').textContent = 'Skip';
    if (focus) input.focus();
    drawModes();
  }
  function settleDrill() {
    $('drill-check').hidden = true;
    $('drill-show').hidden = true;
    $('drill-next').textContent = 'Next';
    $('drill-next').focus();
  }
  $('drill-form').addEventListener('submit', (e) => {
    e.preventDefault();
    if ($('drill-check').hidden) return;
    const typed = $('drill-code').value;
    if (!typed.trim()) return;
    const { ok, message } = checkDrill(drill, typed);
    if (ok) {
      if (!saved.drills.includes(drill.id)) saved.drills.push(drill.id);
      save();
      drawModes();
      const left = DRILLS.length - count(DRILLS, saved.drills);
      $('drill-reply').replaceChildren(el('p', { className: 'pass' }, left ? `Right. ${left} to go.` : 'Right. You wrote all of them from memory.'));
      settleDrill();
      return;
    }
    const says = message ? null : explainLine(typed.trim(), 1)?.summary;
    $('drill-reply').replaceChildren(
      el('p', { className: 'fail' }, ...rich(message ?? 'Not the same yet.')),
      ...(says && !/Work out|Part of the code/.test(says) ? [el('p', {}, 'Your code says: ', ...rich(says))] : [])
    );
  });
  $('drill-code').addEventListener('keydown', (e) => {
    const oneLine = !drill.accept[0].includes('\n');
    if (e.key === 'Enter' && !e.isComposing && !e.shiftKey && (oneLine || e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      $('drill-form').requestSubmit();
    }
  });
  $('drill-show').addEventListener('click', () => {
    $('drill-reply').replaceChildren(el('p', { textContent: 'This one will come back, so you can write it from memory.' }), example(drill.accept[0]));
    settleDrill();
  });
  $('drill-next').addEventListener('click', () => openDrill(nextDrill(), true));

  // ---------------------------------------------------------------- questions
  function drawQuestions() {
    const left = $('only-left').checked;
    const shown = QUESTIONS.filter((q) => !left || !saved.questions.includes(q.id));
    const topics = [...new Set(shown.map((q) => q.topic))];
    $('question-list').replaceChildren(
      ...topics.flatMap((topic) => [el('h3', { textContent: topic }), ...shown.filter((q) => q.topic === topic).map(questionCard)]),
      ...(shown.length ? [] : [el('p', { textContent: 'You know all of them. Untick the box to go through them again.' })])
    );
    drawModes();
  }
  function questionCard(q) {
    const mark = el('span', { className: 'got' });
    const got = el('button', { type: 'button', className: 'btn small' });
    const card = el('details', { className: 'card' });
    const draw = () => {
      const has = saved.questions.includes(q.id);
      mark.textContent = has ? 'Known' : '';
      got.textContent = has ? 'Practice this again' : 'I can say this';
    };
    got.addEventListener('click', () => {
      const has = saved.questions.includes(q.id);
      saved.questions = has ? saved.questions.filter((id) => id !== q.id) : [...saved.questions, q.id];
      save();
      draw();
      drawModes();
      if (!has) {
        card.open = false;
        card.querySelector('summary').focus();
      }
    });
    card.append(el('summary', {}, el('span', {}, ...rich(q.q)), mark), ...q.a.map((t) => el('p', {}, ...rich(t))));
    if (q.code) card.append(example(q.code));
    if (q.here) card.append(el('p', { className: 'here' }, el('b', { textContent: 'In this project: ' }), ...rich(q.here)));
    card.append(got);
    draw();
    return card;
  }
  $('only-left').addEventListener('change', drawQuestions);

  // ---------------------------------------------------------------- which part of the page is open
  const firstLeft = (items) => items.find((l) => !saved.done.includes(l.id)) ?? items[0];
  const byId = (id) => [...LESSONS, ...CHALLENGES].find((l) => l.id === id);
  const MODES = ['lessons', 'drills', 'interview', 'questions'];

  function route(focus) {
    const id = location.hash.slice(1);
    const item = byId(id);
    if (!item && !MODES.includes(id) && mode) return; // a link to another part of the page
    mode = item ? (CHALLENGES.includes(item) ? 'interview' : 'lessons') : MODES.includes(id) ? id : 'lessons';
    const coding = mode === 'lessons' || mode === 'interview';
    $('coding').hidden = !coding;
    $('drills-view').hidden = mode !== 'drills';
    $('questions-view').hidden = mode !== 'questions';
    if (coding) return openLesson((item ?? firstLeft(mode === 'interview' ? CHALLENGES : LESSONS)).id, focus);
    running?.abort();
    stopClock();
    if (mode === 'drills') openDrill(nextDrill(), focus);
    else drawQuestions();
    if (focus) $('modes').scrollIntoView({ behavior: REDUCED ? 'auto' : 'smooth' });
  }
  addEventListener('hashchange', () => route(true));
  $('bank').src = 'learn/bank'; // set here, not in the HTML: the frame needs simulator.js to be ready
  route(false);
})();
