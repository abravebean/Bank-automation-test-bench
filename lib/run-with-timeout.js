// Time limit for one dashboard test run.
//
// run(signal) gets an AbortSignal that fires at the limit. Tests pass it to buildDriver() or
// launchPage(), which close the browser when it fires. The limit is reported only after run()
// has settled, i.e. after the browser is closed: the caller holds a run-queue slot until this
// returns, so a slot is never freed while a browser from that run is still open (R27).
async function runWithTimeout(run, ms) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ms);
  const timedOut = () => new Error(`Test timed out after ${ms / 1000}s`);
  try {
    const result = await run(controller.signal);
    if (controller.signal.aborted) throw timedOut(); // finished, but after the limit
    return result;
  } catch (err) {
    if (controller.signal.aborted) throw timedOut();
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

module.exports = { runWithTimeout };
