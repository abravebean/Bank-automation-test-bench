#!/usr/bin/env node
// Breaks an app on purpose, one small change at a time, and runs its tests against each break.
// A break the tests notice is "caught". One they pass anyway is "missed": a bug like it could ship.
//
//   node break-it.mjs --test "npx playwright test tests/cart.spec.ts --retries=0" --files src/cart.ts
//
// No dependencies to install. It edits the real files (the tests must load the broken code) and puts every one back:
// after each break, on Ctrl+C, and, if it was killed outright, at the start of the next run or with --restore.
import { execFileSync, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { basename, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const { parse } = createRequire(import.meta.url)('./vendor/babel-parser.cjs');

const HELP = `Usage: node break-it.mjs --test "<command>" (--files <file or folder>... | --changed [<git ref>]) [options]

  --test "<cmd>"     The tests to run. Turn retries off, or a retry can hide a miss.
  --files <path>...  App code to break: .js .ts .jsx .tsx .mjs .cjs (test files are skipped)
  --changed [<ref>]  Break only lines changed since <ref> (default: HEAD, your uncommitted changes)
  --max <n>          Most breaks to try (default 20), spread over the code
  --only <id>...     Try just these breaks again, by the id a run printed
  --repeat <n>       Times the tests must pass before anything is broken (default 3)
  --timeout <s>      Seconds one run may take (default: 3 times the slowest normal run, plus 10)
  --json <file>      Also write the full result as JSON
  --list             Print the breaks it would try, and stop. Changes and runs nothing
  --restore          Put back files left broken by a run that was killed

Exit code: 0 every break was caught, 1 some were missed, 2 it could not judge.`;

const CODE = /\.[cm]?[jt]sx?$/;
const NOT_APP = /(^|[\\/])(node_modules|dist|build|coverage|vendor|\.[^\\/]+|__tests__|__mocks__|tests?|e2e)[\\/]|\.(test|spec|stories|config)\.[cm]?[jt]sx?$|\.d\.[cm]?ts$|\.min\.js$/;

// ---------------------------------------------------------------- finding places to break

const LANGUAGE = ['decorators', 'explicitResourceManagement'];
export function parseCode(code, file) {
  const plugins = [...LANGUAGE];
  if (/\.[cm]?tsx?$/.test(file)) plugins.push('typescript');
  if (!/\.[cm]?ts$/.test(file)) plugins.push('jsx');
  return parse(code, { sourceType: 'unambiguous', allowReturnOutsideFunction: true, allowAwaitOutsideFunction: true, errorRecovery: true, plugins });
}

const COMPARE = {
  '===': ['!==', 'opposite'], '!==': ['===', 'opposite'], '==': ['!=', 'opposite'], '!=': ['==', 'opposite'],
  '<': ['<=', 'edge'], '<=': ['<', 'edge'], '>': ['>=', 'edge'], '>=': ['>', 'edge'],
};
const MATHS = { '+': '-', '-': '+', '*': '/', '/': '*' };
const isText = (n) => n && (n.type === 'StringLiteral' || n.type === 'TemplateLiteral' || (n.type === 'BinaryExpression' && n.operator === '+' && (isText(n.left) || isText(n.right))));
/** Calls whose loss no test should be asked to notice. */
const isLogging = (n) => /^(console|logger|log|debug)\b/.test(n);

/** Every place this code can be broken, in reading order. */
export function findBreaks(code, file) {
  const out = [];
  const src = (n) => code.slice(n.start, n.end);
  const short = (s) => (s = s.replace(/\s+/g, ' ')).length > 70 ? `${s.slice(0, 67)}...` : s;
  const add = (kind, node, from, start, end, text, scope) => {
    const { line, column } = node.loc.start;
    const id = `${file}:${line}:${column + 1}:${kind}`;
    if (!out.some((b) => b.id === id)) out.push({ id, file, line, endLine: node.loc.end.line, kind, start, end, text, scope, what: from });
  };
  /** The operator's own position: the first match between the two sides that isn't in a comment. */
  const operatorAt = (n) => {
    const gap = code.slice(n.left.end, n.right.start).replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, (c) => ' '.repeat(c.length));
    const at = gap.indexOf(n.operator);
    return at < 0 ? null : n.left.end + at;
  };

  const visit = (n, parent, scope) => {
    if (!n || typeof n.type !== 'string') return;
    if (/^TS/.test(n.type) && !['TSAsExpression', 'TSNonNullExpression', 'TSSatisfiesExpression', 'TSTypeAssertion'].includes(n.type)) return;
    if (['ImportDeclaration', 'TypeAlias', 'TypeAnnotation'].includes(n.type)) return;
    if (/Function|ClassMethod|ObjectMethod/.test(n.type)) scope = `${n.start}`;

    if (n.type === 'BinaryExpression' || n.type === 'LogicalExpression') {
      const at = operatorAt(n);
      if (at !== null) {
        const swap = (kind, to, why) => add(kind, n, `${why}: ${short(src(n))}`, at, at + n.operator.length, to, scope);
        if (COMPARE[n.operator]) {
          const [to, sort] = COMPARE[n.operator];
          swap(sort === 'edge' ? 'boundary' : 'compare', to, `"${n.operator}" became "${to}"`);
        } else if (MATHS[n.operator] && !isText(n)) swap('maths', MATHS[n.operator], `"${n.operator}" became "${MATHS[n.operator]}"`);
        else if (n.operator === '&&') swap('logic', '||', '"and" became "or"');
        else if (n.operator === '||') swap('logic', '&&', '"or" became "and"');
      }
    }
    if (n.type === 'IfStatement') {
      // An if with a comparison or "and" in it is broken there instead: one break per idea.
      if (!['BinaryExpression', 'LogicalExpression'].includes(n.test.type))
        add('condition', n.test, `condition turned around: if (${short(src(n.test))})`, n.test.start, n.test.end, `!(${src(n.test)})`, scope);
    }
    if (n.type === 'ConditionalExpression' && !['BinaryExpression', 'LogicalExpression'].includes(n.test.type))
      add('condition', n.test, `condition turned around: ${short(src(n))}`, n.test.start, n.test.end, `!(${src(n.test)})`, scope);
    if (n.type === 'BooleanLiteral') add('boolean', n, `${n.value} became ${!n.value}: ${short(parent ? src(parent) : src(n))}`, n.start, n.end, String(!n.value), scope);
    if (n.type === 'ExpressionStatement') {
      const e = n.expression.type === 'AwaitExpression' ? n.expression.argument : n.expression;
      const call = e.type === 'CallExpression' || e.type === 'OptionalCallExpression';
      const change = e.type === 'AssignmentExpression' || e.type === 'UpdateExpression';
      // "module.exports = ..." taken out breaks loading, not behaviour; super() and listeners at the top of a file likewise.
      if ((call && e.callee.type !== 'Super' && !isLogging(src(e.callee))) || (change && !/^(module\.)?exports\b/.test(src(e))))
        add('removed', n, `line taken out: ${short(src(n))}`, n.start, n.end, ';', scope);
    }
    if (n.type === 'ReturnStatement' && n.argument && !['BooleanLiteral', 'BinaryExpression', 'LogicalExpression', 'JSXElement'].includes(n.argument.type))
      add('return', n, `answer lost: ${short(src(n))}`, n.argument.start, n.argument.end, `(${src(n.argument)}, undefined)`, scope);

    for (const key of Object.keys(n)) {
      if (['loc', 'start', 'end', 'range', 'extra', 'errors', 'comments', 'leadingComments', 'trailingComments', 'innerComments', 'typeAnnotation', 'typeParameters', 'returnType'].includes(key)) continue;
      const v = n[key];
      if (Array.isArray(v)) v.forEach((c) => visit(c, n, scope));
      else if (v && typeof v === 'object') visit(v, n, scope);
    }
  };
  visit(parseCode(code, file).program, null, 'top');
  return out.sort((a, b) => a.start - b.start || a.end - b.end);
}

export const applyBreak = (code, b) => code.slice(0, b.start) + b.text + code.slice(b.end);

/** Code that throws as soon as it is loaded, to learn whether the tests load the file at all. */
export function throwOnLoad(code) {
  const boom = `throw new Error('break-it: this file was loaded');`;
  const lines = code.startsWith('#!') ? code.indexOf('\n') + 1 : 0;
  return `${code.slice(0, lines)}${boom}${code.slice(lines)}`;
}

/** At most `max`, spread over files, functions and kinds rather than the first ones found. The same every time. */
export function choose(breaks, max) {
  if (breaks.length <= max) return breaks;
  const order = (b) => createHash('sha256').update(b.id).digest('hex');
  const left = [...breaks].sort((a, b) => order(a).localeCompare(order(b)));
  const seen = { file: {}, scope: {}, kind: {} };
  const count = (b) => [seen.file[b.file] ?? 0, seen.scope[`${b.file}|${b.scope}`] ?? 0, seen.kind[b.kind] ?? 0];
  const picked = [];
  while (picked.length < max) {
    let best = 0;
    for (let i = 1; i < left.length; i++) {
      const [a, b] = [count(left[i]), count(left[best])];
      const d = a[1] - b[1] || a[0] - b[0] || a[2] - b[2];
      if (d < 0) best = i;
    }
    const [b] = left.splice(best, 1);
    seen.file[b.file] = (seen.file[b.file] ?? 0) + 1;
    seen.scope[`${b.file}|${b.scope}`] = (seen.scope[`${b.file}|${b.scope}`] ?? 0) + 1;
    seen.kind[b.kind] = (seen.kind[b.kind] ?? 0) + 1;
    picked.push(b);
  }
  return picked.sort((a, b) => a.file.localeCompare(b.file) || a.start - b.start);
}

// ---------------------------------------------------------------- which code

const slash = (p) => p.replace(/\\/g, '/');

function walk(path, root) {
  if (!existsSync(path)) throw new Error(`No such file or folder: ${path}`);
  const rel = slash(relative(root, resolve(path)));
  if (rel.startsWith('../')) throw new Error(`${path} is outside this folder`);
  if (!statSync(path).isDirectory()) return [rel];
  return readdirSync(path, { withFileTypes: true }).flatMap((e) => {
    const p = join(path, e.name);
    const r = slash(relative(root, resolve(p)));
    if (e.isDirectory()) return NOT_APP.test(`${r}/`) ? [] : walk(p, root);
    return e.isFile() && CODE.test(r) && !NOT_APP.test(r) ? [r] : [];
  });
}

/** file -> set of changed line numbers, from git. */
export function changedLines(diff) {
  const out = new Map();
  let file = null;
  for (const l of diff.split('\n')) {
    if (l.startsWith('+++ ')) file = l.startsWith('+++ b/') ? l.slice(6).trim() : null;
    const m = /^@@ -\S+ \+(\d+)(?:,(\d+))? @@/.exec(l);
    if (m && file) {
      const set = out.get(file) ?? out.set(file, new Set()).get(file);
      for (let i = 0; i < Number(m[2] ?? 1); i++) set.add(Number(m[1]) + i);
    }
  }
  return out;
}

// ---------------------------------------------------------------- breaking and putting back

/** Keeps the original of a file on disk while it is broken, so even a killed run can be undone. */
export class Safe {
  constructor(root) {
    this.root = root;
    this.dir = join(root, '.break-it');
    this.note = join(this.dir, 'broken.json');
  }
  put(file, text) {
    const path = join(this.root, file);
    const original = readFileSync(path);
    mkdirSync(this.dir, { recursive: true });
    writeFileSync(join(this.dir, '.gitignore'), '*\n');
    writeFileSync(this.note, JSON.stringify({ file, pid: process.pid, original: original.toString('base64'), broken: hash(Buffer.from(text)) }));
    writeFileSync(path, text);
  }
  /** The file name put back, or null when nothing was broken. */
  restore() {
    if (!existsSync(this.note)) return null;
    const { file, original, broken } = JSON.parse(readFileSync(this.note, 'utf8'));
    const path = join(this.root, file);
    // Someone edited the broken file: their work is not thrown away.
    if (existsSync(path) && hash(readFileSync(path)) !== broken && hash(readFileSync(path)) !== hash(Buffer.from(original, 'base64'))) {
      const keep = join(this.dir, `${basename(file)}.original`);
      writeFileSync(keep, Buffer.from(original, 'base64'));
      throw new Error(`${file} was edited while it was broken, so it was left alone. Its original is in ${slash(relative(this.root, keep))}; delete ${slash(relative(this.root, this.note))} once you have sorted it out.`);
    }
    writeFileSync(path, Buffer.from(original, 'base64'));
    rmSync(this.dir, { recursive: true, force: true });
    return file;
  }
  /** Another break-it is at work in this folder right now. */
  busy() {
    if (!existsSync(this.note)) return false;
    const { pid } = JSON.parse(readFileSync(this.note, 'utf8'));
    if (pid === process.pid) return false;
    try {
      process.kill(pid, 0);
      return true;
    } catch (err) {
      return err.code === 'EPERM';
    }
  }
}
const hash = (b) => createHash('sha256').update(b).digest('hex');

let running = null;
function killTree(child, signal) {
  try {
    if (process.platform === 'win32') execFileSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' });
    else process.kill(-child.pid, signal);
  } catch {
    // already gone
  }
}

/** One run of the tests. Its own process group, so a server the tests started ends with it. */
function runTests(cmd, cwd, ms) {
  return new Promise((done) => {
    const t0 = Date.now();
    let tail = '';
    let timedOut = false;
    const child = spawn(cmd, { cwd, shell: true, detached: process.platform !== 'win32', stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, BREAK_IT: '1', FORCE_COLOR: '0' } });
    running = child;
    const keep = (d) => (tail = (tail + d).slice(-20_000));
    child.stdout.on('data', keep);
    child.stderr.on('data', keep);
    const timer = ms ? setTimeout(() => { timedOut = true; killTree(child, 'SIGKILL'); }, ms) : null;
    const end = (code) => {
      clearTimeout(timer);
      killTree(child, 'SIGKILL');
      running = null;
      done({ passed: code === 0 && !timedOut, timedOut, ms: Date.now() - t0, tail: tail.replace(/\u001b\[[0-9;]*m/g, '') });
    };
    child.on('error', () => end(1));
    child.on('exit', (code) => end(code));
  });
}

// ---------------------------------------------------------------- the run

export function readArgs(argv) {
  const o = { files: [], only: [], max: 20, repeat: 3 };
  const many = (i) => {
    const got = [];
    while (argv[i + 1] !== undefined && !argv[i + 1].startsWith('--')) got.push(argv[++i]);
    return [got, i];
  };
  const number = (name, v) => {
    const n = Number(v);
    if (!Number.isInteger(n) || n < 1) throw new Error(`${name} needs a whole number from 1, got "${v}"`);
    return n;
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--files' || a === '--only') [o[a.slice(2)], i] = many(i);
    else if (a === '--changed') o.changed = argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[++i] : 'HEAD';
    else if (a === '--test' || a === '--json') {
      if (!argv[i + 1]) throw new Error(`${a} needs a value`);
      o[a.slice(2)] = argv[++i];
    } else if (['--max', '--repeat', '--timeout'].includes(a)) o[a.slice(2)] = number(a, argv[++i]);
    else if (['--list', '--restore', '--help'].includes(a)) o[a.slice(2)] = true;
    else throw new Error(`Unknown option: ${a}`);
  }
  return o;
}

const secs = (ms) => (ms < 90_000 ? `${Math.max(1, Math.round(ms / 1000))} s` : `${Math.round(ms / 60_000)} min`);

export async function main(argv, root = process.cwd(), log = console.log) {
  const o = readArgs(argv);
  if (o.help || !argv.length) return log(HELP), 0;
  const safe = new Safe(root);
  if (safe.busy()) throw new Error('Another break-it run is at work in this folder. Wait for it to finish.');
  const left = safe.restore();
  if (left) log(`Put back ${left}, left broken by a run that was stopped.`);
  if (o.restore) return left || log('Nothing was broken.'), 0;
  if (!o.list && !o.test) throw new Error('--test "<command>" is needed');

  // What to break.
  let lines = null;
  let files = o.files.flatMap((f) => walk(join(root, f), root));
  if (o.changed) {
    const git = (...a) => execFileSync('git', a, { cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
    lines = changedLines(git('diff', '--unified=0', '--no-ext-diff', '--no-color', '--relative', '--src-prefix=a/', '--dst-prefix=b/', o.changed, '--'));
    const wanted = new Set(files);
    files = [...lines.keys()].filter((f) => existsSync(join(root, f)) && CODE.test(f) && !NOT_APP.test(f) && (!wanted.size || wanted.has(f)));
    if (!files.length) throw new Error(`No app code changed since ${o.changed}`);
  }
  // An id says which file it is in, so --only needs no --files.
  if (o.only.length && !files.length) files = o.only.map((id) => id.replace(/:\d+:\d+:\w+$/, ''));
  files = [...new Set(files)];
  if (!files.length) throw new Error('Say what to break: --files <path>... or --changed');

  const code = new Map();
  let all = [];
  for (const f of files) {
    if (!CODE.test(f)) throw new Error(`${f} is not JavaScript or TypeScript`);
    const text = readFileSync(join(root, f), 'utf8');
    code.set(f, text);
    try {
      all.push(...findBreaks(text, f).filter((b) => !lines || [...lines.get(f)].some((l) => l >= b.line && l <= b.endLine)));
    } catch (err) {
      log(`Skipped ${f}: it could not be read as code (${err.message})`);
    }
  }
  if (o.only.length) {
    const gone = o.only.filter((id) => !all.some((b) => b.id === id));
    if (gone.length) throw new Error(`Not in the code any more: ${gone.join(', ')} (ids change when lines move; see --list)`);
    all = all.filter((b) => o.only.includes(b.id));
  }
  if (!all.length) throw new Error('Found nothing to break there');
  const picked = o.only.length ? all : choose(all, o.max);
  if (o.list) {
    for (const b of picked) log(`${b.id}\n    ${b.what}`);
    log(`\n${picked.length} of ${all.length} possible breaks.`);
    return 0;
  }

  const stop = (signal) => {
    if (running) killTree(running, 'SIGKILL');
    try {
      safe.restore();
    } catch (err) {
      console.error(err.message);
    }
    process.exit(signal === 'SIGINT' ? 130 : 143);
  };
  for (const s of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(s, stop);

  // 1. The tests must pass, every time, on the working app: otherwise a failure later means nothing.
  let slowest = 0;
  for (let i = 1; i <= o.repeat; i++) {
    const r = await runTests(o.test, root, o.timeout && o.timeout * 1000);
    if (!r.passed) {
      log(`The tests ${r.timedOut ? 'ran out of time' : 'failed'} on the working app (run ${i} of ${o.repeat})${i > 1 ? ': they are flaky' : ''}. Fix that first.\n\n${r.tail.trim().split('\n').slice(-30).join('\n')}`);
      return 2;
    }
    slowest = Math.max(slowest, r.ms);
  }
  const limit = o.timeout ? o.timeout * 1000 : slowest * 3 + 10_000;
  const used = [...new Set(picked.map((b) => b.file))];
  log(`Tests pass ${o.repeat} of ${o.repeat} times on the working app. Trying ${picked.length} of ${all.length} possible breaks, about ${secs(slowest * (picked.length + used.length + 1))}.\n`);

  const tryWith = async (file, text) => {
    safe.put(file, text);
    try {
      return await runTests(o.test, root, limit);
    } finally {
      safe.restore();
    }
  };

  // 2. Do the tests load each file at all? If a file that only throws changes nothing, a "missed" there would be a lie.
  const notLoaded = [];
  for (const f of used) if ((await tryWith(f, throwOnLoad(code.get(f)))).passed) notLoaded.push(f);
  for (const f of notLoaded) log(`NOT RUN  ${f}\n         These tests pass even when this file only throws an error. Either they never use it, or they use a built copy or a server that was already running.`);

  // 3. One break at a time.
  const results = [];
  for (const b of picked) {
    if (notLoaded.includes(b.file)) {
      results.push({ ...b, result: 'not_run' });
      continue;
    }
    const r = await tryWith(b.file, applyBreak(code.get(b.file), b));
    const result = r.passed ? 'missed' : 'caught';
    results.push({ ...b, result, timedOut: r.timedOut, output: r.passed ? undefined : r.tail.trim().split('\n').slice(-15).join('\n') });
    log(`${r.passed ? 'MISSED ' : 'caught '}  ${b.id}\n         ${b.what}${r.timedOut ? ' (the tests hung)' : ''}`);
  }

  // 4. Everything back, and the tests still pass: if not, the failures above may have had another cause.
  const after = await runTests(o.test, root, limit);
  const n = (k) => results.filter((r) => r.result === k).length;
  const judged = n('caught') + n('missed');
  if (o.json) {
    const clean = results.map(({ start: _s, end: _e, text: _t, scope: _c, ...r }) => r);
    writeFileSync(resolve(root, o.json), `${JSON.stringify({ test: o.test, caught: n('caught'), missed: n('missed'), notRun: n('not_run'), possible: all.length, reliable: after.passed, results: clean }, null, 1)}\n`);
  }
  log(`\n${judged ? `Caught ${n('caught')} of ${judged} breaks (${Math.round((100 * n('caught')) / judged)}%).` : 'No break could be judged.'}${n('not_run') ? ` ${n('not_run')} more are in files these tests never load.` : ''}`);
  if (!after.passed) {
    log('The tests fail now that everything is back in place, so do not trust this result: something else changed or the tests are flaky.');
    return 2;
  }
  if (!judged) return 2;
  return n('missed') || n('not_run') ? 1 : 0;
}

if (process.argv[1] && existsSync(process.argv[1]) && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))) {
  main(process.argv.slice(2)).then(
    (code) => process.exit(code),
    (err) => {
      console.error(err.message);
      process.exit(2);
    },
  );
}
