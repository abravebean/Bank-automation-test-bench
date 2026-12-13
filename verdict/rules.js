// The business rules, written once. This is the "Expected" side.
// Change a number here and every test person is re-checked against it.
(function () {
  const RULES = {
    minScore: 600,          // cutoff: score under this = no
    maxDti: 0.60,           // cutoff: DTI over this = no
    maxLate6mo: 0,          // cutoff: any late payment in last 6 months = no
    minAccountMonths: 6,    // cutoff: account newer than this = no
    scorePts: [[750, 40], [700, 30], [650, 20], [600, 10]],
    usage: { low: 0.30, lowPts: 20, high: 0.50, midPts: 10, highPts: 0 },
    onTimePts: [[24, 20], [12, 10]],
    income: { min: 5000, pts: 20, elsePts: 10 },
    passPoints: 60,
    increase: [[90, 30], [75, 20], [60, 10]],  // points band -> % increase
    capMultiple: 3,         // new limit can't be more than 3x monthly income
    roundTo: 100,           // always round the new limit DOWN to this
  };

  // Every math step, in order. "rule" is the plain-English line from the business doc.
  const STEPS = [
    { k: "dti", label: "Debt-to-income", fmt: "pct", group: 0,
      rule: "Monthly debt payments ÷ monthly income." },
    { k: "usage", label: "Card usage", fmt: "pct", group: 0,
      rule: "Card balance ÷ current limit. Not rounded." },
    { k: "knockout", label: "Cutoff hit", fmt: "text", group: 1,
      rule: "Instant no if score under 600, DTI over 60% (60% exactly is OK), a late payment in 6 months, or account under 6 months." },
    { k: "scorePts", label: "Score points", fmt: "pts", group: 2,
      rule: "750+ = 40, 700–749 = 30, 650–699 = 20, 600–649 = 10." },
    { k: "usagePts", label: "Usage points", fmt: "pts", group: 2,
      rule: "Under 30% = 20, 30–50% = 10, over 50% = 0." },
    { k: "onTimePts", label: "On-time points", fmt: "pts", group: 2,
      rule: "24+ on-time months = 20, 12–23 = 10, under 12 = 0." },
    { k: "incomePts", label: "Income points", fmt: "pts", group: 2,
      rule: "$5,000+ a month = 20, otherwise 10." },
    { k: "points", label: "Total points", fmt: "pts", group: 2,
      rule: "Add the four. 60+ qualifies." },
    { k: "increasePct", label: "Increase tier", fmt: "inc", group: 3,
      rule: "60–74 points = +10%, 75–89 = +20%, 90+ = +30%." },
    { k: "rawLimit", label: "Limit before cap", fmt: "money", group: 4,
      rule: "Current limit × (1 + increase)." },
    { k: "cap", label: "Income cap", fmt: "money", group: 4,
      rule: "3 × monthly income." },
    { k: "newLimit", label: "New limit", fmt: "money", group: 4,
      rule: "The lower of the two, rounded DOWN to the nearest $100." },
    { k: "decision", label: "Decision", fmt: "text", group: 5,
      rule: "Approved, declined (with the reason), or no increase if already at the cap." },
  ];
  const GROUPS = ["Ratios", "Cutoffs", "Points", "Tier", "Limit", "Decision"];

  // Where the rules come from. Every step carries a rule ID from this document.
  const META = {
    doc: "Credit Line Increase Strategy (sample)",
    version: "v3.2",
    owner: "Credit risk team (business owner)",
    signoff: "Waiting for sign-off",
  };
  const IDS = { dti: "BR-1.2", usage: "BR-2.2", knockout: "BR-1", scorePts: "BR-2.1", usagePts: "BR-2.2",
    onTimePts: "BR-2.3", incomePts: "BR-2.4", points: "BR-2.5", increasePct: "BR-3.1",
    rawLimit: "BR-4.1", cap: "BR-4.2", newLimit: "BR-4.3", decision: "BR-5.1" };
  STEPS.forEach((s) => { s.id = IDS[s.k]; });

  // Every rule edge that needs a test person on each side. Coverage = edges with at least one person.
  const near = (a, b) => Math.abs(a - b) < 1e-9;
  const dti = (p) => p.monthlyDebt / p.monthlyIncome;
  const use = (p) => p.cardBalance / p.currentLimit;
  const E = (id, rule, edge, t) => ({ id, rule, edge, t });
  const EDGES = [
    E("BR-1.1", "Score cutoff", "Score 599 is declined", (p) => p.creditScore === 599),
    E("BR-1.1", "Score cutoff", "Score 600 is allowed", (p) => p.creditScore === 600),
    E("BR-1.2", "DTI cutoff", "DTI exactly 60% is allowed", (p) => near(dti(p), 0.6)),
    E("BR-1.2", "DTI cutoff", "DTI just over 60% is declined", (p) => dti(p) > 0.6 && dti(p) <= 0.61),
    E("BR-1.3", "Late payments", "No late payments is allowed", (p) => p.late6mo === 0),
    E("BR-1.3", "Late payments", "1 late payment is declined", (p) => p.late6mo === 1),
    E("BR-1.4", "Account age", "5 months is declined", (p) => p.accountMonths === 5),
    E("BR-1.4", "Account age", "6 months is allowed", (p) => p.accountMonths === 6),
    E("BR-2.1", "Score points", "650 gets 20", (p) => p.creditScore === 650),
    E("BR-2.1", "Score points", "700 gets 30", (p) => p.creditScore === 700),
    E("BR-2.1", "Score points", "750 gets 40", (p) => p.creditScore === 750),
    E("BR-2.2", "Usage points", "Just under 30% gets 20", (p) => use(p) >= 0.29 && use(p) < 0.3),
    E("BR-2.2", "Usage points", "Exactly 30% gets 10", (p) => near(use(p), 0.3)),
    E("BR-2.2", "Usage points", "Exactly 50% gets 10", (p) => near(use(p), 0.5)),
    E("BR-2.2", "Usage points", "Just over 50% gets 0", (p) => use(p) > 0.5 && use(p) <= 0.51),
    E("BR-2.3", "On-time points", "11 months gets 0", (p) => p.onTimeMonths === 11),
    E("BR-2.3", "On-time points", "12 months gets 10", (p) => p.onTimeMonths === 12),
    E("BR-2.3", "On-time points", "23 months gets 10", (p) => p.onTimeMonths === 23),
    E("BR-2.3", "On-time points", "24 months gets 20", (p) => p.onTimeMonths === 24),
    E("BR-2.4", "Income points", "$4,999 gets 10", (p) => p.monthlyIncome === 4999),
    E("BR-2.4", "Income points", "$5,000 gets 20", (p) => p.monthlyIncome === 5000),
    E("BR-2.5", "Pass mark", "Exactly 60 points qualifies", (p, e) => e.knockout === "None" && e.points === 60),
    E("BR-2.5", "Pass mark", "Under 60 points is declined", (p, e) => e.knockout === "None" && e.points < 60),
    E("BR-3.1", "Increase tier", "70 points gets +10%", (p, e) => e.knockout === "None" && e.points === 70),
    E("BR-3.1", "Increase tier", "80 points gets +20%", (p, e) => e.knockout === "None" && e.points === 80),
    E("BR-3.1", "Increase tier", "90+ points gets +30%", (p, e) => e.knockout === "None" && e.points >= 90),
    E("BR-4.2", "Income cap", "Cap limits the increase", (p, e) => e.newLimit !== null && e.rawLimit > e.cap && e.newLimit > p.currentLimit),
    E("BR-4.2", "Income cap", "Already at cap: no increase", (p, e) => e.newLimit !== null && e.newLimit <= p.currentLimit),
    E("BR-4.3", "Rounding", "$50+ remainder still rounds down", (p, e) => e.newLimit !== null && e.rawLimit < e.cap && e.rawLimit % 100 >= 50),
  ];

  function coverage(people) {
    return EDGES.map((ed) => ({ ...ed,
      by: people.filter((p) => ed.t(p, expected(p))).map((p) => p.name) }));
  }

  const band = (v, table) => { for (const [min, pts] of table) if (v >= min) return pts; return 0; };
  const usd = (n) => "$" + Math.round(n).toLocaleString("en-US");

  function expected(p, R = RULES) {
    const dti = p.monthlyDebt / p.monthlyIncome;
    const usage = p.cardBalance / p.currentLimit;
    let knockout = "None";
    if (p.creditScore < R.minScore) knockout = "Score under " + R.minScore;
    else if (dti > R.maxDti) knockout = "DTI over " + Math.round(R.maxDti * 100) + "%";
    else if (p.late6mo > R.maxLate6mo) knockout = "Late payment in last 6 months";
    else if (p.accountMonths < R.minAccountMonths) knockout = "Account under " + R.minAccountMonths + " months";

    const scorePts = band(p.creditScore, R.scorePts);
    const u = R.usage;
    const usagePts = usage < u.low ? u.lowPts : usage <= u.high ? u.midPts : u.highPts;
    const onTimePts = band(p.onTimeMonths, R.onTimePts);
    const incomePts = p.monthlyIncome >= R.income.min ? R.income.pts : R.income.elsePts;
    const points = scorePts + usagePts + onTimePts + incomePts;
    const ok = knockout === "None" && points >= R.passPoints;

    const s = { dti, usage, knockout, scorePts, usagePts, onTimePts, incomePts, points,
      increasePct: null, rawLimit: null, cap: null, newLimit: null };
    if (ok) {
      s.increasePct = band(points, R.increase);
      s.rawLimit = (p.currentLimit * (100 + s.increasePct)) / 100;
      s.cap = p.monthlyIncome * R.capMultiple;
      s.newLimit = Math.floor(Math.min(s.rawLimit, s.cap) / R.roundTo) * R.roundTo;
    }
    s.decision = knockout !== "None" ? "Declined: " + knockout
      : !ok ? "Declined: " + points + " points (needs " + R.passPoints + ")"
      : s.newLimit <= p.currentLimit ? "No increase: at income cap"
      : "Approved: " + usd(p.currentLimit) + " → " + usd(s.newLimit);
    return s;
  }

  function fmt(f, v) {
    if (v === null || v === undefined) return "—";
    if (f === "pct") return (v * 100).toFixed(1) + "%";
    if (f === "money") return usd(v);
    if (f === "pts") return v + " pts";
    if (f === "inc") return "+" + v + "%";
    return String(v);
  }

  const same = (a, b) => (typeof a === "number" && typeof b === "number")
    ? Math.abs(a - b) < 1e-9 : a === b;

  // Compare expected vs system, step by step.
  function compare(exp, sys) {
    const rows = STEPS.map((st) => ({ ...st, e: exp[st.k], s: sys[st.k], ok: same(exp[st.k], sys[st.k]) }));
    const firstBad = rows.find((r) => !r.ok) || null;
    const status = exp.decision !== sys.decision ? "fail" : firstBad ? "warn" : "pass";
    return { rows, firstBad, status };
  }

  const api = { RULES, STEPS, GROUPS, META, EDGES, coverage, expected, compare, fmt, usd };
  if (typeof module !== "undefined") module.exports = api; else window.Rules = api;
})();
