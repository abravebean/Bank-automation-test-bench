// Writes WireMock stub files for the fake credit bureau: one per test person, plus "not found".
// Run: node make-bureau-mappings.js   (writes wiremock/mappings/*.json)
const fs = require("fs");
const path = require("path");
const { PEOPLE } = require("./people");
const dir = path.join(__dirname, "wiremock", "mappings");
fs.mkdirSync(dir, { recursive: true });
for (const f of fs.readdirSync(dir)) fs.unlinkSync(path.join(dir, f));

for (const p of PEOPLE) {
  fs.writeFileSync(path.join(dir, `score-${p.ssn}.json`), JSON.stringify({
    request: { method: "GET", urlPath: "/bureau/v1/score", queryParameters: { ssn: { equalTo: p.ssn } } },
    response: { status: 200, headers: { "Content-Type": "application/json" },
      jsonBody: { ssn: p.ssn, score: p.creditScore, bureau: "Fake Bureau (test data)" } },
  }, null, 2));
}
fs.writeFileSync(path.join(dir, "zz-not-found.json"), JSON.stringify({
  priority: 10,
  request: { method: "GET", urlPath: "/bureau/v1/score" },
  response: { status: 404, headers: { "Content-Type": "application/json" }, jsonBody: { error: "No such test profile" } },
}, null, 2));
console.log(`Wrote ${PEOPLE.length + 1} WireMock mappings to wiremock/mappings`);
