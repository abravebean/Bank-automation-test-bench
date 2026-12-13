#!/usr/bin/env node
// Find bugs on any website from just its link or its HTML. No source code, no API key.
//
//   npm run scan -- https://example.com              scan one page
//   npm run scan -- https://example.com --pages 5    plus 4 more pages from the same site
//   npm run scan -- saved-page.html                  scan HTML you saved or copied
//   pbpaste | npm run scan -- -                      scan HTML from the clipboard (macOS)
//   npm run scan -- page.html --base https://example.com/   load the page's images/CSS too
//   --ui-only     only what a visitor sees and clicks (layout, buttons, menus, a11y); faster
//   --pictures N  marked-up screenshots of the worst N bugs (default 10)
//   --no-links    skip checking every link (faster)
//   --json        print the JSON report instead of the table
//
// Reports are saved to reports/site-scan/.
const fs = require('fs');
const path = require('path');
const { scanSite, toMarkdown } = require('../lib/site-scan');

function arg(name) {
  const i = process.argv.indexOf(name);
  return i > -1 ? process.argv[i + 1] : undefined;
}

async function main() {
  const input = process.argv.slice(2).find((a, i, all) => (!a.startsWith('--') || a === '-') && !['--pages', '--base', '--pictures'].includes(all[i - 1]));
  if (!input) {
    console.error('Usage: npm run scan -- <url | file.html | -> [--pages N] [--base URL] [--ui-only] [--no-links] [--json]');
    process.exit(2);
  }
  let target;
  if (/^https?:\/\//i.test(input)) target = { url: input, pages: Number(arg('--pages') || 1) };
  else if (/^[\w-]+(\.[\w-]+)+(\/.*)?$/.test(input) && !fs.existsSync(input)) target = { url: `https://${input}`, pages: Number(arg('--pages') || 1) };
  else target = { html: input === '-' ? fs.readFileSync(0, 'utf8') : fs.readFileSync(input, 'utf8'), baseUrl: arg('--base') };

  const report = await scanSite(target, {
    checkLinks: !process.argv.includes('--no-links'),
    uiOnly: process.argv.includes('--ui-only'),
    annotate: Number(arg('--pictures') ?? 10),
    onProgress: (m) => console.error(`… ${m}`),
  });
  const dir = path.join(__dirname, '..', 'reports', 'site-scan');
  fs.mkdirSync(dir, { recursive: true });
  const name = `${(target.url ? new URL(target.url).hostname : 'pasted-html').replace(/[^\w.-]/g, '_')}-${report.scannedAt.replace(/[:.]/g, '-')}`;
  // Screenshots (desktop, tablet, phone) go next to the report as files.
  report.pages.forEach((p, i) => {
    for (const [size, data] of Object.entries(p.metrics.shots || {})) {
      if (!data) continue;
      const file = `${name}-page${i + 1}-${size}.jpg`;
      fs.writeFileSync(path.join(dir, file), Buffer.from(data.split(',')[1], 'base64'));
      p.metrics.shots[size] = file;
    }
    for (const f of p.findings) {
      if (!f.shot) continue;
      const file = `${name}-bug${f.rank}.jpg`;
      fs.writeFileSync(path.join(dir, file), Buffer.from(f.shot.split(',')[1], 'base64'));
      f.shot = file;
    }
  });
  fs.writeFileSync(path.join(dir, `${name}.json`), JSON.stringify(report, null, 2));
  const md = toMarkdown(report);
  fs.writeFileSync(path.join(dir, `${name}.md`), md);
  console.log(process.argv.includes('--json') ? JSON.stringify(report, null, 2) : md);
  console.error(`\nSaved reports/site-scan/${name}.md and .json`);
}

main().catch((err) => {
  console.error(err.message);
  process.exit(1);
});
