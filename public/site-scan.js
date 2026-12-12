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
    $('scan-status').textContent = 'Scanning… (about 10–60 seconds per page)';
    try {
      const res = await fetch('/api/site-scan', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(url ? { url, pages: Number($('scan-pages').value) } : { html }),
      });
      const report = await res.json();
      if (!res.ok) throw new Error(report.error || `HTTP ${res.status}`);
      const s = report.summary;
      $('scan-status').textContent = `${s.findings} findings on ${s.pages} page(s): ${s.high} high, ${s.medium} medium, ${s.low} low.`;
      const table = document.createElement('table');
      table.className = 'bh-table';
      table.dataset.testid = 'scan-table';
      const head = document.createElement('tr');
      for (const h of ['Severity', 'Type', 'Problem', 'Where', 'Page']) head.append(cell('th', h));
      table.append(head);
      for (const p of report.pages) {
        for (const f of p.findings) {
          const tr = document.createElement('tr');
          tr.append(cell('td', f.severity, `scan-sev-${f.severity}`), cell('td', f.category),
            cell('td', f.detail ? `${f.title} (${f.detail})` : f.title), cell('td', f.where), cell('td', p.target));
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
