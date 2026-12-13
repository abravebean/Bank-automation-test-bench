// Builds index.html by putting rules.js, engine.js and people.js inside page.html. Run: node build.js
const fs = require("fs");
const read = (f) => fs.readFileSync(__dirname + "/" + f, "utf8");
const html = read("page.html")
  .replace("/*RULES*/", () => read("rules.js"))
  .replace("/*ENGINE*/", () => read("engine.js"))
  .replace("/*PEOPLE*/", () => read("people.js"))
  .replace("/*SUMMARY*/", () => read("summary.js"))
  .replace("/*ENVS*/", () => read("envs.js"));
fs.writeFileSync(__dirname + "/index.html", html);
console.log("Wrote index.html");
