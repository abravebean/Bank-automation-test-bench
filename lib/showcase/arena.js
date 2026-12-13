// The showcase's heavy live jobs, run in worker threads so they never block the public server:
//
//   matrix  the mutation kill matrix: every probe against the clean bank and against each of
//           the 20 single-bug mutants (21 × 20 = 420 live test runs, each on a fresh sandbox)
//   suite   every probe against one custom mutant with any combination of bugs planted
//   fuzz    the zero-knowledge differential fuzzer (./fuzz.js) against a secretly planted bug
//
// Each worker posts events back; lib/showcase/lab.js streams them to the browser as SSE.
const { Worker, isMainThread, parentPort, workerData } = require('worker_threads');

/** Every probe against `profile`, each on its own fresh bank. */
async function runSuite(profile, emit) {
  const { startBank } = require('./sandbox');
  const { PROBES, probeContext } = require('./probes');
  for (const id of Object.keys(PROBES)) {
    const started = Date.now();
    const bank = await startBank(profile);
    let requests = 0;
    try {
      const v = await PROBES[id].run(probeContext(bank, (e) => {
        if (e.type !== 'response') return;
        requests++;
        emit({ type: 'req', who: e.who, method: e.method, path: e.path, status: e.status });
      }));
      emit({ type: 'cell', row: profile, probe: id, caught: v.caught, observed: v.observed, requests, ms: Date.now() - started });
    } catch (err) {
      emit({ type: 'cell', row: profile, probe: id, caught: false, error: String(err.message).slice(0, 200), requests, ms: Date.now() - started });
    } finally {
      await bank.close();
    }
  }
}

async function workerMain() {
  const post = (e) => parentPort.postMessage(e);
  const { job, args } = workerData;
  if (job === 'suite') {
    for (const row of args.rows) await runSuite(row, post);
  } else if (job === 'fuzz') {
    const { fuzz } = require('./fuzz');
    await fuzz({
      profile: args.profile,
      seed: args.seed,
      maxCases: args.maxCases,
      emit: post,
      onRequest: (e) => e.type === 'response' && post({ type: 'req', lane: e.lane, who: e.who, method: e.method, path: e.path, status: e.status }),
    });
  }
}

if (!isMainThread && workerData?.arena) {
  workerMain()
    .then(() => parentPort.postMessage({ type: '__end' }))
    .catch((err) => parentPort.postMessage({ type: '__error', error: String(err.message) }));
}

/**
 * Runs `job` across `shards` (one worker each). onEvent gets every event; resolves when all
 * workers finish. Returns a cancel() via the `signal` callback so a closed page stops the work.
 */
function runInWorkers(job, shards, onEvent, { timeoutMs = 60_000 } = {}) {
  const workers = shards.map((args) => new Worker(__filename, { workerData: { arena: true, job, args } }));
  const done = Promise.all(workers.map((w) => new Promise((resolve) => {
    w.on('message', (e) => {
      if (e.type === '__end') return resolve();
      if (e.type === '__error') {
        onEvent({ type: 'error', error: 'The run failed on the server' });
        console.error('showcase worker failed:', e.error);
        return resolve();
      }
      onEvent(e);
    });
    w.on('error', (err) => {
      console.error('showcase worker crashed:', err);
      onEvent({ type: 'error', error: 'The run failed on the server' });
      resolve();
    });
    w.on('exit', resolve);
  })));
  const stop = () => workers.forEach((w) => w.terminate());
  const timer = setTimeout(() => {
    onEvent({ type: 'error', error: 'Timed out' });
    stop();
  }, timeoutMs);
  return { done: done.finally(() => clearTimeout(timer)), stop };
}

module.exports = { runSuite, runInWorkers };
