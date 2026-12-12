// Nightly run: tests every person, saves evidence, writes a one-page summary.
//   BUGS=off node report.js                       -> demo engine, fixed
//   ENGINE_URL=https://.../api/decide node report.js -> your real engine's test environment
// Writes reports/SUMMARY.md and reports/run-<time>.json. Exits 1 if any decision is wrong.
const fs = require("fs");
const crypto = require("crypto");
const { expected, compare, coverage, fmt, META, STEPS } = require("./rules");
const engine = require("./engine");
const { PEOPLE, FIELDS, GOLDEN } = require("./people");
const { summarize } = require("./summary");

const BUGS = process.env.BUGS !== "off";
const URL_ = process.env.ENGINE_URL;
const inputs = (p) => Object.fromEntries(FIELDS.map((f) => [f.k, p[f.k]]));

async function system(p) {
  if (!URL_) return engine.decide(inputs(p), { bugs: BUGS });
  const r = await fetch(URL_, { method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify(inputs(p)) });
  if (!r.ok) throw new Error(`Engine answered HTTP ${r.status} for ${p.name}`);
  return (await r.json()).steps;
}

(async () => {
  const records = [];
  for (const p of PEOPLE) {
    const exp = expected(p), sys = await system(p), c = compare(exp, sys);
    const fb = c.firstBad;
    records.push({ name: p.name, ssn: p.ssn, tests: p.tests, inputs: inputs(p), expected: exp, engine: sys,
      status: c.status, firstBad: fb && { id: fb.id, label: fb.label, k: fb.k },
      e: fb ? fmt(fb.fmt, fb.e) : "", s: fb ? fmt(fb.fmt, fb.s) : "" });
  }
  const engineName = URL_ ? "API " + URL_ : engine.version(BUGS);
  const body = JSON.stringify({ rules: META, engine: engineName, records });
  const fingerprint = crypto.createHash("sha256").update(body).digest("hex");
  const date = new Date().toLocaleString("en-US");
  const golden = { total: PEOPLE.length, match: PEOPLE.filter((p) => expected(p).decision === GOLDEN[p.name]).length };
  const md = summarize({ date, engine: engineName, meta: META, results: records, cov: coverage(PEOPLE), golden, fingerprint });

  fs.mkdirSync("reports", { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  fs.writeFileSync(`reports/run-${stamp}.json`, JSON.stringify({ date, fingerprint, steps: STEPS.map((s) => s.k),
    rules: META, engine: engineName, records }, null, 2));
  fs.writeFileSync("reports/SUMMARY.md", md + "\n");
  console.log(md);
  if (records.some((r) => r.status === "fail")) process.exit(1);
})().catch((e) => { console.error(e.message); process.exit(2); });
