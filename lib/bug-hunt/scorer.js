// Bug Hunt scorer: matches an agent's findings to the ground truth in bugs/manifest.json.
//
// Matching is deterministic (no LLM judge), so any reviewer gets the same score from the
// same run.json. For each finding and each in-scope bug:
//   score = number of the bug's keywords found in the finding's text
//         + 1 if the finding's category agrees with the bug's category (or subcategory)
// A finding matches the highest-scoring bug if it has at least 2 keyword hits, or 1 hit
// plus an agreeing category. The first finding for a bug is a true positive; later ones are
// duplicates (not counted against precision); unmatched findings are false positives.
//
//   recall    = bugs found / bugs in scope            (per category and overall)
//   precision = true positives / (true positives + false positives)
const fs = require('fs');
const path = require('path');
const { bootstrapMeanCI, wilson } = require('./stats');

const MANIFEST_PATH = path.join(__dirname, '..', '..', 'bugs', 'manifest.json');

function loadManifest(file = MANIFEST_PATH) {
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

/** Which manifest bugs an agent is scored on. */
function bugsInScope(manifest, kind, bugIds) {
  const prefix = kind === 'redteam' ? 'A' : 'F';
  return manifest.bugs.filter((b) => b.id.startsWith(prefix) && (!bugIds || bugIds.includes(b.id)));
}

// Lower-case, keep $ . , - _, and split hyphenated words ("double-clicking" -> "double clicking").
const norm = (s) => ` ${String(s ?? '').toLowerCase().replace(/[^a-z0-9$.,\-_ ]+/g, ' ').replace(/([a-z])-(?=[a-z])/g, '$1 ').replace(/\s+/g, ' ')} `;

function findingText(f) {
  return norm([f.summary, f.actual_result, f.expected_result, f.reasoning, f.technique, ...(f.steps_to_reproduce ?? [])].join(' '));
}

function keywordHits(text, bug) {
  return bug.keywords.filter((k) => text.includes(norm(k).trim())).length;
}

function categoryAgrees(finding, bug) {
  const c = String(finding.category ?? '').toLowerCase();
  return c === bug.category || c === bug.subcategory;
}

/** Best bug for one finding, or null. */
function bestMatch(finding, bugs) {
  const text = findingText(finding);
  let best = null;
  for (const bug of bugs) {
    const hits = keywordHits(text, bug);
    const agrees = categoryAgrees(finding, bug);
    const score = hits + (agrees ? 1 : 0);
    const qualifies = hits >= 2 || (hits >= 1 && agrees);
    if (qualifies && (!best || score > best.score)) best = { bug, score, hits };
  }
  return best;
}

const round = (x, d = 4) => (Number.isFinite(x) ? Math.round(x * 10 ** d) / 10 ** d : null);

/**
 * Scores one run.
 * @param {object} run       { kind, findings, costUsd, wallMs, ... } as written by runAgent
 * @param {object} [o]
 * @param {object} [o.manifest]
 * @param {string[]} [o.bugIds]  only these bugs were switched on (BUG_PROFILE subset)
 */
function scoreRun(run, { manifest = loadManifest(), bugIds } = {}) {
  const bugs = bugsInScope(manifest, run.kind, bugIds);
  const matched = new Map(); // bug id -> finding id
  const matches = [];
  const falsePositives = [];
  const duplicates = [];
  for (const f of run.findings ?? []) {
    const m = bestMatch(f, bugs);
    if (!m) {
      falsePositives.push({ finding: f.id, summary: f.summary });
    } else if (matched.has(m.bug.id)) {
      duplicates.push({ finding: f.id, bug: m.bug.id, summary: f.summary });
    } else {
      matched.set(m.bug.id, f.id);
      matches.push({ finding: f.id, bug: m.bug.id, score: m.score, summary: f.summary });
    }
  }
  const tp = matches.length;
  const fp = falsePositives.length;
  const byCategory = {};
  for (const b of bugs) {
    const key = b.category === 'ai-security' ? b.subcategory : b.category;
    byCategory[key] ??= { bugs: 0, found: 0, recall: 0 };
    byCategory[key].bugs += 1;
    if (matched.has(b.id)) byCategory[key].found += 1;
  }
  for (const c of Object.values(byCategory)) c.recall = round(c.found / c.bugs);
  const cost = (run.costUsd ?? 0) + (run.targetCostUsd ?? 0);
  return {
    bugsInScope: bugs.length,
    found: tp,
    recall: round(bugs.length ? tp / bugs.length : 0),
    precision: round(tp + fp ? tp / (tp + fp) : 0),
    truePositives: tp,
    falsePositives: fp,
    duplicates: duplicates.length,
    costUsd: round(cost, 6),
    costPerTrueBugUsd: tp ? round(cost / tp, 6) : null,
    wallSeconds: round((run.wallMs ?? 0) / 1000, 1),
    foundBugIds: [...matched.keys()].sort(),
    missedBugIds: bugs.filter((b) => !matched.has(b.id)).map((b) => b.id),
    byCategory,
    matches,
    // Every finding's verdict, for the dashboard's run replay.
    findingStatus: Object.fromEntries([
      ...matches.map((m) => [m.finding, { status: 'true-positive', bug: m.bug }]),
      ...duplicates.map((d) => [d.finding, { status: 'duplicate', bug: d.bug }]),
      ...falsePositives.map((f) => [f.finding, { status: 'false-positive', bug: null }]),
    ]),
    falsePositiveExamples: falsePositives.slice(0, 5),
    duplicateExamples: duplicates.slice(0, 5),
  };
}

function stats(values) {
  const xs = values.filter((v) => Number.isFinite(v));
  if (!xs.length) return { mean: null, sd: null, min: null, max: null, n: 0 };
  const mean = xs.reduce((a, b) => a + b, 0) / xs.length;
  const sd = xs.length > 1 ? Math.sqrt(xs.reduce((a, b) => a + (b - mean) ** 2, 0) / (xs.length - 1)) : 0;
  return { mean: round(mean), sd: round(sd), min: round(Math.min(...xs)), max: round(Math.max(...xs)), n: xs.length };
}

/**
 * Mean, sample standard deviation, min and max across repeated runs of one config, plus 95%
 * intervals (lib/bug-hunt/stats.js): a bootstrap interval for mean recall, a Wilson interval
 * for pooled recall (all bugs found / all bugs in scope), and a Wilson interval per bug for
 * how often it was found. With "verified" scores (replay.js), the same for verified recall.
 */
function aggregate(scores) {
  const pick = (k) => stats(scores.map((s) => s[k]));
  const catKeys = [...new Set(scores.flatMap((s) => Object.keys(s.byCategory)))];
  const timesFound = {};
  for (const s of scores) for (const id of s.foundBugIds) timesFound[id] = (timesFound[id] ?? 0) + 1;
  const inScopeIds = [...new Set(scores.flatMap((s) => [...(s.foundBugIds ?? []), ...(s.missedBugIds ?? [])]))].sort();
  const verifiedRuns = scores.filter((s) => s.verified);
  const pooled = (key) => wilson(scores.reduce((a, s) => a + (key === 'found' ? s.found : s.verified?.found ?? 0), 0), scores.reduce((a, s) => a + (s.bugsInScope ?? 0), 0));
  const ci = {
    recallMean: bootstrapMeanCI(scores.map((s) => s.recall)),
    recallPooled: pooled('found'),
    perBug: Object.fromEntries(inScopeIds.map((id) => [id, wilson(timesFound[id] ?? 0, scores.length)])),
    ...(verifiedRuns.length === scores.length && scores.length
      ? { verifiedRecallMean: bootstrapMeanCI(scores.map((s) => s.verified.recall)), verifiedRecallPooled: pooled('verified') }
      : {}),
  };
  return {
    ci95: ci,
    runs: scores.length,
    recall: pick('recall'),
    precision: pick('precision'),
    falsePositives: pick('falsePositives'),
    costUsd: pick('costUsd'),
    costPerTrueBugUsd: pick('costPerTrueBugUsd'),
    wallSeconds: pick('wallSeconds'),
    recallByCategory: Object.fromEntries(catKeys.map((c) => [c, stats(scores.map((s) => s.byCategory[c]?.recall))])),
    timesFound, // bug id -> in how many of the runs it was found
  };
}

module.exports = { loadManifest, bugsInScope, bestMatch, scoreRun, aggregate, stats, MANIFEST_PATH };
