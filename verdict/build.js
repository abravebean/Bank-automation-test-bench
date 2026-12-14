// Builds the Verdict page two ways from page.html:
//   index.html                     one self-contained file (hosted artifact, server.js, Docker)
//   credit-line-increase-strategy.md  the example business rules document (also in the showcase copy)
//   ../public/showcase/verdict/    the Ledgerline showcase copy. The showcase's security policy
//                                  allows scripts from files only, so every script becomes a .js file.
// Run: node build.js          -> writes both
//      node build.js --check  -> fails if the showcase copy is out of date (CI runs this)
const fs = require("fs");
const path = require("path");
const read = (f) => fs.readFileSync(path.join(__dirname, f), "utf8");
const MODULES = { RULES: "rules.js", ENGINE: "engine.js", PEOPLE: "people.js", SUMMARY: "summary.js", ENVS: "envs.js", STRATEGY: "strategy.js" };
const page = read("page.html");

// 1. Self-contained page
let single = page;
for (const [k, f] of Object.entries(MODULES)) single = single.replace(`/*${k}*/`, () => read(f));

// 2. Showcase copy: module scripts by src, the remaining inline scripts moved into files
const files = {};
let show = page;
for (const [k, f] of Object.entries(MODULES)) {
  show = show.replace(`<script>/*${k}*/</script>`, `<script src="${f}"></script>`);
  files[f] = read(f);
}
const names = ["app.js", "stack.js"];
show = show.replace(/<script>([\s\S]*?)<\/script>/g, (m, code) => {
  const name = names.shift();
  if (!name) throw new Error("page.html has more inline scripts than expected");
  files[name] = code.trim() + "\n";
  return `<script src="${name}"></script>`;
});
if (names.length) throw new Error("page.html has fewer inline scripts than expected");
show = show.replace("<body>\n", '<body>\n<nav style="padding:12px max(5vw,16px);font-size:15px;font-weight:600;border-bottom:1px solid var(--line)"><a href="/showcase/" style="color:inherit">← Ledgerline showcase</a></nav>\n');
files["index.html"] = show;

// 3. The example business rules document, written out from rules.js (strategy.js), with Dev Shah as the worked example.
const { RULES, META, expected } = require("./rules");
const strategy = require("./strategy");
const example = require("./people").PEOPLE.find((p) => p.name === "Dev Shah");
const DOC = "credit-line-increase-strategy.md";
const docText = strategy.toMarkdown(strategy.strategyDoc(RULES, META, { person: example, result: expected(example) }));
files[DOC] = docText;

const out = path.join(__dirname, "..", "public", "showcase", "verdict");
if (process.argv.includes("--check")) {
  const stale = Object.entries(files).filter(([f, c]) => {
    try { return fs.readFileSync(path.join(out, f), "utf8") !== c; } catch { return true; }
  }).map(([f]) => f);
  if (fs.readFileSync(path.join(__dirname, "index.html"), "utf8") !== single) stale.push("verdict/index.html");
  try { if (fs.readFileSync(path.join(__dirname, DOC), "utf8") !== docText) stale.push("verdict/" + DOC); } catch { stale.push("verdict/" + DOC); }
  if (stale.length) { console.error("Out of date, run `node build.js`: " + stale.join(", ")); process.exit(1); }
  console.log("Built pages are up to date.");
} else {
  fs.writeFileSync(path.join(__dirname, "index.html"), single);
  fs.writeFileSync(path.join(__dirname, DOC), docText);
  fs.mkdirSync(out, { recursive: true });
  for (const [f, c] of Object.entries(files)) fs.writeFileSync(path.join(out, f), c);
  console.log("Wrote index.html and public/showcase/verdict/ (" + Object.keys(files).length + " files)");
}
