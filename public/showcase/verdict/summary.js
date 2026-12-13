// Builds the one-page summary for stakeholders. Used by the page and by the nightly job.
(function () {
  function summarize({ date, engine, meta, results, cov, golden, fingerprint }) {
    const n = { pass: 0, warn: 0, fail: 0 };
    results.forEach((r) => n[r.status]++);
    const covered = cov.filter((e) => e.by.length).length;
    const verdict = n.fail ? "NOT READY: the engine gives wrong decisions"
      : n.warn ? "CHECK: decisions right, but some math is wrong" : "READY: every step matches the rules";
    const bad = results.filter((r) => r.status !== "pass");
    const lines = [
      "# Verdict: credit line increase test summary",
      "",
      `**${verdict}**`,
      "",
      `- Result: ${n.pass} pass, ${n.warn} right answer with wrong math, ${n.fail} fail (${results.length} test people)`,
      `- Rule coverage: ${covered} of ${cov.length} rule edges tested`,
      `- Tester self-check: ${golden.match} of ${golden.total} hand-checked answers match`,
      `- Rules: ${meta.doc} ${meta.version} (${meta.signoff})`,
      `- Engine: ${engine}`,
      `- Run: ${date} · fingerprint ${fingerprint.slice(0, 12)}`,
      "",
    ];
    if (bad.length) {
      lines.push("| Person | What it tests | First bad step | Expected | Engine said |", "|---|---|---|---|---|");
      bad.forEach((r) => lines.push(`| ${r.name} | ${r.tests} | ${r.firstBad.id} ${r.firstBad.label} | ${r.e} | ${r.s} |`));
      lines.push("");
    }
    lines.push("All test data is made up. Test SSNs use the 900 range, which is never issued to real people.");
    return lines.join("\n");
  }
  const api = { summarize };
  if (typeof module !== "undefined") module.exports = api; else window.Summary = api;
})();
