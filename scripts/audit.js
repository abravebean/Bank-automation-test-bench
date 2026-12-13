#!/usr/bin/env node
// Defect tickets with proof, for a site you own. Read-only: it loads pages and follows links,
// never submits forms.
//
//   npm run audit -- https://your-site.example          # audit one page, prove each finding
//   npm run audit -- https://your-site.example --runs 1 # faster, weaker proof (default 3 runs)
//   npm run audit -- https://your-site.example --no-verify
//   npm run audit -- https://your-site.example --findings public/showcase/data/applypilot-tickets.json
//                                                       # re-verify existing tickets' repro specs
//
// Writes reports/<host>/<timestamp>/: index.html (tickets with Copy buttons; open it from disk),
// tickets.md (GitHub), tickets-jira.txt, tickets.txt, findings.json and the evidence files.
// A ticket is marked Verified only when its repro spec failed against the site on every run.
const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');
const { chromium } = require('playwright');
const { CHECKS, MOBILE, DOM_CHECKS } = require('../lib/tickets/checks');
const { scoreSeverity } = require('../lib/tickets/severity');
const { renderTicket } = require('../lib/tickets/render');
const { validateFinding } = require('../lib/tickets/finding');
const { watchPage, captureEvidence } = require('../lib/tickets/evidence');
const { verifyLive } = require('../lib/tickets/verify-live');
const { EXPLORER_DIR } = require('../lib/explorer/verify');

const ROOT = path.join(__dirname, '..');
const SHOWCASE = path.join(ROOT, 'public', 'showcase');
const VIEWER_HOOK = '<script src="render.js"></script>';

function parseArgs(argv) {
  const a = { runs: 3, verify: true };
  for (let i = 0; i < argv.length; i++) {
    const v = argv[i];
    if (v === '--runs') a.runs = Number(argv[++i]);
    else if (v === '--findings') a.findings = argv[++i];
    else if (v === '--out') a.out = argv[++i];
    else if (v === '--no-verify') a.verify = false;
    else if (!v.startsWith('--')) a.url = v;
    else throw new Error(`Unknown option ${v}`);
  }
  if (!a.url) throw new Error('Usage: npm run audit -- <url> [--runs N] [--no-verify] [--findings file.json] [--out dir]');
  const u = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(a.url) ? a.url : `https://${a.url}`);
  if (!['http:', 'https:'].includes(u.protocol)) throw new Error('Only http and https addresses');
  if (u.username || u.password) throw new Error('Leave credentials out of the address');
  a.url = u.href;
  if (!Number.isInteger(a.runs) || a.runs < 1) throw new Error('--runs must be a whole number, 1 or more');
  return a;
}

const reproCommand = (spec, origin) =>
  `EXPLORER_TARGET='${origin.replace(/'/g, '%27')}' npx playwright test -c playwright/explorer/gate.config.ts ${path.relative(EXPLORER_DIR, spec).split(path.sep).join('/')} --reporter=list`;

async function auditPage(url, dir, specDir) {
  const origin = new URL(url).origin;
  const rel = new URL(url).pathname + new URL(url).search;
  const date = new Date().toISOString();
  const browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM_PATH || undefined });
  const findings = [];
  try {
    const visit = async (viewport) => {
      const context = await browser.newContext({ viewport, ignoreHTTPSErrors: false });
      // A trace per visit, unless something else (a Playwright test runner) is already tracing it.
      const traced = await context.tracing.start({ screenshots: true, snapshots: true }).then(() => true, () => false);
      const page = await context.newPage();
      const log = watchPage(page);
      let response = null;
      try {
        response = await page.goto(url, { waitUntil: 'networkidle', timeout: 30_000 });
      } catch {
        response = await page.goto(url, { waitUntil: 'load', timeout: 30_000 }).catch(() => null);
      }
      const html = !!response && /html/i.test(response.headers()['content-type'] ?? '');
      return { context, page, log, response, request: context.request, url, viewport, traced, html };
    };
    const desktop = await visit({ width: 1280, height: 800 });
    const mobile = await visit(MOBILE);
    for (const visitCtx of [desktop, mobile]) {
      const mine = [];
      for (const check of CHECKS.filter((c) => !!c.mobile === (visitCtx === mobile) && (visitCtx.html || !DOM_CHECKS.has(c.key)))) {
        const hit = await check.run(visitCtx).catch((e) => ({ expected: 'The check runs', actual: `Check crashed: ${e.message}`, data: null, crashed: true }));
        if (!hit || hit.crashed) continue;
        const id = `AUD-${findings.length + 1}`;
        const { severity, rationale } = scoreSeverity(check);
        const spec = path.join(specDir, `${id.toLowerCase()}-${check.key}.spec.ts`);
        fs.writeFileSync(spec, check.spec(rel, hit.data));
        // A copy travels with the report, so whoever gets the ticket can run it too.
        fs.mkdirSync(path.join(dir, id), { recursive: true });
        fs.copyFileSync(spec, path.join(dir, id, 'repro.spec.ts'));
        const vp = `${visitCtx.viewport.width}×${visitCtx.viewport.height}`;
        const f = {
          id, title: check.title, severity, severity_rationale: rationale, area: check.area,
          environment: { url, browser: 'Chromium', viewport: vp, date },
          steps: [`Open ${url} in a ${vp} window${visitCtx === mobile ? ' (phone size)' : ''}`, ...(check.key === 'soft-404' ? [`Open ${origin}/ledgerline-audit-no-such-page`] : []), 'Wait for the page to finish loading', `Check: ${check.title.toLowerCase()}`],
          expected: hit.expected, actual: hit.actual,
          evidence: [...await captureEvidence({ page: visitCtx.page, log: visitCtx.log, dir, id }), { type: 'other', path: `${id}/repro.spec.ts` }],
          repro: { spec: path.relative(ROOT, spec).split(path.sep).join('/'), command: reproCommand(spec, origin), verified: false },
          tags: check.tags ?? [],
          details: hit.data,
        };
        findings.push(f);
        mine.push(f);
      }
      if (visitCtx.traced) {
        const trace = `trace-${visitCtx === mobile ? 'mobile' : 'desktop'}.zip`;
        await visitCtx.context.tracing.stop({ path: path.join(dir, trace) });
        for (const f of mine) f.evidence.push({ type: 'trace', path: trace });
      }
      await visitCtx.context.close();
    }
  } finally {
    await browser.close();
  }
  return findings;
}

async function prove(findings, origin, runs) {
  for (const f of findings) {
    if (!f.repro?.spec) continue;
    const spec = path.join(ROOT, f.repro.spec);
    if (!fs.existsSync(spec)) { console.log(`  ${f.id}: no spec at ${f.repro.spec}`); continue; }
    const r = await verifyLive(spec, origin, { runs });
    f.repro.verdict = r.verdict;
    f.repro.verified = r.verdict === 'verified';
    if (f.repro.verified) f.repro.verified_at = r.verified_at;
    else delete f.repro.verified_at;
    if (r.verdict !== 'verified') f.repro.note = r.runs.map((x) => x.error).filter(Boolean)[0] ?? undefined;
    console.log(`  ${f.id} ${f.title}: ${r.verdict}`);
  }
}

function writeReport(dir, data) {
  fs.mkdirSync(dir, { recursive: true });
  data.findings.forEach(validateFinding);
  const all = (fmt) => data.findings.map((f) => renderTicket(f, fmt)).join(fmt === 'github' ? '\n---\n\n' : '\n\n');
  fs.writeFileSync(path.join(dir, 'findings.json'), JSON.stringify(data, null, 2));
  fs.writeFileSync(path.join(dir, 'tickets.md'), all('github'));
  fs.writeFileSync(path.join(dir, 'tickets-jira.txt'), all('jira'));
  fs.writeFileSync(path.join(dir, 'tickets.txt'), all('plain'));
  // The viewer: the showcase tickets page, with the data as a script so it works from disk.
  fs.writeFileSync(path.join(dir, 'findings.js'), `window.TICKETS_DATA = ${JSON.stringify(data)};\n`);
  for (const f of ['tickets.css', 'tickets.js', 'render.js']) fs.copyFileSync(path.join(SHOWCASE, f), path.join(dir, f));
  const html = fs.readFileSync(path.join(SHOWCASE, 'tickets.html'), 'utf8');
  if (!html.includes(VIEWER_HOOK)) throw new Error(`public/showcase/tickets.html lost its ${VIEWER_HOOK} line`);
  fs.writeFileSync(path.join(dir, 'index.html'), html.replace(VIEWER_HOOK, `<script src="findings.js"></script>\n  ${VIEWER_HOOK}`));
}

async function main() {
  const a = parseArgs(process.argv.slice(2));
  const origin = new URL(a.url).origin;
  const host = new URL(a.url).host.replace(/[^a-z0-9.-]/gi, '_');
  const dir = path.resolve(a.out ?? path.join(ROOT, 'reports', host, new Date().toISOString().replace(/[:.]/g, '-')));
  fs.mkdirSync(dir, { recursive: true });
  let data;
  if (a.findings) {
    data = JSON.parse(fs.readFileSync(a.findings, 'utf8'));
    data.findings.forEach(validateFinding);
    // Evidence paths in a findings file are relative to that file; the report lives elsewhere.
    data.evidence_base = pathToFileURL(path.dirname(path.resolve(a.findings))).href + '/';
    console.log(`Re-verifying ${data.findings.length} ticket(s) against ${origin}`);
  } else {
    // Kept out of candidates/, which `npm run explore` wipes; the gate config runs tickets/**.
    const specDir = path.join(EXPLORER_DIR, 'tickets', `audit-${host}`);
    fs.rmSync(specDir, { recursive: true, force: true });
    fs.mkdirSync(specDir, { recursive: true });
    console.log(`Auditing ${a.url} (read-only)`);
    data = { target: a.url, generated_at: new Date().toISOString(), evidence_base: '', findings: await auditPage(a.url, dir, specDir) };
    console.log(`${data.findings.length} finding(s)`);
  }
  if (a.verify && data.findings.length) {
    console.log(`Proving each finding: its repro spec must fail ${a.runs} time(s) out of ${a.runs}`);
    await prove(data.findings, origin, a.runs);
  }
  data.generated_at = new Date().toISOString();
  writeReport(dir, data);
  const v = data.findings.filter((f) => f.repro?.verified).length;
  console.log(`\n${data.findings.length} ticket(s), ${v} verified. Open ${path.join(dir, 'index.html')}`);
}

if (require.main === module) main().catch((e) => { console.error(e.message); process.exit(1); });

module.exports = { parseArgs, auditPage, writeReport, reproCommand };
