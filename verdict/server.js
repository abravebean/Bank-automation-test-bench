// One deployed engine "environment". No packages needed.
//   node server.js                         -> the tester page + demo engine on http://localhost:4000
// Environment settings (the same ones Docker Compose sets):
//   ENV_NAME=qa ENGINE_VERSION=1.1 DTI_CUTOFF=0.6 PORT=4002 BUREAU_URL=http://localhost:8080
//   BUGS=off is a shortcut for ENGINE_VERSION=1.2.
// Routes: GET /api/health, POST /api/decide, GET / (the tester page)
// With BUREAU_URL set, the engine pulls the credit score from the (fake) credit bureau by SSN,
// like a real engine would. In prod it refuses any SSN that isn't a 900-range test SSN.
const http = require("http");
const fs = require("fs");
const path = require("path");
const engine = require("./engine");

const ENV_NAME = process.env.ENV_NAME || "local";
const opts = {
  version: process.env.ENGINE_VERSION || (process.env.BUGS === "off" ? "1.2" : "1.0"),
  dtiCutoff: process.env.DTI_CUTOFF ? Number(process.env.DTI_CUTOFF) : 0.6,
};
const BUREAU = process.env.BUREAU_URL;
const PORT = process.env.PORT || 4000;
const isProd = ENV_NAME.startsWith("prod");

const send = (res, code, obj) => {
  res.writeHead(code, { "Content-Type": "application/json", "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Headers": "Content-Type" });
  res.end(JSON.stringify(obj));
};

http.createServer((req, res) => {
  if (req.method === "OPTIONS") return send(res, 204, {});
  if (req.method === "GET" && req.url === "/api/health") return send(res, 200, engine.health(ENV_NAME, opts));
  if (req.method === "POST" && req.url === "/api/decide") {
    let body = "";
    req.on("data", (c) => { body += c; if (body.length > 10000) req.destroy(); });
    req.on("end", async () => {
      let person;
      try { person = JSON.parse(body); } catch (e) { return send(res, 400, { error: "Send the person as JSON" }); }
      if (isProd && !/^900-\d\d-\d{4}$/.test(person.ssn || ""))
        return send(res, 403, { error: "Prod only accepts approved 900-range test profiles" });
      if (BUREAU && person.ssn) {
        try {
          const r = await fetch(`${BUREAU}/bureau/v1/score?ssn=${encodeURIComponent(person.ssn)}`);
          if (!r.ok) return send(res, 502, { error: `Credit bureau answered ${r.status}` });
          person.creditScore = (await r.json()).score;
        } catch (e) { return send(res, 502, { error: "Credit bureau unreachable" }); }
      }
      send(res, 200, { env: ENV_NAME, version: opts.version, steps: engine.decide(person, opts) });
    });
    return;
  }
  res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
  res.end(fs.readFileSync(path.join(__dirname, "index.html")));
}).listen(PORT, () => console.log(`[${ENV_NAME}] engine ${opts.version}, DTI cutoff ${opts.dtiCutoff}, on :${PORT}`
  + (BUREAU ? `, bureau ${BUREAU}` : "")));
