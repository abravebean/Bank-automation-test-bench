// Closes a browser when a dashboard run's AbortSignal fires (see lib/run-with-timeout.js).
// Closing the browser makes the test's pending browser call fail, so run() settles quickly.
// Returns a function that stops listening, for when the run closes the browser itself.
function closeOnAbort(signal, close) {
  if (!signal) return () => {};
  const onAbort = () => {
    // Already closed or crashed: nothing more to do, and never an unhandled rejection.
    try {
      Promise.resolve(close()).catch(() => {});
    } catch {
      /* close() threw synchronously */
    }
  };
  if (signal.aborted) {
    onAbort();
    return () => {};
  }
  signal.addEventListener('abort', onAbort, { once: true });
  return () => signal.removeEventListener('abort', onAbort);
}

module.exports = { closeOnAbort };
