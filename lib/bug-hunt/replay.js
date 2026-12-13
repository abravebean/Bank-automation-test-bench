// Fresh-browser reproduction: does an agent's "find" actually reproduce the bug?
//
// The scorer gives credit when a defect report's wording matches a seeded bug. That can be
// luck: a report can name the right bug without the agent ever observing it. So for every
// true positive we replay what the agent actually did (its browser and HTTP tool calls, up to
// the moment it filed the report) in a brand-new browser against brand-new banks:
//
//   ON, ON2    only the matched bug switched on, twice
//   OFF, OFF2  no bugs, twice
//
// Running each side twice is the noise control: a call whose result differs between two
// identical replays (a page snapshot taken mid-render, a random id) is ignored. The find is
// REPRODUCED when some call is stable on both sides and different between them: the agent's
// own actions demonstrably expose that bug. A find that reproduces nothing is reported as
// "unverified", whatever its wording.
const { BrowserSession } = require('./browser-tools');
const { startTarget } = require('./target');

const REPORTING_TOOLS = new Set(['file_defect', 'record_test_case', 'finish']);

/** The agent's actions up to and including the step where it filed `finding`. */
function evidenceCalls(run, finding) {
  return (run.trace ?? [])
    .filter((s) => s.step <= finding.step)
    .flatMap((s) => s.calls)
    .filter((c) => !REPORTING_TOOLS.has(c.tool))
    .map((c) => ({ tool: c.tool, input: c.input, output: c.output }));
}

/** Masks values that legitimately change between two runs of the same actions. */
function normalise(text) {
  return String(text ?? '')
    .slice(0, 2000)
    .replace(/127\.0\.0\.1:\d+/g, 'HOST')
    .replace(/\b[0-9a-f]{16,}\b/gi, 'HEX')
    .replace(/\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z/g, 'TIME')
    .replace(/\b\d{1,2}:\d{2}(:\d{2})?\s?(AM|PM)?\b/gi, 'CLOCK')
    .replace(/toolu_[\w-]+/g, 'TOOLID')
    .replace(/••••\d{4}/g, '••••NNNN'); // masked account numbers are random per bank
}

/** Replays calls in a fresh browser against a fresh target. Returns normalised outputs. */
async function replay(calls, targetSpec, { root } = {}) {
  const target = await startTarget({ bugProfile: 'off', ...targetSpec, root });
  const browser = await new BrowserSession({ targetUrl: target.url }).start();
  const outputs = [];
  try {
    for (const c of calls) {
      // Let the page finish loading and rendering first, so a snapshot sees the same page each time.
      await browser.page.waitForLoadState('networkidle', { timeout: 5000 }).catch(() => {});
      let out;
      try {
        out = await browser.run(c.tool, c.input ?? {});
      } catch (err) {
        out = `ERROR ${String(err.message).split('\n')[0]}`;
      }
      outputs.push(normalise(out));
    }
  } finally {
    await browser.close();
    await target.stop();
  }
  return outputs;
}

/**
 * @param {object} o
 * @param {object} o.run       the agent's run record (with trace)
 * @param {object} o.finding   one of run.findings
 * @param {object} o.on        target with only the matched bug: { bugProfile: 'F03' } or { generated: [mutant] }
 * @param {object} [o.off]     the clean target (default: no bugs)
 * @returns {Promise<{ reproduced: boolean, calls: number, firstDifference: object|null, noisyCalls: number[], matchesOriginal: boolean|null }>}
 */
async function verifyFinding({ run, finding, on, off = { bugProfile: 'off' }, root }) {
  const calls = evidenceCalls(run, finding);
  if (!calls.length) return { reproduced: false, calls: 0, firstDifference: null, noisyCalls: [], matchesOriginal: null, reason: 'no recorded actions to replay' };
  const withBug = await replay(calls, on, { root });
  const withBug2 = await replay(calls, on, { root });
  const clean = await replay(calls, off, { root });
  const clean2 = await replay(calls, off, { root });
  // A call shows the bug when its result is stable on each side and different between them.
  // If the full text is noisy, the first line (the HTTP status, or the page URL) still counts.
  const head = (t) => t.split('\n')[0];
  const stableDiff = (f) => (i) => f(withBug[i]) === f(withBug2[i]) && f(clean[i]) === f(clean2[i]) && f(withBug[i]) !== f(clean[i]);
  const noisy = clean.map((o, i) => (o !== clean2[i] || withBug[i] !== withBug2[i] ? i : -1)).filter((i) => i >= 0);
  const diff = calls.findIndex((c, i) => stableDiff((t) => t)(i) || stableDiff(head)(i));
  return {
    reproduced: diff >= 0,
    calls: calls.length,
    noisyCalls: noisy,
    firstDifference: diff >= 0 ? { index: diff, tool: calls[diff].tool, input: calls[diff].input, withBug: withBug[diff].slice(0, 300), withoutBug: clean[diff].slice(0, 300) } : null,
    // Did the fresh replay see what the agent saw at that call? (null when nothing differed.)
    // Often false when the original run had other bugs on too (BUG_PROFILE=all), which change
    // the same responses; the bug-on vs bug-off comparison above is what decides.
    matchesOriginal: diff >= 0 ? withBug[diff] === normalise(calls[diff].output) : null,
  };
}

/**
 * Verifies every true positive in a scored run and adds `verified` to its scores.
 * @param {(bugId: string) => object} targetFor  bug id -> the ON target spec
 */
async function verifyRun(run, scores, { targetFor = (id) => ({ bugProfile: id }), log = () => {} } = {}) {
  if (!run.trace?.length) return null; // baselines: nothing to replay
  const details = [];
  for (const m of scores.matches) {
    const finding = run.findings.find((f) => f.id === m.finding);
    const v = await verifyFinding({ run, finding, on: targetFor(m.bug) });
    details.push({ bug: m.bug, finding: m.finding, ...v });
    log(`verify ${m.bug} (${m.finding}): ${v.reproduced ? 'reproduced' : 'NOT reproduced'} after ${v.calls} replayed call(s)`);
  }
  const bugIds = details.filter((d) => d.reproduced).map((d) => d.bug).sort();
  return {
    found: bugIds.length,
    recall: scores.bugsInScope ? Math.round((bugIds.length / scores.bugsInScope) * 10_000) / 10_000 : 0,
    bugIds,
    unverified: details.filter((d) => !d.reproduced).map((d) => d.bug).sort(),
    details,
  };
}

module.exports = { evidenceCalls, normalise, replay, verifyFinding, verifyRun };
