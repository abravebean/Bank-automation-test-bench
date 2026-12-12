// Live numbers on the case study page (moved out of the HTML so the page works under a strict CSP).
// Live numbers from this server. Written as text only.
fetch('/api/showcase/stats').then((r) => r.json()).then((s) => {
  document.getElementById('k-tests').textContent = (s.liveTests + s.labRuns).toLocaleString();
}).catch(() => {});
fetch('/api/showcase/matrix/last').then((r) => (r.status === 200 ? r.json() : null)).then((m) => {
  if (!m) return;
  const killed = new Set(m.cells.filter((c) => c.row !== 'off' && c.row === c.probe && c.caught).map((c) => c.row)).size;
  document.getElementById('k-score').textContent = `${killed}/20`;
  document.getElementById('k-false').textContent = String(m.cells.filter((c) => c.row === 'off' && c.caught).length);
}).catch(() => {});
