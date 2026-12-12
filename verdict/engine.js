// The DEMO decision engine. It plays the part of the real system (like Zoot).
// It is written separately from rules.js on purpose, the way a vendor system is.
// Versions carry different planted bugs, so environments on different versions behave differently:
//   1.0 = 3 bugs, 1.1 = 1 bug left (rounding), 1.2 = fixed.
// Config comes from the environment it is deployed to (like DTI_CUTOFF), which is where drift creeps in.
(function () {
  const money = (n) => "$" + Math.round(n).toLocaleString("en-US");
  const BUGS_BY_VERSION = {
    "1.0": ["usageRound", "dtiGte", "roundUp"],
    "1.1": ["roundUp"],
    "1.2": [],
  };
  const resolve = (o = {}) => ({
    version: o.version || (o.bugs === false ? "1.2" : "1.0"),
    dtiCutoff: o.dtiCutoff ?? 0.6,
  });

  function decide(p, opts) {
    const cfg = resolve(opts);
    const bug = new Set(BUGS_BY_VERSION[cfg.version] || []);
    const dti = p.monthlyDebt / p.monthlyIncome;
    let usage = p.cardBalance / p.currentLimit;
    if (bug.has("usageRound")) usage = Math.round(usage * 100) / 100; // BUG: rounds usage to a whole %

    let knockout = "None";
    if (p.creditScore < 600) knockout = "Score under 600";
    else if (bug.has("dtiGte") ? dti >= cfg.dtiCutoff : dti > cfg.dtiCutoff) // BUG: >= instead of >
      knockout = "DTI over " + Math.round(cfg.dtiCutoff * 100) + "%";
    else if (p.late6mo > 0) knockout = "Late payment in last 6 months";
    else if (p.accountMonths < 6) knockout = "Account under 6 months";

    const sc = p.creditScore;
    const scorePts = sc >= 750 ? 40 : sc >= 700 ? 30 : sc >= 650 ? 20 : sc >= 600 ? 10 : 0;
    const usagePts = usage < 0.3 ? 20 : usage <= 0.5 ? 10 : 0;
    const onTimePts = p.onTimeMonths >= 24 ? 20 : p.onTimeMonths >= 12 ? 10 : 0;
    const incomePts = p.monthlyIncome >= 5000 ? 20 : 10;
    const points = scorePts + usagePts + onTimePts + incomePts;
    const ok = knockout === "None" && points >= 60;

    const out = { dti, usage, knockout, scorePts, usagePts, onTimePts, incomePts, points,
      increasePct: null, rawLimit: null, cap: null, newLimit: null };
    if (ok) {
      out.increasePct = points >= 90 ? 30 : points >= 75 ? 20 : 10;
      out.rawLimit = (p.currentLimit * (100 + out.increasePct)) / 100;
      out.cap = p.monthlyIncome * 3;
      const capped = Math.min(out.rawLimit, out.cap);
      out.newLimit = (bug.has("roundUp") ? Math.round(capped / 100) : Math.floor(capped / 100)) * 100; // BUG: rounds up
    }
    out.decision = knockout !== "None" ? "Declined: " + knockout
      : !ok ? "Declined: " + points + " points (needs 60)"
      : out.newLimit <= p.currentLimit ? "No increase: at income cap"
      : "Approved: " + money(p.currentLimit) + " → " + money(out.newLimit);
    return out;
  }

  // What a deployed engine reports at GET /api/health.
  const health = (env, opts) => { const c = resolve(opts);
    return { env, version: c.version, rulesVersion: "v3.2", dtiCutoff: c.dtiCutoff }; };
  const version = (bugs = true) => bugs ? "demo-engine 1.0 (3 planted bugs)" : "demo-engine 1.2 (fixed)";

  const api = { decide, health, version, BUGS_BY_VERSION };
  if (typeof module !== "undefined") module.exports = api; else window.Engine = api;
})();
