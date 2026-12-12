// Reads an OWASP ZAP JSON report (zap-baseline.py -J) into a small summary for the showcase.
const RISK = ['Informational', 'Low', 'Medium', 'High'];

function summarizeZap(report) {
  const alerts = [];
  for (const site of report.site ?? []) {
    for (const a of site.alerts ?? []) {
      alerts.push({
        id: a.pluginid,
        name: a.name ?? a.alert,
        risk: RISK[Number(a.riskcode)] ?? 'Unknown',
        riskcode: Number(a.riskcode),
        count: Number(a.count ?? a.instances?.length ?? 0),
        cwe: a.cweid && a.cweid !== '-1' ? `CWE-${a.cweid}` : null,
        example: a.instances?.[0]?.uri ?? null,
      });
    }
  }
  alerts.sort((x, y) => y.riskcode - x.riskcode || x.name.localeCompare(y.name));
  const byRisk = Object.fromEntries(RISK.map((r) => [r, alerts.filter((a) => a.risk === r).length]));
  return { version: report['@version'] ?? null, generated: report['@generated'] ?? null, target: report.site?.[0]?.['@name'] ?? null, byRisk, alerts };
}

module.exports = { summarizeZap };
