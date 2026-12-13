// The Finding record: one defect, the single source every ticket format is rendered from.
// Kept dependency-free so the same rules run in Node (audit CLI, tests) and nowhere else.
const SEVERITIES = ['critical', 'high', 'medium', 'low'];
const EVIDENCE_TYPES = ['screenshot', 'trace', 'console', 'network', 'video', 'other'];

const isText = (v) => typeof v === 'string' && v.trim().length > 0;

/** Problems with a finding, as plain sentences. An empty list means it is valid. */
function findingProblems(f) {
  if (!f || typeof f !== 'object') return ['finding must be an object'];
  const p = [];
  for (const k of ['id', 'title', 'area', 'expected', 'actual']) if (!isText(f[k])) p.push(`${k} is required`);
  if (!SEVERITIES.includes(f.severity)) p.push(`severity must be one of ${SEVERITIES.join(', ')}`);
  if (!Array.isArray(f.steps) || !f.steps.length || !f.steps.every(isText)) p.push('steps must be a non-empty list of text');
  if (!f.environment || !isText(f.environment.url)) p.push('environment.url is required');
  if (f.evidence !== undefined) {
    if (!Array.isArray(f.evidence)) p.push('evidence must be a list');
    else f.evidence.forEach((e, i) => {
      if (!e || !EVIDENCE_TYPES.includes(e.type) || !isText(e.path)) p.push(`evidence[${i}] needs a type (${EVIDENCE_TYPES.join(', ')}) and a path`);
    });
  }
  if (f.repro !== undefined) {
    const r = f.repro;
    if (!r || !isText(r.command)) p.push('repro.command is required when repro is given');
    if (r?.verified === true && (!isText(r.spec) || !isText(r.verified_at))) p.push('a verified repro needs its spec and verified_at');
  }
  return p;
}

function validateFinding(f) {
  const problems = findingProblems(f);
  if (problems.length) throw new Error(`Invalid finding ${f?.id ?? '?'}: ${problems.join('; ')}`);
  return f;
}

module.exports = { SEVERITIES, EVIDENCE_TYPES, findingProblems, validateFinding };
