require('dotenv').config();
// Lets the dashboard tests in /tests load the TypeScript Page Object (playwright/pages/LoginPage.ts).
require('tsx/cjs');
const express = require('express');
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const db = require('./lib/db');
const { createBankRouter } = require('./lib/demo-bank/router');
const { parseBugProfile } = require('./lib/demo-bank/bugs');
const { parseGeneratedBugs } = require('./lib/demo-bank/generated-bugs');
const { createBugHuntRouter } = require('./lib/bug-hunt/dashboard-router');
const { createShowcaseRouter } = require('./lib/showcase/lab');
const { servePracticeBank } = require('./lib/showcase/practice-bank');
const { trustProxySetting } = require('./lib/trust-proxy');
const { runWithTimeout } = require('./lib/run-with-timeout');
const { RunQueue, withRunSlot: withSlot } = require('./lib/run-queue');
const { Recorder, listRecordings, readRecording, deleteRecording, existingFileFor, recordingsDir, BROWSERS, DEVICES } = require('./lib/recorder');

const PORT = process.env.PORT || 3000;

// Dashboard test runs: each one opens a browser, so they run one at a time with a short queue.
const runQueue = new RunQueue({
  maxConcurrent: Number(process.env.MAX_CONCURRENT_RUNS) || 1,
  maxQueued: process.env.MAX_QUEUED_RUNS === undefined ? 3 : Number(process.env.MAX_QUEUED_RUNS),
});

// The built-in Ledgerline demo bank, always on this server (used by the Banking dashboard tests).
process.env.LEDGERLINE_URL = `http://localhost:${PORT}/bank/`;

// No bank configured? Point the dashboard's tests at the built-in Ledgerline demo bank,
// so a fresh clone works with no setup. A BANK_URL in .env always wins.
if (!process.env.BANK_URL) {
  process.env.BANK_URL = `http://localhost:${PORT}/bank/`;
  process.env.BANK_USERNAME = 'demo_user';
  process.env.BANK_PASSWORD = 'demo_pass';
}
const TESTS_DIR = path.join(__dirname, 'tests');
const TEST_TIMEOUT_MS = 45000;

const app = express();
app.disable('x-powered-by');

// Behind a reverse proxy or load balancer that terminates HTTPS, set TRUST_PROXY (e.g. "1"
// for one proxy hop) so req.secure and req.ip come from X-Forwarded-*. Off by default:
// without a proxy those headers could be forged by any client.
const trustProxy = trustProxySetting(process.env.TRUST_PROXY);
if (trustProxy !== undefined) app.set('trust proxy', trustProxy);

// Baseline security headers on every response (no extra dependency needed for these).
app.use((req, res, next) => {
  res.set({
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'no-referrer',
    'Cross-Origin-Opener-Policy': 'same-origin',
    // HSTS: browsers ignore it on plain HTTP (localhost), so it only takes effect on the live HTTPS site.
    // One year, this host only (no includeSubDomains/preload, so other kevinvtran.dev sites are unaffected).
    'Strict-Transport-Security': 'max-age=31536000',
  });
  next();
});

// Content Security Policy for the dashboard, showcase and compliance pages (found missing by the
// ZAP baseline scan). The bank sets its own, stricter one in lib/demo-bank/router.js. Scripts are
// files only; inline styles are allowed because the showcase pages use style attributes.
const SITE_CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "font-src 'self' https://fonts.gstatic.com",
  "img-src 'self' data:",
  "media-src 'self'",
  "connect-src 'self'",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join('; ');
app.use((req, res, next) => {
  res.set('Content-Security-Policy', SITE_CSP);
  next();
});

// Ledgerline: the fictional demo bank used as the system under test (http://localhost:3000/bank/).
// BUG_PROFILE (see lib/demo-bank/bugs.js) turns it into the "mutant bank" for the Bug Hunt benchmark.
const bugProfile = parseBugProfile(process.env.BUG_PROFILE);
if (bugProfile.size) console.warn(`Ledgerline BUG_PROFILE: ${bugProfile.size} seeded defect(s) ON (${bugProfile.ids().join(', ')})`);
// GENERATED_BUGS (lib/demo-bank/generated-bugs.js): bugs planted by the Bug Hunt arena. Only
// the count is logged: the operator names would tell anyone reading the log what to look for.
const generatedBugs = parseGeneratedBugs(process.env.GENERATED_BUGS);
if (generatedBugs.size) console.warn(`Ledgerline GENERATED_BUGS: ${generatedBugs.size} planted defect(s) ON`);
app.use('/bank', createBankRouter({ bugs: bugProfile, generated: generatedBugs }));

// SHOWCASE=true (the public site): the animated Bug Lab is the home page, at /showcase/, with
// its live API at /api/showcase. It names the seeded bugs, so it is never on a server running
// seeded bugs, and agent runs (lib/bug-hunt/target.js) always set SHOWCASE=false.
// If it can't start (e.g. the answer key isn't in this build), the bank still serves.
let showcaseRouter = null;
if (process.env.SHOWCASE === 'true' && !bugProfile.size && !generatedBugs.size) {
  try {
    showcaseRouter = createShowcaseRouter();
  } catch (err) {
    console.error(`Showcase is OFF: ${err.message}`);
  }
}
if (showcaseRouter || process.env.LEDGERLINE_ONLY !== 'true') app.get('/showcase/learn/bank', servePracticeBank);
if (showcaseRouter) {
  app.use('/api/showcase', showcaseRouter);
  app.use('/showcase', express.static(path.join(__dirname, 'public', 'showcase')));
  app.get('/', (req, res) => res.redirect('/showcase/'));
}

// Bug Hunt agent runs (lib/bug-hunt/target.js) set LEDGERLINE_ONLY: the server is then just
// the bank. The dashboard, its APIs, the compliance report and Bug Hunt results (which name
// the seeded bugs) are not served, so an agent on this origin can't read them.
if (process.env.LEDGERLINE_ONLY === 'true') {
  app.get('/', (req, res) => res.redirect('/bank/'));
  app.use((req, res) => res.status(404).json({ error: 'Not found' }));
}

app.use(express.static(path.join(__dirname, 'public')));

// Bug Hunt results for the dashboard tab (public/bug-hunt.html). Off on a server running
// seeded bugs: an agent testing that server must not be able to read which bugs exist.
if (!bugProfile.size && !generatedBugs.size) app.use('/api/bug-hunt', createBugHuntRouter());

// Latest compliance evidence report (created by any Playwright run: npm run test:compliance).
const COMPLIANCE_DIR = path.join(__dirname, 'compliance-report');
app.use('/compliance', express.static(COMPLIANCE_DIR));
app.get('/compliance', (req, res) => {
  res.status(404).type('html').send(`<!DOCTYPE html><html lang="en"><head><meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1"><title>Compliance report · Test Bench</title>
    <link rel="stylesheet" href="/style.css"></head><body><div class="wrap"><header>
    <nav class="site-nav" aria-label="Main"><a href="/">Tests</a><a href="/recorder.html">Recorder</a><a href="/bug-hunt.html">Bug Hunt</a>
    <a href="/compliance/" aria-current="page">Compliance report</a></nav><h1>Compliance report</h1></header>
    <main><p>No report yet. Run <code>npm run test:compliance</code>, then reload this page.</p></main></div></body></html>`);
});
const jsonBody = express.json();
app.use((req, res, next) => (req.path === '/api/site-scan' ? next() : jsonBody(req, res, next))); // site scan takes up to 5 MB of pasted HTML

function loadTests() {
  return fs
    .readdirSync(TESTS_DIR)
    .filter((f) => f.endsWith('.test.js'))
    .map((f) => {
      delete require.cache[require.resolve(path.join(TESTS_DIR, f))];
      const mod = require(path.join(TESTS_DIR, f));
      return { file: f, ...mod };
    });
}


app.get('/api/health', async (req, res) => {
  res.json({ status: 'ok', database: await db.ping(), runs: runQueue.snapshot() });
});

app.get('/api/tests', (req, res) => {
  const tests = loadTests().map(({ name, description, engine, area }) => ({
    name,
    description,
    engine: engine || 'selenium',
    area: area || 'Other',
  }));
  res.json(tests);
});

// Run history (needs DATABASE_URL). 503 tells the client the feature is off, not broken.
function requireDb(req, res, next) {
  if (!db.isEnabled()) {
    return res.status(503).json({ error: 'Run history is disabled: DATABASE_URL is not set' });
  }
  next();
}

app.get('/api/runs', requireDb, async (req, res) => {
  const limit = req.query.limit === undefined ? 20 : Number(req.query.limit);
  if (!Number.isInteger(limit) || limit < 1 || limit > 100) {
    return res.status(400).json({ error: 'limit must be an integer from 1 to 100' });
  }
  const testName = typeof req.query.test === 'string' ? req.query.test : undefined;
  try {
    res.json(await db.listRuns({ limit, testName }));
  } catch (err) {
    res.status(500).json({ error: 'Could not read run history' });
  }
});

app.get('/api/stats', requireDb, async (req, res) => {
  try {
    res.json(await db.getStats());
  } catch (err) {
    res.status(500).json({ error: 'Could not compute stats' });
  }
});

// Playwright Test runs (local and CI), saved by playwright/reporters/db-reporter.ts.
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

app.get('/api/suite-runs', requireDb, async (req, res) => {
  const limit = req.query.limit === undefined ? 20 : Number(req.query.limit);
  if (!Number.isInteger(limit) || limit < 1 || limit > 100) {
    return res.status(400).json({ error: 'limit must be an integer from 1 to 100' });
  }
  try {
    res.json(await db.listSuiteRuns({ limit }));
  } catch (err) {
    res.status(500).json({ error: 'Could not read suite runs' });
  }
});

app.get('/api/suite-runs/:id', requireDb, async (req, res) => {
  if (!UUID.test(req.params.id)) return res.status(400).json({ error: 'id must be a UUID' });
  try {
    const run = await db.getSuiteRun(req.params.id);
    if (!run) return res.status(404).json({ error: 'Suite run not found' });
    res.json(run);
  } catch (err) {
    res.status(500).json({ error: 'Could not read suite run' });
  }
});

// ---------------------------------------------------------------------------
// Recorder: Playwright Codegen driven from the dashboard.
// These routes start processes and write files, so they only answer requests
// from this machine. On a public deployment they return 403.
// ---------------------------------------------------------------------------
const recorder = new Recorder();

function localOnly(req, res, next) {
  const ip = req.socket.remoteAddress || '';
  const isLocal = ip === '127.0.0.1' || ip === '::1' || ip === '::ffff:127.0.0.1';
  if (process.env.RECORDER_ENABLED === 'false' || !isLocal) {
    return res.status(403).json({ error: 'The recorder only runs on your own machine (localhost)' });
  }
  next();
}

// Site scan (Bug Hunt tab): find bugs on any website from a link or pasted HTML.
// It opens a browser and fetches any URL you give it, so like the recorder it only
// answers this machine (a public server must not fetch URLs for strangers).
let siteScanBusy = false;
app.post('/api/site-scan', express.json({ limit: '5mb' }), async (req, res) => {
  const ip = req.socket.remoteAddress || '';
  if (!['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(ip)) {
    return res.status(403).json({ error: 'Site scan only runs on your own machine (localhost). Use npm run scan instead.' });
  }
  const { url, html, baseUrl, pages, uiOnly } = req.body || {};
  if (!url && !html) return res.status(400).json({ error: 'Give a url or some html' });
  if (url && !/^https?:\/\//i.test(url)) return res.status(400).json({ error: 'url must start with http:// or https://' });
  if (siteScanBusy) return res.status(429).json({ error: 'A scan is already running; try again in a moment' });
  siteScanBusy = true;
  // Streams newline-delimited JSON: {"progress": "..."} lines while it works, then {"report": {...}}.
  res.type('application/x-ndjson');
  const send = (obj) => res.write(`${JSON.stringify(obj)}\n`);
  try {
    const { scanSite } = require('./lib/site-scan');
    const target = url ? { url, pages: Math.min(Math.max(Number(pages) || 1, 1), 10) } : { html: String(html), baseUrl };
    const annotate = Math.min(Math.max(Number(req.body.pictures) || 10, 0), 30);
    const report = await scanSite(target, { uiOnly: Boolean(uiOnly), annotate, onProgress: (m) => send({ progress: m }) });
    send({ report });
  } catch (err) {
    send({ error: String(err.message).split('\n')[0] });
  } finally {
    res.end();
    siteScanBusy = false;
  }
});

function sendError(res, err) {
  res.status(err.status || 500).json({ error: err.message });
}

app.get('/api/recorder', localOnly, (req, res) => {
  res.json({
    ...recorder.snapshot(),
    defaults: { url: process.env.BANK_URL || '', browsers: BROWSERS, devices: DEVICES.filter(Boolean) },
  });
});

// Server-Sent Events: the page gets every change to the recording as it happens.
app.get('/api/recorder/events', localOnly, (req, res) => {
  res.writeHead(200, {
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache',
    Connection: 'keep-alive',
  });
  const send = (snap) => res.write(`data: ${JSON.stringify(snap)}\n\n`);
  send(recorder.snapshot());
  recorder.on('update', send);
  const keepAlive = setInterval(() => res.write(': ping\n\n'), 15000);
  req.on('close', () => {
    clearInterval(keepAlive);
    recorder.off('update', send);
  });
});

app.post('/api/recorder/start', localOnly, (req, res) => {
  const { name, url, browser, device } = req.body || {};
  try {
    res.status(201).json(recorder.start({ name, url: url || process.env.BANK_URL, browser, device: device || '' }));
  } catch (err) {
    sendError(res, err);
  }
});

app.post('/api/recorder/stop', localOnly, (req, res) => {
  try {
    recorder.stop();
    res.status(202).json({ ok: true });
  } catch (err) {
    sendError(res, err);
  }
});

app.post('/api/recorder/save', localOnly, (req, res) => {
  try {
    res.status(201).json(recorder.save(req.body || {}));
  } catch (err) {
    sendError(res, err);
  }
});

app.post('/api/recorder/discard', localOnly, (req, res) => {
  recorder.discard();
  res.json({ ok: true });
});

app.get('/api/recordings', localOnly, (req, res) => res.json(listRecordings()));

app.get('/api/recordings/:name', localOnly, (req, res) => {
  try {
    res.json(readRecording(req.params.name));
  } catch (err) {
    sendError(res, err);
  }
});

app.delete('/api/recordings/:name', localOnly, (req, res) => {
  try {
    deleteRecording(req.params.name);
    res.status(204).end();
  } catch (err) {
    sendError(res, err);
  }
});

// Run a saved recording with Playwright Test and stream its output, same format as the dashboard tests.
app.post('/api/recordings/:name/run', localOnly, (req, res) => {
  let file;
  try {
    file = readRecording(req.params.name) && existingFileFor(req.params.name);
  } catch (err) {
    return sendError(res, err);
  }
  const name = req.params.name;
  withRunSlot(req, res, name, () => runRecording(name, file, res)).then(() => res.end());
});

function runRecording(name, file, res) {
  return new Promise((resolve) => {
    const start = Date.now();
    const child = spawn(
      'npx',
      ['playwright', 'test', '-c', path.join(__dirname, 'playwright', 'recorded.config.ts'), path.basename(file), '--reporter=list'],
      { env: { ...process.env, RECORDINGS_DIR: recordingsDir(), FORCE_COLOR: '0' }, shell: process.platform === 'win32' }
    );
    let output = '';
    const onData = (chunk) => {
      output += chunk;
      chunk
        .toString()
        .split('\n')
        .map((l) => l.trimEnd())
        .filter((l) => l.trim())
        .forEach((message) => writeEvent(res, { type: 'log', test: name, message }));
    };
    child.stdout.on('data', onData);
    child.stderr.on('data', onData);
    child.on('close', (code) => {
      const skipped = /\d+ skipped/.test(output) && !/\d+ passed/.test(output);
      writeEvent(res, {
        type: 'result',
        name,
        passed: code === 0 && !skipped,
        message: code !== 0 ? 'Failed: see the log above' : skipped ? 'Skipped: BANK_URL is not set' : 'Passed',
        durationMs: Date.now() - start,
      });
      resolve();
    });
  });
}


/** Runs fn() in a run slot, streaming NDJSON (429 before streaming when the queue is full). */
function withRunSlot(req, res, label, fn) {
  return withSlot(runQueue, res, {
    start: () => startStream(res),
    queued: () => writeEvent(res, { type: 'log', test: label, message: 'Queued: waiting for another run to finish' }),
  }, fn);
}

function startStream(res) {
  res.writeHead(200, {
    'Content-Type': 'application/x-ndjson',
    'Cache-Control': 'no-cache',
    Connection: 'keep-alive',
  });
}

function writeEvent(res, event) {
  res.write(JSON.stringify(event) + '\n');
}

async function runTestStreaming(test, res) {
  const start = Date.now();
  const log = (message) => writeEvent(res, { type: 'log', test: test.name, message });

  let result;
  try {
    const message = await runWithTimeout((signal) => test.run(log, signal), TEST_TIMEOUT_MS);
    result = { name: test.name, passed: true, message: message || 'Passed' };
  } catch (err) {
    result = { name: test.name, passed: false, message: err.message };
  }
  result.durationMs = Date.now() - start;

  // Save to Postgres; a database problem is logged but never fails the test.
  let runId = null;
  try {
    runId = await db.recordRun({ ...result, engine: test.engine || 'selenium' });
  } catch (err) {
    console.error('Could not record run:', err.message);
  }

  writeEvent(res, { type: 'result', ...result, ...(runId ? { runId } : {}) });
}

app.post('/api/tests/:name/run', async (req, res) => {
  const tests = loadTests();
  const test = tests.find((t) => t.name === req.params.name);
  if (!test) {
    return res.status(404).json({ name: req.params.name, passed: false, message: 'Test not found' });
  }

  await withRunSlot(req, res, test.name, () => runTestStreaming(test, res));
  res.end();
});

app.post('/api/tests/run-all', async (req, res) => {
  const tests = loadTests();
  // One slot for the whole suite: "Run all" is already sequential.
  await withRunSlot(req, res, 'run-all', async () => {
    for (const test of tests) {
      await runTestStreaming(test, res);
    }
  });
  res.end();
});

// Anything else under /api is a JSON 404, never Express's default HTML page.
app.use('/api', (req, res) => {
  res.status(404).json({ error: `No API route for ${req.method} ${req.path}` });
});

db.init()
  .then((enabled) => console.log(enabled ? 'Run history: PostgreSQL connected' : 'Run history: disabled (no DATABASE_URL)'))
  .catch((err) => console.error('Database init failed, continuing without run history:', err.message))
  .finally(() => {
    app.listen(PORT, () => {
      console.log(`Test dashboard running at http://localhost:${PORT}`);
    });
  });
