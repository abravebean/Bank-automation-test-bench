// Proof for a ticket against a live site: the repro spec is run `runs` times against the URL and
// the finding counts as verified only if it fails every time (a bug that shows up 1 run in 3 is
// reported as flaky, not proven). Reuses the explorer's spec runner.
const { runSpec } = require('../explorer/verify');

const UNREACHABLE = /net::ERR_|page\.goto:|apiRequestContext\.\w+:|ECONNREFUSED|ENOTFOUND|EAI_AGAIN|ECONNRESET/;

/** @returns {Promise<{ verdict: 'verified'|'not-reproduced'|'flaky'|'broken', runs: object[], verified_at: string }>} */
async function verifyLive(specPath, url, { runs = 3, run = runSpec } = {}) {
  const results = [];
  for (let i = 0; i < runs; i++) results.push(await run(specPath, url));
  const failed = results.filter((r) => r.status === 'failed').length;
  // A run that failed because the site could not be reached proves nothing about the bug.
  const unreachable = results.some((r) => r.status === 'failed' && UNREACHABLE.test(r.error ?? ''));
  let verdict;
  if (unreachable || results.some((r) => r.status === 'error')) verdict = 'broken';
  else if (failed === runs) verdict = 'verified';
  else if (failed === 0) verdict = 'not-reproduced';
  else verdict = 'flaky';
  return { verdict, runs: results, verified_at: new Date().toISOString() };
}

module.exports = { verifyLive };
