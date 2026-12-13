#!/usr/bin/env node
// CI gate on a ZAP baseline report: fails on any High alert, and on any Medium alert whose rule
// id is not accepted (WARN, with a reason) in rules.tsv. Prints the full alert table either way.
//   node scripts/zap-gate.js security/zap/report.json security/zap/rules.tsv
const fs = require('fs');
const { summarizeZap } = require('../lib/security/zap');

const [reportFile, rulesFile] = process.argv.slice(2);
const s = summarizeZap(JSON.parse(fs.readFileSync(reportFile, 'utf8')));
const accepted = new Set(
  fs.readFileSync(rulesFile, 'utf8').split('\n').filter((l) => /^\d+\tWARN\t/.test(l)).map((l) => l.split('\t')[0]),
);
console.table(s.alerts.map(({ id, name, risk, count }) => ({ id, name, risk, count, accepted: accepted.has(String(id)) })));
const blocking = s.alerts.filter((a) => a.riskcode >= 3 || (a.riskcode === 2 && !accepted.has(String(a.id))));
if (blocking.length) {
  console.error(`Unreviewed High/Medium ZAP alerts: ${blocking.map((a) => `${a.id} ${a.name}`).join(', ')}`);
  process.exit(1);
}
console.log(`ZAP gate passed: ${s.byRisk.High} high, ${s.byRisk.Medium} medium (all reviewed), ${s.byRisk.Low} low.`);
