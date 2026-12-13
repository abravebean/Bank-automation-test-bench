// Finding -> ticket text, ready to paste. Formats: github (Markdown), jira (wiki markup), plain.
// Plain JS with no imports so the tickets page loads this same file in the browser.
(function (root) {
  const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
  const status = (f) => {
    if (f.repro?.verified) return `Verified: the repro test failed on every run (${f.repro.verified_at})`;
    return f.repro ? 'Needs confirmation: run the repro command below' : 'Needs confirmation: follow the steps by hand';
  };
  const fixText = (f) => (f.status ? `${f.status}${f.fix_pr ? ` (${f.fix_pr})` : ''}` : '');
  const envLine = (e) => [e.url, e.browser, e.viewport, e.date].filter(Boolean).join(' · ');
  const link = (base, p) => {
    if (!base || /^[a-z]+:/i.test(p)) return p;
    try {
      return new URL(p, base.endsWith('/') ? base : `${base}/`).href;
    } catch {
      return `${base.replace(/\/$/, '')}/${p}`;
    }
  };

  function github(f, base) {
    const out = [`## [${cap(f.severity)}] ${f.title}`, '', `**Status:** ${status(f)}  `, `**Area:** ${f.area}  `, `**Environment:** ${envLine(f.environment)}`];
    if (f.status) out.push(`**Fix status:** ${fixText(f)}  `);
    if (f.severity_rationale) out.push(`**Why this severity:** ${f.severity_rationale}`);
    out.push('', '### Steps to reproduce', ...f.steps.map((s, i) => `${i + 1}. ${s}`), '', '### Expected', f.expected, '', '### Actual', f.actual);
    if (f.evidence?.length) out.push('', '### Evidence', ...f.evidence.map((e) => `- ${cap(e.type)}: ${link(base, e.path)}`));
    if (f.repro) out.push('', '### Reproduce automatically', '```sh', f.repro.command, '```');
    if (f.tags?.length) out.push('', `Labels: ${f.tags.join(', ')}`);
    return out.join('\n') + '\n';
  }

  function jira(f, base) {
    const out = [`h2. [${cap(f.severity)}] ${f.title}`, '', `*Status:* ${status(f)}`, `*Area:* ${f.area}`, `*Environment:* ${envLine(f.environment)}`];
    if (f.status) out.push(`*Fix status:* ${fixText(f)}`);
    if (f.severity_rationale) out.push(`*Why this severity:* ${f.severity_rationale}`);
    out.push('', 'h3. Steps to reproduce', ...f.steps.map((s) => `# ${s}`), '', 'h3. Expected', f.expected, '', 'h3. Actual', f.actual);
    if (f.evidence?.length) out.push('', 'h3. Evidence', ...f.evidence.map((e) => `* ${cap(e.type)}: ${link(base, e.path)}`));
    if (f.repro) out.push('', 'h3. Reproduce automatically', '{code:bash}', f.repro.command, '{code}');
    if (f.tags?.length) out.push('', `Labels: ${f.tags.join(', ')}`);
    return out.join('\n') + '\n';
  }

  function plain(f, base) {
    const out = [`[${f.severity.toUpperCase()}] ${f.title}`, `Status: ${status(f)}`, `Area: ${f.area}`, `Environment: ${envLine(f.environment)}`, ...(f.status ? [`Fix status: ${fixText(f)}`] : []), '', 'Steps to reproduce:', ...f.steps.map((s, i) => `  ${i + 1}. ${s}`), '', `Expected: ${f.expected}`, `Actual: ${f.actual}`];
    if (f.evidence?.length) out.push('', 'Evidence:', ...f.evidence.map((e) => `  - ${e.type}: ${link(base, e.path)}`));
    if (f.repro) out.push('', `Reproduce: ${f.repro.command}`);
    return out.join('\n') + '\n';
  }

  const FORMATS = { github, jira, plain };
  /** @param {object} f a finding  @param {'github'|'jira'|'plain'} format  @param {string} [base] URL that evidence paths are relative to */
  function renderTicket(f, format = 'github', base = '') {
    const fn = FORMATS[format];
    if (!fn) throw new Error(`Unknown ticket format "${format}": use github, jira or plain`);
    return fn(f, base);
  }

  const api = { renderTicket, FORMATS: Object.keys(FORMATS) };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.LedgerlineTickets = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
