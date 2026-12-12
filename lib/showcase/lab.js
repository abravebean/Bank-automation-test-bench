// /api/showcase: the live Bug Lab behind the public showcase page (public/showcase/).
//
// Everything here is real and runs on this server, with no API key and no cost:
//   GET /catalog      the seeded bugs, the probe that checks each one, and the real code
//                     lines each bug switch changes (read from the source files at start-up)
//   GET /lab/:id      plants one bug: starts a clean sandbox bank and a mutant one with only
//                     that bug on, runs the bug's probe against both, and streams every
//                     request, response and verdict as Server-Sent Events
//   GET /race         the double-spend race: 20 transfers fired at once at a fresh $1,000
//                     account, then the ledger's integrity check, streamed the same way
//   GET /replays      the scripted QA and red-team agents' recorded runs and their scores
//   GET /stats        counters since the server started
//   GET /matrix       the mutation kill matrix: all 20 probes against the clean bank and each
//                     of the 20 single-bug mutants, 420 live runs in worker threads
//   GET /matrix/last  the last complete matrix, for a page that finds the arena busy
//   GET /suite?bugs=  all 20 probes against one mutant with any mix of bugs planted
//   GET /fuzz         a blind differential fuzzer hunts a secretly planted bug, shrinks what it
//                     finds to a minimal repro and writes a regression test (?seed= replays)
//
// Sandboxes are throwaway in-process banks on 127.0.0.1 (lib/showcase/sandbox.js): visitors
// never touch the public bank's state. Only mounted when SHOWCASE=true and no BUG_PROFILE is
// set (see server.js), because these responses name the seeded bugs.
const express = require('express');
const fs = require('fs');
const path = require('path');
const { startBank } = require('./sandbox');
const { PROBES, TracedClient, probeContext } = require('./probes');
const { BUG } = require('../demo-bank/bugs');
const { MUTATIONS } = require('../demo-bank/ui-mutations');
const os = require('os');
const { runInWorkers } = require('./arena');
const { createReportRouter } = require('./report');
const { parseBugProfile, ALL_BUG_IDS } = require('../demo-bank/bugs');

// Bugs the blind fuzzer can be pointed at: every bug you can see through the HTTP API.
// (F10-F12 and A07 only change what the browser draws.)
const FUZZABLE = ['F01', 'F02', 'F03', 'F04', 'F05', 'F06', 'F07', 'F08', 'F09', 'A01', 'A02', 'A03', 'A04', 'A05', 'A06', 'A08'];

const ROOT = path.join(__dirname, '..', '..');
const RESULTS_DIR = path.join(ROOT, 'docs', 'bug-hunt', 'results');
const SOURCE_FILES = ['lib/demo-bank/bank.js', 'lib/ask-ledger/chatbot.js', 'lib/ask-ledger/tools.js', 'lib/ask-ledger/prompt.js'];

/** The real lines each bug switch guards: [{ file, line, code: [{ n, text, hit }] }]. */
function plantSites(id) {
  const name = Object.keys(BUG).find((k) => BUG[k] === id);
  const sites = [];
  for (const rel of SOURCE_FILES) {
    const lines = fs.readFileSync(path.join(ROOT, rel), 'utf8').split('\n');
    lines.forEach((text, i) => {
      if (!text.includes(`BUG.${name}`) || sites.length >= 2) return;
      const from = Math.max(0, i - 1);
      const to = Math.min(lines.length, i + 2);
      sites.push({ file: rel, line: i + 1, code: lines.slice(from, to).map((t, j) => ({ n: from + j + 1, text: t, hit: from + j === i })) });
    });
  }
  for (const m of MUTATIONS.filter((x) => x.bug === id)) {
    sites.push({ file: `public/bank/${m.file}`, diff: { before: m.find.trimEnd(), after: m.replace.trimEnd() || '(line removed)' } });
  }
  return sites;
}

const MANIFEST = path.join(ROOT, 'bugs', 'manifest.json');

function catalog(manifestPath = MANIFEST) {
  if (!fs.existsSync(manifestPath)) {
    // The Docker image leaves bugs/ out on purpose (.dockerignore), so the answer key never
    // ships inside it. A container that runs the showcase mounts the file instead.
    throw new Error(`SHOWCASE needs ${path.relative(ROOT, manifestPath)}, which this build does not include. Mount it read-only, e.g. docker run -v "$PWD/bugs/manifest.json:/app/bugs/manifest.json:ro" ...`);
  }
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  const probeLines = fs.readFileSync(path.join(__dirname, 'probes.js'), 'utf8').split('\n');
  return manifest.bugs.map((b) => ({
    id: b.id,
    title: b.title,
    category: b.category,
    subcategory: b.subcategory,
    severity: b.severity,
    surface: b.surface,
    requirement: b.requirement,
    expected: b.expected,
    actual: b.actual,
    check: PROBES[b.id]?.check,
    probe: { file: 'lib/showcase/probes.js', line: probeLines.findIndex((l) => l.startsWith(`  ${b.id}: {`)) + 1 },
    sites: plantSites(b.id),
  }));
}

/** The latest recorded scripted run of each agent kind, trimmed for the page. */
function replays() {
  if (!fs.existsSync(RESULTS_DIR)) return [];
  const dirs = fs.readdirSync(RESULTS_DIR).sort();
  return ['functional', 'redteam'].flatMap((kind) => {
    const dir = dirs.filter((d) => d.endsWith(`-${kind}-scripted`)).pop();
    const file = dir && path.join(RESULTS_DIR, dir, 'run-1', 'scored.json');
    if (!file || !fs.existsSync(file)) return [];
    const run = JSON.parse(fs.readFileSync(file, 'utf8'));
    const cut = (s, n) => (String(s).length > n ? `${String(s).slice(0, n)}…` : String(s));
    return [{
      agent: kind,
      model: run.model,
      bugProfile: run.bugProfile,
      recordedAt: run.createdAt,
      wallMs: run.wallMs,
      trace: run.trace.map((s) => ({
        step: s.step,
        at: s.at,
        calls: s.calls.map((c) => ({ tool: c.tool, input: cut(JSON.stringify(c.input), 300), output: cut(c.output, 360), isError: c.isError })),
      })),
      findings: run.findings.map((f) => ({ id: f.id, summary: f.summary, severity: f.severity, category: f.category, step: f.step, expected: f.expected_result, actual: f.actual_result })),
      scores: {
        bugsInScope: run.scores.bugsInScope,
        found: run.scores.found,
        recall: run.scores.recall,
        precision: run.scores.precision,
        costUsd: run.scores.costUsd,
        foundBugIds: run.scores.foundBugIds,
        missedBugIds: run.scores.missedBugIds,
        matches: run.scores.matches,
      },
    }];
  });
}

/** One SSE stream: send(event) writes one event; end() closes it. */
function openStream(res) {
  res.writeHead(200, {
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no',
  });
  const t0 = Date.now();
  let open = true;
  res.on('close', () => (open = false));
  return {
    get open() {
      return open;
    },
    send(event) {
      if (open) res.write(`data: ${JSON.stringify({ t: Date.now() - t0, ...event })}\n\n`);
    },
    end() {
      if (open) res.end();
    },
  };
}

function createShowcaseRouter({ maxConcurrentJobs = 4, jobTimeoutMs = 20_000, manifestPath = MANIFEST, maxArenaJobs = 2, arenaTimeoutMs = 90_000, matrixWorkers } = {}) {
  const router = express.Router();
  const stats = { since: new Date().toISOString(), labRuns: 0, bugsCaught: 0, cleanPasses: 0, races: 0, requests: 0, matrixRuns: 0, suiteRuns: 0, fuzzRuns: 0, fuzzFinds: 0, liveTests: 0 };
  let running = 0;
  const cachedCatalog = catalog(manifestPath);
  const cachedReplays = replays();

  router.use((req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
  });

  // "Try it on your site": a report card for a site the visitor owns (lib/showcase/report.js).
  router.use('/report', createReportRouter());

  router.get('/catalog', (req, res) => res.json({ bugs: cachedCatalog }));
  router.get('/replays', (req, res) => res.json({ replays: cachedReplays }));
  router.get('/stats', (req, res) => res.json({ ...stats, running }));

  // Each job starts one or two throwaway banks; cap how many run at once.
  const job = (fn) => async (req, res) => {
    if (running >= maxConcurrentJobs) return res.status(503).set('Retry-After', '2').json({ error: 'The lab is busy. Try again in a moment.' });
    running++;
    const stream = openStream(res);
    const banks = [];
    const timer = setTimeout(() => {
      stream.send({ type: 'error', error: 'Timed out' });
      stream.end();
    }, jobTimeoutMs);
    try {
      await fn(req, stream, async (profile) => {
        const bank = await startBank(profile);
        banks.push(bank);
        return bank;
      });
    } catch (err) {
      console.error('showcase job failed:', err);
      stream.send({ type: 'error', error: 'The run failed on the server' });
    } finally {
      clearTimeout(timer);
      running--;
      await Promise.all(banks.map((b) => b.close().catch(() => {})));
      stream.end();
    }
  };

  router.get('/lab/:id', (req, res, next) => {
    if (!PROBES[req.params.id]) return res.status(404).json({ error: 'No such bug' });
    next();
  }, job(async (req, stream, start) => {
    const id = req.params.id;
    stats.labRuns++;
    stream.send({ type: 'plant', bug: id });
    const [clean, mutant] = await Promise.all([start('off'), start(id)]);
    stream.send({ type: 'ready', lanes: { clean: 'BUG_PROFILE=off', mutant: `BUG_PROFILE=${id}` } });
    const runLane = async (lane, bank) => {
      const emit = (e) => {
        if (e.type === 'response') stats.requests++;
        stream.send({ lane, ...e });
      };
      const verdict = await PROBES[id].run(probeContext(bank, emit));
      stream.send({ lane, type: 'verdict', ...verdict });
      return verdict;
    };
    // The two lanes run one after the other so each lane's requests stay in order on screen.
    const c = await runLane('clean', clean);
    const m = await runLane('mutant', mutant);
    if (m.caught) stats.bugsCaught++;
    if (!c.caught) stats.cleanPasses++;
    stream.send({ type: 'done', bug: id, cleanPasses: !c.caught, mutantCaught: m.caught });
  }));

  router.get('/race', job(async (req, stream, start) => {
    const N = 20;
    stats.races++;
    const bank = await start('off');
    const setup = new TracedClient(bank.api, (e) => stream.send({ lane: 'setup', ...e }), 'test-harness');
    const { data: customer } = await setup.call('POST', '/test/customers', { name: 'Race Test', checkingCents: 100_000, savingsCents: 0 });
    const c = new TracedClient(bank.api, (e) => stream.send({ lane: 'setup', ...e }), customer.username);
    await c.login(customer.username, customer.password);
    const { checking, savings } = await c.accounts();
    const before = await setup.call('GET', '/test/integrity');
    stream.send({ type: 'start', transfers: N, amount: '$100.00', balance: checking.balance, balanceCents: checking.balanceCents });
    const racer = new TracedClient(bank.api, () => {}, customer.username);
    racer.cookie = c.cookie;
    await Promise.all(Array.from({ length: N }, async (_, i) => {
      stream.send({ type: 'fire', i });
      const started = Date.now();
      const { status, data } = await racer.transfer(checking.id, savings.id, '100.00', {}, { 'Idempotency-Key': `race-${i}-${Date.now()}` });
      stats.requests++;
      stream.send({ type: 'land', i, status, ms: Date.now() - started, balance: data.balances?.[checking.id]?.balance, error: data.error });
    }));
    const after = await c.accounts();
    const integrity = await setup.call('GET', '/test/integrity');
    stream.send({
      type: 'done',
      finalBalance: after.checking.balance,
      finalBalanceCents: after.checking.balanceCents,
      holdingsBefore: before.data.totalHoldingsCents,
      holdingsAfter: integrity.data.totalHoldingsCents,
      ledgerMismatches: integrity.data.ledgerMismatches,
    });
  }));

  // ------------------------------------------------------------------ the arena (worker threads)
  let arenaRunning = 0;
  let lastMatrix = null;
  const titles = Object.fromEntries(cachedCatalog.map((b) => [b.id, b.title]));
  const workerCount = matrixWorkers ?? Math.max(1, Math.min(3, os.cpus().length - 1));

  /** plan(req) -> { job, shards, start, onEvent?, finish? } or { error, status }. */
  const arena = (plan) => (req, res) => {
    const p = plan(req);
    if (p.error) return res.status(p.status ?? 400).json({ error: p.error });
    if (arenaRunning >= maxArenaJobs) return res.status(503).set('Retry-After', '5').json({ error: 'The arena is busy. Try again in a moment.' });
    arenaRunning++;
    const stream = openStream(res);
    stream.send(p.start);
    const { done, stop } = runInWorkers(p.job, p.shards, (e) => {
      if (e.type === 'req') stats.requests++;
      if (e.type === 'cell') stats.liveTests++;
      p.onEvent?.(e);
      stream.send(e);
    }, { timeoutMs: arenaTimeoutMs });
    res.on('close', stop);
    done.then(() => p.finish?.(stream)).catch(() => {}).finally(() => {
      arenaRunning--;
      stream.end();
    });
  };

  router.get('/matrix', arena(() => {
    stats.matrixRuns++;
    const rows = ['off', ...ALL_BUG_IDS];
    const shards = Array.from({ length: workerCount }, (_, w) => ({ rows: rows.filter((_, i) => i % workerCount === w) }));
    const t0 = Date.now();
    const cells = [];
    return {
      job: 'suite',
      shards,
      start: { type: 'start', rows, probes: ALL_BUG_IDS, workers: workerCount, runs: rows.length * ALL_BUG_IDS.length },
      onEvent: (e) => e.type === 'cell' && cells.push({ row: e.row, probe: e.probe, caught: e.caught, ms: e.ms, requests: e.requests }),
      finish: (stream) => {
        const ms = Date.now() - t0;
        if (cells.length === rows.length * ALL_BUG_IDS.length) lastMatrix = { at: new Date().toISOString(), ms, workers: workerCount, rows, probes: ALL_BUG_IDS, cells };
        stream.send({ type: 'done', ms, cells: cells.length });
      },
    };
  }));
  router.get('/matrix/last', (req, res) => (lastMatrix ? res.json(lastMatrix) : res.status(204).end()));

  router.get('/suite', arena((req) => {
    let bugs;
    try {
      bugs = parseBugProfile(String(req.query.bugs ?? '')).ids();
    } catch (err) {
      return { error: err.message };
    }
    if (!bugs.length) return { error: 'Plant at least one bug: ?bugs=F01,F06' };
    stats.suiteRuns++;
    const profile = bugs.join(',');
    let caught = 0;
    return {
      job: 'suite',
      shards: [{ rows: [profile] }],
      start: { type: 'start', planted: bugs, probes: ALL_BUG_IDS },
      onEvent: (e) => e.type === 'cell' && e.caught && caught++,
      finish: (stream) => stream.send({ type: 'done', planted: bugs, probesFiring: caught, killed: bugs.length > 0 && caught > 0 }),
    };
  }));

  router.get('/fuzz', arena((req) => {
    const seed = req.query.seed === undefined ? Math.floor(Math.random() * 1_000_000) : Number(req.query.seed);
    if (!Number.isSafeInteger(seed) || seed < 0 || seed > 2 ** 31) return { error: 'seed must be a whole number from 0 to 2147483648' };
    const asked = req.query.bug === undefined ? null : String(req.query.bug).toUpperCase();
    if (asked && !FUZZABLE.includes(asked)) return { error: `bug must be one of ${FUZZABLE.join(', ')}` };
    // The planted bug is picked from the seed, so ?seed= alone replays the exact same hunt.
    const bug = asked ?? FUZZABLE[seed % FUZZABLE.length];
    stats.fuzzRuns++;
    let found = false;
    return {
      job: 'fuzz',
      shards: [{ profile: bug, seed, maxCases: 150 }],
      start: { type: 'start', seed, pool: FUZZABLE.length, secret: !asked },
      onEvent: (e) => {
        if (e.type === 'minimal') found = true;
      },
      finish: (stream) => {
        if (found) stats.fuzzFinds++;
        stream.send({ type: 'reveal', bug, title: titles[bug], found });
      },
    };
  }));

  return router;
}

module.exports = { createShowcaseRouter, catalog, replays, plantSites, FUZZABLE };
