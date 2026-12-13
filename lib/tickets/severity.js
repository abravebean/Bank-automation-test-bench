// Severity from impact and reach, so every ticket is graded by the same table (docs/SEVERITY.md).
const IMPACT = { security: 4, money: 4, 'data-loss': 4, 'wrong-data': 3, blocker: 3, 'a11y-blocker': 3, broken: 2, performance: 2, 'a11y': 2, cosmetic: 1 };
const REACH = { all: 1, many: 0, few: -1 };
const NAMES = { 5: 'critical', 4: 'high', 3: 'high', 2: 'medium', 1: 'low', 0: 'low' };

/** @returns {{ severity: string, rationale: string }} */
function scoreSeverity({ impact, reach = 'many' }) {
  if (!(impact in IMPACT)) throw new Error(`Unknown impact "${impact}": use one of ${Object.keys(IMPACT).join(', ')}`);
  if (!(reach in REACH)) throw new Error(`Unknown reach "${reach}": use all, many or few`);
  const score = Math.max(0, Math.min(5, IMPACT[impact] + REACH[reach]));
  const severity = NAMES[score];
  return { severity, rationale: `${impact} impact, affects ${reach === 'all' ? 'every' : reach} user${reach === 'all' ? '' : 's'} → ${severity}` };
}

module.exports = { scoreSeverity, IMPACT, REACH };
