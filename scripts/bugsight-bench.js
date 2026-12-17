#!/usr/bin/env node
// False-alarm bench: scan well-built public sites the way the public scanner does (guarded browser,
// no form POSTs) and list every finding. Bugs reported on these sites are mostly false alarms, so
// the list is a to-do for making the scanner trustworthy. Rerun after a change and compare.
//
//   npm run bench                  all sites
//   npm run bench -- github.com    sites whose URL contains "github.com"
//
// Writes reports/bench/latest.json (and a dated copy).
const fs = require('fs');
const path = require('path');
const { scanSite } = require('../lib/site-scan');

const SITES = [
  'https://example.com',
  'https://www.wikipedia.org',
  'https://developer.mozilla.org/en-US/',
  'https://github.com',
  'https://www.gov.uk',
  'https://news.ycombinator.com',
  'https://stripe.com',
  'https://www.bbc.com',
];

async function main() {
  const only = process.argv[2];
  const out = [];
  for (const url of SITES.filter((u) => !only || u.includes(only))) {
    const started = Date.now();
    try {
      const r = await scanSite({ url, pages: 1 }, { annotate: 0, guard: true, allowSubmit: false });
      const findings = r.pages.flatMap((p) => p.findings).map((f) => ({ severity: f.severity, category: f.category, title: f.title, where: String(f.where || '').slice(0, 160) }));
      out.push({ url, ms: Date.now() - started, findings });
      console.log(`\n${url}  ${findings.length} findings  ${Math.round((Date.now() - started) / 1000)}s`);
      for (const f of findings) console.log(`  ${f.severity.padEnd(6)} ${f.category.padEnd(11)} ${f.title}${f.where ? `  @ ${f.where.slice(0, 80)}` : ''}`);
    } catch (err) {
      out.push({ url, error: String(err.message).split('\n')[0] });
      console.log(`\n${url}  ERROR ${String(err.message).split('\n')[0]}`);
    }
  }
  const dir = path.join(__dirname, '..', 'reports', 'bench');
  fs.mkdirSync(dir, { recursive: true });
  const body = JSON.stringify({ ranAt: new Date().toISOString(), sites: out }, null, 2);
  fs.writeFileSync(path.join(dir, 'latest.json'), body);
  fs.writeFileSync(path.join(dir, `${new Date().toISOString().slice(0, 10)}.json`), body);
  console.log(`\nTotal: ${out.reduce((s, x) => s + (x.findings?.length || 0), 0)} findings on ${out.length} sites.`);
}

main();
