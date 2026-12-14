// The business rules document ("Credit Line Increase Strategy"), written out from RULES so the
// document, the tester and the "Try changing the math" panel can never disagree.
//   strategyDoc(R, META, example)  -> the document as sections (example = { person, result } or null)
//   toMarkdown(doc) / toHtml(doc)  -> the same document as a file or as page HTML
//   PARAMS / getParam / setParam   -> every number in the rules that the page lets you edit
//   whatChanges(people, R0, R1, expected) -> each person's decision before and after an edit
// Run `node build.js` to regenerate the example file credit-line-increase-strategy.md.
(function () {
  // The variables the engine is given, and where a bank would get each one.
  const INPUTS = [
    { k: "creditScore", name: "Credit score", unit: "points (300–850)", source: "Credit bureau pull" },
    { k: "monthlyIncome", name: "Monthly income", unit: "$ per month", source: "Stated on the application, verified" },
    { k: "monthlyDebt", name: "Monthly debt payments", unit: "$ per month", source: "Credit bureau tradelines" },
    { k: "cardBalance", name: "Card balance", unit: "$", source: "Core card system" },
    { k: "currentLimit", name: "Current credit limit", unit: "$", source: "Core card system" },
    { k: "onTimeMonths", name: "On-time payment months", unit: "months", source: "Payment history" },
    { k: "late6mo", name: "Late payments in last 6 months", unit: "count", source: "Payment history" },
    { k: "accountMonths", name: "Account age", unit: "months", source: "Core card system" },
  ];

  const pct = (x) => +(x * 100).toFixed(2) + "%";
  const usd = (n) => "$" + Number(n).toLocaleString("en-US");
  // A band table like [[750, 40], [700, 30]] (highest first) as readable ranges.
  function bandRows(table, unit, below, fmtV = String) {
    const rows = table.map(([min, v], i) => {
      const prev = i ? table[i - 1][0] : null;
      const range = prev === null ? `${min}${unit} or more`
        : prev - 1 === min ? `${min}${unit}` : `${min}–${prev - 1}${unit}`;
      return [range, fmtV(v)];
    });
    if (below !== undefined && table.length) rows.push([`Under ${table[table.length - 1][0]}${unit}`, fmtV(below)]);
    return rows;
  }

  function strategyDoc(R, META, example) {
    const u = R.usage;
    const S = [];
    S.push({ id: "1", title: "Purpose", text: [
      "This document sets the rules for deciding whether an existing cardholder gets a credit line increase, and how big it is. "
      + "The decision engine and the QA tester both implement these rules. Every rule has an ID (BR-x.y) that test results and defects refer to.",
    ] });
    S.push({ id: "2", title: "Input variables", text: ["The engine receives these for each customer. Variable names are the API field names."],
      table: { head: ["Variable", "Meaning", "Unit", "Source"], rows: INPUTS.map((v) => ["`" + v.k + "`", v.name, v.unit, v.source]) } });
    S.push({ id: "3", title: "Calculated variables", formulas: [
      ["BR-1.2", "dti", "monthlyDebt ÷ monthlyIncome", "Debt-to-income ratio. Not rounded."],
      ["BR-2.2", "usage", "cardBalance ÷ currentLimit", "Card usage (utilisation). Not rounded."],
      ["BR-2.5", "points", "scorePts + usagePts + onTimePts + incomePts", "Scorecard total, see BR-2."],
      ["BR-4.1", "rawLimit", "currentLimit × (1 + increasePct ÷ 100)", "Limit before the cap."],
      ["BR-4.2", "cap", `${R.capMultiple} × monthlyIncome`, "Highest limit allowed for this income."],
      ["BR-4.3", "newLimit", `floor(min(rawLimit, cap) ÷ ${R.roundTo}) × ${R.roundTo}`, `Always rounded DOWN to the nearest ${usd(R.roundTo)}.`],
    ] });
    S.push({ id: "BR-1", title: "Cutoffs (instant decline)", text: ["Checked in this order. The first one hit is the decline reason on the customer's notice."],
      table: { head: ["Rule", "Decline when", "Allowed at the edge"], rows: [
        ["BR-1.1", `creditScore < ${R.minScore}`, `A score of exactly ${R.minScore} is allowed`],
        ["BR-1.2", `dti > ${pct(R.maxDti)}`, `DTI of exactly ${pct(R.maxDti)} is allowed`],
        ["BR-1.3", `late6mo > ${R.maxLate6mo}`, `${R.maxLate6mo} late payment${R.maxLate6mo === 1 ? "" : "s"} allowed`],
        ["BR-1.4", `accountMonths < ${R.minAccountMonths}`, `An account of exactly ${R.minAccountMonths} months is allowed`],
      ] } });
    S.push({ id: "BR-2", title: "Points scorecard", text: [`Add up the four scores. The customer needs at least ${R.passPoints} points (BR-2.5).`],
      subs: [
        { title: "BR-2.1 Credit score → scorePts", table: { head: ["Credit score", "Points"], rows: bandRows(R.scorePts, "", 0) } },
        { title: "BR-2.2 Card usage → usagePts", table: { head: ["usage", "Points"], rows: [
          [`Under ${pct(u.low)}`, String(u.lowPts)], [`${pct(u.low)} to ${pct(u.high)} (both included)`, String(u.midPts)], [`Over ${pct(u.high)}`, String(u.highPts)]] } },
        { title: "BR-2.3 On-time months → onTimePts", table: { head: ["On-time months", "Points"], rows: bandRows(R.onTimePts, "", 0) } },
        { title: "BR-2.4 Monthly income → incomePts", table: { head: ["Monthly income", "Points"], rows: [
          [`${usd(R.income.min)} or more`, String(R.income.pts)], [`Under ${usd(R.income.min)}`, String(R.income.elsePts)]] } },
      ] });
    S.push({ id: "BR-3", title: "Increase tier", text: ["The total points pick the size of the increase."],
      table: { head: ["Total points", "increasePct"], rows: bandRows(R.increase, " pts", undefined, (v) => "+" + v + "%") } });
    S.push({ id: "BR-4", title: "New limit", text: [
      `rawLimit = currentLimit × (1 + increasePct ÷ 100). The new limit can't be more than cap = ${R.capMultiple} × monthlyIncome. `
      + `Take the lower of the two and round it DOWN to the nearest ${usd(R.roundTo)}, even when the remainder is half or more.`,
    ] });
    S.push({ id: "BR-5", title: "Decision", text: ["Exactly one of these, checked in order:"],
      list: ["Declined: <cutoff reason> (BR-1)", `Declined: <points> points (needs ${R.passPoints}) (BR-2.5)`,
        "No increase: at income cap, when newLimit ≤ currentLimit (BR-4.2)", "Approved: <currentLimit> → <newLimit>"] });
    if (example) {
      const p = example.person, e = example.result;
      const rows = [
        ["dti", `${usd(p.monthlyDebt)} ÷ ${usd(p.monthlyIncome)}`, pct(e.dti)],
        ["usage", `${usd(p.cardBalance)} ÷ ${usd(p.currentLimit)}`, pct(e.usage)],
        ["Cutoff hit", "BR-1", e.knockout],
        ["points", `${e.scorePts} + ${e.usagePts} + ${e.onTimePts} + ${e.incomePts}`, String(e.points)],
      ];
      if (e.increasePct !== null) rows.push(
        ["increasePct", `${e.points} points (BR-3)`, "+" + e.increasePct + "%"],
        ["rawLimit", `${usd(p.currentLimit)} × ${(1 + e.increasePct / 100).toFixed(2)}`, usd(e.rawLimit)],
        ["cap", `${R.capMultiple} × ${usd(p.monthlyIncome)}`, usd(e.cap)],
        ["newLimit", `floor(min(${usd(e.rawLimit)}, ${usd(e.cap)}) ÷ ${R.roundTo}) × ${R.roundTo}`, usd(e.newLimit)]);
      rows.push(["Decision", "BR-5", e.decision]);
      S.push({ id: "A", title: `Worked example: ${p.name}`, text: [
        `Inputs: score ${p.creditScore}, income ${usd(p.monthlyIncome)}/mo, debts ${usd(p.monthlyDebt)}/mo, balance ${usd(p.cardBalance)}, `
        + `limit ${usd(p.currentLimit)}, ${p.onTimeMonths} on-time months, ${p.late6mo} late, account ${p.accountMonths} months.`],
      table: { head: ["Variable", "Math", "Result"], rows } });
    }
    return { title: META.doc, meta: [["Version", META.version], ["Owner", META.owner], ["Status", META.signoff]],
      note: "Sample document for the Verdict demo. All rules and people are made up.", sections: S };
  }

  // ---- Output: Markdown file and page HTML
  const mdCell = (s) => String(s).replace(/\|/g, "\\|");
  function mdTable(t) {
    return ["| " + t.head.map(mdCell).join(" | ") + " |", "|" + t.head.map(() => " --- ").join("|") + "|",
      ...t.rows.map((r) => "| " + r.map(mdCell).join(" | ") + " |")].join("\n");
  }
  function toMarkdown(doc) {
    const out = [`# ${doc.title}`, "", doc.meta.map(([k, v]) => `**${k}:** ${v}`).join("  \n"), "", `_${doc.note}_`];
    for (const s of doc.sections) {
      out.push("", `## ${s.id}. ${s.title}`, "");
      for (const t of s.text || []) out.push(t, "");
      if (s.formulas) out.push(mdTable({ head: ["Rule", "Formula", "Notes"], rows: s.formulas.map(([id, v, f, n]) => [id, "`" + v + " = " + f + "`", n]) }), "");
      if (s.table) out.push(mdTable(s.table), "");
      for (const sub of s.subs || []) out.push(`### ${sub.title}`, "", mdTable(sub.table), "");
      if (s.list) out.push(s.list.map((x, i) => `${i + 1}. ${x}`).join("\n"), "");
    }
    return out.join("\n").replace(/\n{3,}/g, "\n\n").trim() + "\n";
  }

  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const code = (s) => esc(s).replace(/`([^`]+)`/g, "<code>$1</code>");
  const htmlTable = (t) => `<div class="scroll"><table><thead><tr>${t.head.map((h) => `<th>${esc(h)}</th>`).join("")}</tr></thead>`
    + `<tbody>${t.rows.map((r) => `<tr>${r.map((c) => `<td>${code(c)}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`;
  function toHtml(doc) {
    let h = `<h3 class="doc-title">${esc(doc.title)}</h3><dl class="kv">${doc.meta.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join("")}</dl>`
      + `<p class="soft doc-note">${esc(doc.note)}</p>`;
    for (const s of doc.sections) {
      h += `<section class="doc-sec"><h4>${esc(s.id)}. ${esc(s.title)}</h4>`;
      for (const t of s.text || []) h += `<p>${code(t)}</p>`;
      if (s.formulas) h += `<div class="formulas">${s.formulas.map(([id, v, f, n]) => `<div><span class="rid">${esc(id)}</span><code>${esc(v)} = ${esc(f)}</code><small>${esc(n)}</small></div>`).join("")}</div>`;
      if (s.table) h += htmlTable(s.table);
      for (const sub of s.subs || []) h += `<h5>${esc(sub.title)}</h5>` + htmlTable(sub.table);
      if (s.list) h += `<ol>${s.list.map((x) => `<li>${esc(x)}</li>`).join("")}</ol>`;
      h += "</section>";
    }
    return h;
  }

  // ---- Every editable number in RULES. "scale: 100" shows a ratio as a percent.
  const P = (path, label, o = {}) => ({ path, label, ...o });
  const PARAMS = [
    P("minScore", "Decline if credit score is under", { group: "BR-1 Cutoffs" }),
    P("maxDti", "Decline if DTI is over", { group: "BR-1 Cutoffs", scale: 100, unit: "%" }),
    P("maxLate6mo", "Decline if late payments in 6 months are over", { group: "BR-1 Cutoffs" }),
    P("minAccountMonths", "Decline if account months are under", { group: "BR-1 Cutoffs" }),
    ...[0, 1, 2, 3].flatMap((i) => [P(`scorePts.${i}.0`, `Score of at least`, { group: "BR-2.1 Score points", pair: "gets" }), P(`scorePts.${i}.1`, "points", { group: "BR-2.1 Score points" })]),
    P("usage.low", "Usage under", { group: "BR-2.2 Usage points", scale: 100, unit: "%", pair: "gets" }), P("usage.lowPts", "points", { group: "BR-2.2 Usage points" }),
    P("usage.high", "Usage over", { group: "BR-2.2 Usage points", scale: 100, unit: "%", pair: "gets" }), P("usage.highPts", "points", { group: "BR-2.2 Usage points" }),
    P("usage.midPts", "Usage in between gets", { group: "BR-2.2 Usage points" }),
    ...[0, 1].flatMap((i) => [P(`onTimePts.${i}.0`, "On-time months of at least", { group: "BR-2.3 On-time points", pair: "gets" }), P(`onTimePts.${i}.1`, "points", { group: "BR-2.3 On-time points" })]),
    P("income.min", "Income of at least", { group: "BR-2.4 Income points", unit: "$", pair: "gets" }), P("income.pts", "points", { group: "BR-2.4 Income points" }),
    P("income.elsePts", "Lower income gets", { group: "BR-2.4 Income points" }),
    P("passPoints", "Points needed to qualify", { group: "BR-2.5 Pass mark" }),
    ...[0, 1, 2].flatMap((i) => [P(`increase.${i}.0`, "Points of at least", { group: "BR-3 Increase tier", pair: "get +" }), P(`increase.${i}.1`, "", { group: "BR-3 Increase tier", unit: "%" })]),
    P("capMultiple", "Cap = monthly income ×", { group: "BR-4 New limit" }),
    P("roundTo", "Round down to the nearest", { group: "BR-4 New limit", unit: "$" }),
  ];
  const clone = (R) => JSON.parse(JSON.stringify(R));
  const walkTo = (o, path) => { const ks = path.split("."); const last = ks.pop(); for (const k of ks) o = o[k]; return [o, last]; };
  function getParam(R, prm) { const [o, k] = walkTo(R, prm.path); return +(o[k] * (prm.scale || 1)).toFixed(4); }
  // The math reads band tables highest first. Edits keep the order you typed (so inputs don't jump
  // while you type); normalize() gives the sorted copy to calculate with.
  function normalize(R) {
    const n = clone(R);
    for (const t of ["scorePts", "onTimePts", "increase"]) n[t].sort((a, b) => b[0] - a[0]);
    return n;
  }
  // Returns new rules and never changes R.
  function setParam(R, prm, shown) {
    const v = Number(shown);
    if (shown === "" || !Number.isFinite(v) || v < 0) throw new Error("Use a number of 0 or more");
    if (prm.path === "roundTo" && v < 1) throw new Error("Round to at least $1");
    if (prm.path === "capMultiple" && v <= 0) throw new Error("The cap multiple must be above 0");
    const next = clone(R);
    const [o, k] = walkTo(next, prm.path);
    o[k] = v / (prm.scale || 1);
    return next;
  }

  // Each person's decision under the signed-off rules and under the edited ones.
  function whatChanges(people, R0, R1, expected) {
    return people.map((p) => {
      const before = expected(p, R0).decision, after = expected(p, R1).decision;
      const ok = (d) => d.startsWith("Approved");
      const kind = before === after ? "same" : ok(after) && !ok(before) ? "approved" : ok(before) && !ok(after) ? "declined" : "changed";
      return { name: p.name, before, after, kind };
    });
  }

  const api = { INPUTS, PARAMS, normalize, strategyDoc, toMarkdown, toHtml, getParam, setParam, whatChanges };
  if (typeof module !== "undefined") module.exports = api; else window.Strategy = api;
})();
