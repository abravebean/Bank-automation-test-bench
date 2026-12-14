// Proves the tester works: run with `node test.js`.
const assert = require("assert");
const { expected, compare, coverage } = require("./rules");
const { decide } = require("./engine");
const { PEOPLE, GOLDEN } = require("./people");

const want = { // what each planted bug should cause
  "Dev Shah": ["fail", "knockout"],     // bug 2: >= 60%
  "Grace Kim": ["fail", "usage"],       // bug 1: usage rounded up, loses 10 points
  "Sara Quinn": ["fail", "usage"],      // bug 1: usage rounded down, gains 10 points
  "Nora Patel": ["warn", "usage"],      // bug 1: math wrong, decision still right
  "Eli Brown": ["fail", "newLimit"],    // bug 3: rounds up
};

assert.strictEqual(Object.keys(GOLDEN).length, PEOPLE.length, "every person has a hand-checked answer");
for (const p of PEOPLE) {
  const exp = expected(p);
  const buggy = compare(exp, decide(p, { bugs: true }));
  const fixed = compare(exp, decide(p, { bugs: false }));
  const [st, step] = want[p.name] || ["pass", null];
  console.log(`${buggy.status.padEnd(4)} ${p.name.padEnd(12)} ${exp.decision}`
    + (buggy.firstBad ? `   <- first bad: ${buggy.firstBad.k}` : ""));
  assert.strictEqual(exp.decision, GOLDEN[p.name], p.name + ": rules math disagrees with hand-checked answer");
  assert.strictEqual(buggy.status, st, p.name + " status");
  assert.strictEqual(buggy.firstBad && buggy.firstBad.k, step, p.name + " first bad step");
  assert.strictEqual(fixed.status, "pass", p.name + " should pass on the fixed engine");
  assert.ok(p.onTimeMonths <= p.accountMonths, p.name + " on-time months can't exceed account age");
  assert.ok(/^900-\d\d-\d{4}$/.test(p.ssn), p.name + " must use a 900-range test SSN");
}
const gaps = coverage(PEOPLE).filter((e) => !e.by.length);
assert.deepStrictEqual(gaps.map((g) => g.edge), [], "uncovered rule edges");
// Environments: each one judged on its own, then compared with each other.
const { ENVS, SMOKE, healthCheck, parity } = require("./envs");
const { health } = require("./engine");
const matrix = Object.fromEntries(PEOPLE.map((p) => [p.name, {}]));
const envFails = {};
for (const e of ENVS) {
  const ppl = e.smokeOnly ? PEOPLE.filter((p) => SMOKE.includes(p.name)) : PEOPLE;
  envFails[e.id] = ppl.filter((p) => {
    const sys = decide(p, e.config);
    matrix[p.name][e.id] = { decision: sys.decision };
    return compare(expected(p), sys).status !== "pass";
  }).map((p) => p.name);
  envFails[e.id + " health"] = healthCheck(e, health(e.id, e.config)).filter((x) => !x.ok).map((x) => x.k);
}
assert.deepStrictEqual(envFails, {
  "dev": [], "dev health": [],
  "qa": ["Eli Brown"], "qa health": ["version"],                      // stale deploy
  "prod-east": [], "prod-east health": [],
  // config drift: Dev wrongly declined, Lena declined for the wrong reason (it would go on her decline notice)
  "prod-west": ["Dev Shah", "Lena Ortiz"], "prod-west health": ["dtiCutoff"],
}, "environment results");
assert.deepStrictEqual(parity(matrix).filter((x) => !x.agree).map((x) => x.name), ["Dev Shah", "Lena Ortiz", "Eli Brown"]);
console.log("Environments: QA stale version and Prod-West config drift both caught (health + behaviour + parity).");

// The business rules document and "Try changing the math" (strategy.js).
const S = require("./strategy");
const { RULES, META } = require("./rules");
const devShah = PEOPLE.find((p) => p.name === "Dev Shah");
const md = S.toMarkdown(S.strategyDoc(RULES, META, { person: devShah, result: expected(devShah) }));
for (const want of ["creditScore < 600", "dti > 60%", "`cap = 3 × monthlyIncome`", "`newLimit = floor(min(rawLimit, cap) ÷ 100) × 100`",
  "| 700–749 | 30 |", "| 60–74 pts | +10% |", "Worked example: Dev Shah", "| Decision | BR-5 | " + GOLDEN["Dev Shah"] + " |"]) {
  assert.ok(md.includes(want), "rules document should say: " + want);
}
for (const q of S.PARAMS) assert.strictEqual(S.setParam(RULES, q, S.getParam(RULES, q)).toString(), RULES.toString(), q.path + " round-trips");
assert.ok(S.whatChanges(PEOPLE, RULES, RULES, expected).every((r) => r.kind === "same"), "no edit, no change");
const minScore = S.PARAMS.find((q) => q.path === "minScore");
const stricter = S.setParam(RULES, minScore, 650);
assert.strictEqual(RULES.minScore, 600, "editing never changes the signed-off rules");
const moved = S.whatChanges(PEOPLE, RULES, S.normalize(stricter), expected).filter((r) => r.kind !== "same");
// Omar (score 600) loses his approval; Rosa (599) and Leo (640) were already declined, now for the new reason.
assert.deepStrictEqual(moved.map((r) => [r.name, r.kind]), [["Rosa Diaz", "changed"], ["Omar Haddad", "declined"], ["Leo Martin", "changed"]], "raising the score cutoff to 650");
assert.ok(S.toMarkdown(S.strategyDoc(stricter, META)).includes("creditScore < 650"), "the document follows an edit");
// A band typed out of order still calculates highest-first.
const reordered = S.setParam(RULES, S.PARAMS.find((q) => q.path === "scorePts.3.0"), 760);
assert.strictEqual(S.normalize(reordered).scorePts[0][0], 760);
assert.throws(() => S.setParam(RULES, S.PARAMS.find((q) => q.path === "roundTo"), 0));
assert.throws(() => S.setParam(RULES, minScore, -1));
assert.throws(() => S.setParam(RULES, minScore, ""));
console.log("Rules document: written from the rules, follows edits, and edits never touch the signed-off rules.");

console.log(`\nAll checks passed: ${PEOPLE.length} hand-checked answers match, 3 planted bugs caught by 5 people,`
  + ` fixed engine passes all, ${coverage(PEOPLE).length}/${coverage(PEOPLE).length} rule edges covered.`);
