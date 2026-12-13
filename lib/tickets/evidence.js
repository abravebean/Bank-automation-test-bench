// Evidence for a finding: screenshot, console errors, failed requests and (when tracing) a trace.
// watchPage() must be attached before navigation so nothing is missed.
const fs = require('fs');
const path = require('path');

/** Starts collecting console errors and failed or 4xx/5xx requests on a page. */
function watchPage(page) {
  const log = { console: [], network: [] };
  page.on('console', (m) => { if (m.type() === 'error') log.console.push({ text: m.text(), at: m.location()?.url ?? '' }); });
  page.on('pageerror', (e) => log.console.push({ text: String(e.message ?? e), at: 'uncaught' }));
  // ERR_ABORTED is a request the page itself cancelled (prefetch, media, navigation): normal.
  page.on('requestfailed', (r) => r.failure()?.errorText !== 'net::ERR_ABORTED' && log.network.push({ url: r.url(), method: r.method(), failure: r.failure()?.errorText ?? 'failed' }));
  page.on('response', (r) => { if (r.status() >= 400) log.network.push({ url: r.url(), method: r.request().method(), status: r.status() }); });
  return log;
}

/**
 * Writes the evidence files for one finding into `dir/<id>/` and returns evidence entries
 * with paths relative to `dir`. Pass `context` to save its running trace.
 */
async function captureEvidence({ page, context, log, dir, id }) {
  const sub = path.join(dir, id);
  fs.mkdirSync(sub, { recursive: true });
  const rel = (f) => path.posix.join(id, f);
  const out = [];
  await page.screenshot({ path: path.join(sub, 'screenshot.png'), fullPage: true });
  out.push({ type: 'screenshot', path: rel('screenshot.png') });
  if (log) {
    fs.writeFileSync(path.join(sub, 'console.json'), JSON.stringify(log.console, null, 2));
    fs.writeFileSync(path.join(sub, 'network.json'), JSON.stringify(log.network, null, 2));
    out.push({ type: 'console', path: rel('console.json') }, { type: 'network', path: rel('network.json') });
  }
  if (context) {
    await context.tracing.stop({ path: path.join(sub, 'trace.zip') });
    out.push({ type: 'trace', path: rel('trace.zip') });
  }
  return out;
}

module.exports = { watchPage, captureEvidence };
