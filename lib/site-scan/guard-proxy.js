// A tiny forward proxy for the scanner's browser. Chromium sends every request through it, and it
// connects upstream only to public addresses on ports 80/443. It resolves the name itself and
// connects to the address that passed, so DNS rebinding and IP-literal URLs both hit the same check.
const http = require('http');
const net = require('net');
const { safeLookup } = require('../net-guard');

function startGuardProxy({ lookup = safeLookup, ports = [80, 443] } = {}) {
  const sockets = new Set();
  const allowed = (port) => !ports || ports.includes(port);

  /** Resolve through the guarded lookup: { address, family } or null when refused. */
  const resolve = (host) => new Promise((done) => {
    lookup(host.replace(/^\[|\]$/g, ''), {}, (err, address, family) => done(err ? null : { address, family }));
  });

  const server = http.createServer(async (req, res) => {
    let u;
    try { u = new URL(req.url); } catch { u = null; }
    const port = u && Number(u.port || 80);
    if (!u || u.protocol !== 'http:' || !allowed(port)) { res.writeHead(403).end('Blocked'); return; }
    const to = await resolve(u.hostname);
    if (!to) { res.writeHead(403).end('Blocked'); return; }
    const headers = { ...req.headers };
    delete headers['proxy-connection'];
    delete headers['proxy-authorization'];
    const up = http.request({ host: to.address, family: to.family, port, method: req.method, path: u.pathname + u.search, headers }, (r) => {
      res.writeHead(r.statusCode, r.headers);
      r.pipe(res);
    });
    up.on('error', () => { if (!res.headersSent) res.writeHead(502); res.end(); });
    res.on('close', () => up.destroy());
    req.pipe(up);
  });

  server.on('connection', (s) => { sockets.add(s); s.on('close', () => sockets.delete(s)); });

  server.on('connect', async (req, client, head) => {
    client.on('error', () => {});
    let u;
    try { u = new URL(`http://${req.url}`); } catch { u = null; }
    const port = u && Number(u.port);
    const to = u && allowed(port) ? await resolve(u.hostname) : null;
    if (!to) { client.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n'); return; }
    const up = net.connect({ host: to.address, family: to.family, port }, () => {
      client.write('HTTP/1.1 200 Connection Established\r\n\r\n');
      if (head.length) up.write(head);
      up.pipe(client);
      client.pipe(up);
    });
    up.on('error', () => client.destroy());
    client.on('close', () => up.destroy());
  });

  return new Promise((resolveStart, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => resolveStart({
      server: `http://127.0.0.1:${server.address().port}`,
      close: () => new Promise((done) => { server.close(() => done()); for (const s of sockets) s.destroy(); }),
    }));
  });
}

module.exports = { startGuardProxy };
