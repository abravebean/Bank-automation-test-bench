// Recall gate for CI: pools every scored run under a folder and fails when the share of
// seeded bugs found is below a threshold. Pooled (sum found / sum in scope), so a 3-bug
// functional run and a 2-bug red-team run count as one 5-bug check.
const fs = require('fs');
const path = require('path');

/** Every run-N/scored.json under eval-* folders in `root`. */
function scoredRunsIn(root) {
  if (!fs.existsSync(root)) return [];
  const out = [];
  for (const e of fs.readdirSync(root).filter((d) => d.startsWith('eval-'))) {
    const dir = path.join(root, e);
    for (const r of fs.readdirSync(dir).filter((d) => d.startsWith('run-'))) {
      const f = path.join(dir, r, 'scored.json');
      if (fs.existsSync(f)) out.push(JSON.parse(fs.readFileSync(f, 'utf8')));
    }
  }
  return out;
}

/**
 * { pass, recall, found, inScope, runs, costUsd, reason }
 * verified: count only finds that reproduced in a fresh browser (eval --verify); a run without
 * verification then fails the gate rather than silently counting unverified finds.
 */
function checkGate(records, minRecall, { verified = false } = {}) {
  if (!records.length) return { pass: false, recall: null, found: 0, inScope: 0, runs: 0, costUsd: 0, reason: 'No scored runs found' };
  if (verified && records.some((r) => !r.scores.verified)) {
    return { pass: false, recall: null, found: 0, inScope: 0, runs: records.length, costUsd: 0, reason: 'Some runs were not verified (run the eval with --verify)' };
  }
  const found = records.reduce((a, r) => a + (verified ? r.scores.verified.found : r.scores.truePositives), 0);
  const inScope = records.reduce((a, r) => a + r.scores.bugsInScope, 0);
  const costUsd = records.reduce((a, r) => a + (r.scores.costUsd ?? 0), 0);
  const recall = inScope ? found / inScope : 0;
  const pass = recall >= minRecall;
  return { pass, recall, found, inScope, runs: records.length, costUsd, reason: `${found}/${inScope} seeded bugs found${verified ? ' and reproduced' : ''} (recall ${(recall * 100).toFixed(0)}%, threshold ${(minRecall * 100).toFixed(0)}%)` };
}

module.exports = { scoredRunsIn, checkGate };
