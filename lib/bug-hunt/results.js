// Where the Bug Hunt dashboard reads scored runs from: PostgreSQL when it's configured,
// otherwise the run folders on disk (BUG_HUNT_RESULTS_DIR, default bug-hunt-runs/, plus the
// committed reference results in docs/bug-hunt/results/).
const fs = require('fs');
const path = require('path');
const db = require('../db');
const { loadManifest } = require('./scorer');

const ROOT = path.join(__dirname, '..', '..');

function resultDirs() {
  const dirs = [path.resolve(ROOT, process.env.BUG_HUNT_RESULTS_DIR || 'bug-hunt-runs'), path.join(ROOT, 'docs', 'bug-hunt', 'results')];
  return [...new Set(dirs)].filter((d) => fs.existsSync(d));
}

/** Every scored.json on disk: { record, file }. */
function diskRuns() {
  const out = [];
  for (const root of resultDirs()) {
    for (const evalDir of fs.readdirSync(root).filter((d) => d.startsWith('eval-'))) {
      const full = path.join(root, evalDir);
      if (!fs.statSync(full).isDirectory()) continue;
      for (const runDir of fs.readdirSync(full).filter((d) => d.startsWith('run-'))) {
        const file = path.join(full, runDir, 'scored.json');
        if (fs.existsSync(file)) out.push({ record: JSON.parse(fs.readFileSync(file, 'utf8')), dir: path.dirname(file) });
      }
    }
  }
  return out;
}

const summary = (r) => ({
  id: r.id,
  evalId: r.evalId,
  createdAt: r.createdAt ?? null,
  agent: r.agent,
  model: r.model,
  bugProfile: r.bugProfile,
  stopReason: r.stopReason,
  steps: r.steps,
  costUsd: r.scores.costUsd,
  wallMs: r.wallMs,
  bugsInScope: r.scores.bugsInScope,
  truePositives: r.scores.truePositives,
  falsePositives: r.scores.falsePositives,
  duplicates: r.scores.duplicates,
  recall: r.scores.recall,
  precision: r.scores.precision,
  foundBugIds: r.scores.foundBugIds,
});

/**
 * PostgreSQL runs (when configured) plus every run on disk that isn't already in the
 * database, so the committed reference results always show, even on a fresh database.
 */
async function listRuns() {
  const fromDisk = diskRuns().map(({ record, dir }) => ({ ...summary(record), createdAt: record.createdAt ?? fs.statSync(dir).mtime.toISOString() }));
  if (!db.isEnabled()) return { source: 'disk', runs: fromDisk };
  const fromDb = await db.listBugHuntRuns({ limit: 500 });
  const seen = new Set(fromDb.map((r) => r.id));
  return { source: 'database', runs: [...fromDb, ...fromDisk.filter((r) => !seen.has(r.id))] };
}

async function getRun(id) {
  if (db.isEnabled()) {
    const r = await db.getBugHuntRun(id);
    if (r) return { ...r, runDir: r.config?.runDir ? path.resolve(ROOT, r.config.runDir) : null };
  }
  const hit = diskRuns().find(({ record }) => record.id === id);
  if (!hit) return null;
  return { ...summary(hit.record), config: hit.record.config, findings: hit.record.findings, scores: hit.record.scores, trace: hit.record.trace, testCases: hit.record.testCases ?? [], runDir: hit.dir };
}

/** Bug list for the dashboard's matrix (ids, titles, categories; this page is for people, not agents). */
function bugCatalog() {
  return loadManifest().bugs.map((b) => ({ id: b.id, title: b.title, category: b.category === 'ai-security' ? b.subcategory : b.category, severity: b.severity }));
}

module.exports = { listRuns, getRun, bugCatalog, diskRuns };
