// A tiny stand-in for WireMock, for running without Docker. It serves the same files in
// wiremock/mappings (only the features those files use: method, urlPath, queryParameters.equalTo, priority).
// With Docker, the real WireMock image serves them instead.
const http = require("http");
const fs = require("fs");
const path = require("path");
const dir = path.join(__dirname, "wiremock", "mappings");
const maps = fs.readdirSync(dir).map((f) => JSON.parse(fs.readFileSync(path.join(dir, f), "utf8")))
  .sort((a, b) => (a.priority || 5) - (b.priority || 5));
const PORT = process.env.PORT || 8080;

http.createServer((req, res) => {
  const u = new URL(req.url, "http://x");
  const m = maps.find(({ request: r }) => r.method === req.method && r.urlPath === u.pathname
    && Object.entries(r.queryParameters || {}).every(([k, v]) => u.searchParams.get(k) === v.equalTo));
  if (!m) { res.writeHead(404); return res.end(); }
  res.writeHead(m.response.status, m.response.headers || {});
  res.end(JSON.stringify(m.response.jsonBody || {}));
}).listen(PORT, () => console.log(`[bureau] fake credit bureau with ${maps.length} stubs on :${PORT}`));
