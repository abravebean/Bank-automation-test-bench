// Tests every environment: health check, then the test people, then "do environments agree?".
//   node run-envs.js            -> all environments
//   node run-envs.js --env qa   -> just one (what each CI matrix job runs)
//   --demo                      -> pass only if exactly the planted drifts (QA, Prod-West) are caught.
//                                  CI uses this so the demo stays green. Drop it for a real setup.
// Prod gets only the smoke set. Writes reports/ENVIRONMENTS.md. Exits 1 if anything is wrong.
const fs = require("fs");
const { expected, compare, fmt } = require("./rules");
const { PEOPLE, FIELDS } = require("./people");
const { ENVS, SMOKE, healthCheck, parity } = require("./envs");

const demo = process.argv.includes("--demo");
const only = process.argv.includes("--env") ? process.argv[process.argv.indexOf("--env") + 1] : null;
const envs = only ? ENVS.filter((e) => e.id === only) : ENVS;
if (!envs.length) { console.error("Unknown environment " + only); process.exit(2); }
const body = (p) => ({ ssn: p.ssn, ...Object.fromEntries(FIELDS.map((f) => [f.k, p[f.k]])) });

async function getJSON(url, opts) {
  const r = await fetch(url, { ...opts, signal: AbortSignal.timeout(5000) });
  if (!r.ok) throw new Error("HTTP " + r.status);
  return r.json();
}

(async () => {
  const matrix = Object.fromEntries(PEOPLE.map((p) => [p.name, {}]));
  const out = [];
  let bad = false;
  for (const e of envs) {
    let h = null;
    try { h = await getJSON(e.url + "/api/health"); } catch (err) { /* reported below */ }
    const hc = healthCheck(e, h);
    const people = e.smokeOnly ? PEOPLE.filter((p) => SMOKE.includes(p.name)) : PEOPLE;
    const res = [];
    if (h) for (const p of people) {
      const exp = expected(p);
      try {
        const sys = (await getJSON(e.url + "/api/decide", { method: "POST",
          headers: { "Content-Type": "application/json" }, body: JSON.stringify(body(p)) })).steps;
        const c = compare(exp, sys);
        matrix[p.name][e.id] = { decision: sys.decision, status: c.status };
        res.push({ p, c, sys, exp });
      } catch (err) { res.push({ p, error: err.message }); }
    }
    const n = { pass: 0, warn: 0, fail: 0, error: 0 };
    res.forEach((r) => r.error ? n.error++ : n[r.c.status]++);
    const ok = !!h && hc.every((x) => x.ok) && !n.fail && !n.warn && !n.error;
    if (!ok) bad = true;
    out.push({ e, h, hc, res, n, ok });
  }

  const L = ["# Verdict: environment check", "", `Run: ${new Date().toLocaleString("en-US")}`, "",
    "| Environment | Health | Version (want) | DTI cutoff (want) | Tests | Verdict |", "|---|---|---|---|---|---|"];
  for (const o of out) {
    const g = (k) => o.hc.find((x) => x.k === k);
    L.push(`| ${o.e.name} | ${o.h ? "up" : "DOWN"} | ${g("version").got} (${g("version").want}) | ${g("dtiCutoff").got} (${g("dtiCutoff").want})`
      + ` | ${o.n.pass} pass, ${o.n.warn} math, ${o.n.fail} fail${o.e.smokeOnly ? " (smoke set)" : ""} | ${o.ok ? "READY" : "NOT READY"} |`);
  }
  for (const o of out) for (const r of o.res.filter((r) => r.error || r.c.status !== "pass")) {
    if (r.error) { L.push("", `- **${o.e.name}**: ${r.p.name} errored (${r.error})`); continue; }
    const fb = r.c.firstBad;
    L.push("", `- **${o.e.name}**: ${r.p.name} (${r.p.tests}). ${fb.id} ${fb.label}: expected ${fmt(fb.fmt, fb.e)}, got ${fmt(fb.fmt, fb.s)}`);
  }
  if (!only) {
    const split = parity(matrix).filter((x) => !x.agree);
    L.push("", "## Do the environments agree?", "");
    if (!split.length) L.push("Yes. Every person got the same decision everywhere they ran.");
    split.forEach((x) => L.push(`- ${x.name}: ` + Object.entries(x.decisions).map(([k, v]) => `${k} "${v.decision}"`).join(", ")));
    if (split.length) bad = true;
  }
  if (demo) {
    const notReady = out.filter((o) => !o.ok).map((o) => o.e.id).sort().join(",");
    const planted = envs.filter((e) => e.planted).map((e) => e.id).sort().join(",");
    bad = notReady !== planted;
    L.push("", bad ? `**Demo check FAILED:** expected only [${planted}] to be caught, got [${notReady}].`
      : `Demo mode: the planted drift${planted ? " in " + planted : ""} was expected, and it was caught.`);
  }
  L.push("", "All test data is made up. Prod runs only the approved smoke set of 900-range test profiles.");
  fs.mkdirSync("reports", { recursive: true });
  fs.writeFileSync(`reports/ENVIRONMENTS${only ? "-" + only : ""}.md`, L.join("\n") + "\n");
  console.log(L.join("\n"));
  process.exit(bad ? 1 : 0);
})();
