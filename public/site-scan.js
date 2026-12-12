// "Scan any website" form on the Bug Hunt tab: POST /api/site-scan, show findings in a table.
(() => {
  const $ = (id) => document.getElementById(id);
  const cell = (tag, text, cls) => {
    const td = document.createElement(tag);
    td.textContent = text;
    if (cls) td.className = cls;
    return td;
  };

  $('scan-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const url = $('scan-url').value.trim();
    const html = $('scan-html').value.trim();
    if (!url && !html) { $('scan-status').textContent = 'Enter a link or paste some HTML.'; return; }
    $('scan-go').disabled = true;
    $('scan-results').replaceChildren();
    $('scan-shots').replaceChildren();
    $('scan-status').textContent = 'Scanning… (about 10–60 seconds per page)';
    try {
      const res = await fetch('/api/site-scan', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...(url ? { url, pages: Number($('scan-pages').value) } : { html }), uiOnly: $('scan-ui-only').checked }),
      });
      const report = await res.json();
      if (!res.ok) throw new Error(report.error || `HTTP ${res.status}`);
      const s = report.summary;
      $('scan-status').textContent = `${s.findings} findings on ${s.pages} page(s): ${s.high} high, ${s.medium} medium, ${s.low} low.`;
      // First-screen screenshots of the first page at each size.
      for (const [size, src] of Object.entries(report.pages[0]?.metrics?.shots || {})) {
        if (!src) continue;
        const fig = document.createElement('figure');
        const img = document.createElement('img');
        img.src = src;
        img.alt = `${size} screenshot of ${report.pages[0].target}`;
        fig.append(img, cell('figcaption', size));
        $('scan-shots').append(fig);
      }
      const table = document.createElement('table');
      table.className = 'bh-table';
      table.dataset.testid = 'scan-table';
      const head = document.createElement('tr');
      for (const h of ['Severity', 'Type', 'Problem', 'Where', 'Page']) head.append(cell('th', h));
      table.append(head);
      for (const p of report.pages) {
        for (const f of p.findings) {
          const tr = document.createElement('tr');
          const problem = cell('td', f.detail ? `${f.title} (${f.detail})` : f.title);
          // Bug report: steps to recreate, expected, actual.
          const details = document.createElement('details');
          const summary = document.createElement('summary');
          summary.textContent = 'Steps, expected, actual';
          const ol = document.createElement('ol');
          for (const st of f.steps || []) ol.append(cell('li', st));
          details.append(summary, ol, cell('p', `Expected: ${f.expected}`), cell('p', `Actual: ${f.actual}`));
          problem.append(details);
          tr.append(cell('td', f.severity, `scan-sev-${f.severity}`), cell('td', f.category),
            problem, cell('td', f.where), cell('td', p.target));
          table.append(tr);
        }
      }
      $('scan-results').append(table);
    } catch (err) {
      $('scan-status').textContent = `Scan failed: ${err.message}`;
    } finally {
      $('scan-go').disabled = false;
    }
  });
})();
