// The environments, and how to judge them. Used by run-envs.js, start-envs.js, the page and test.js.
// "expect" is what SHOULD be deployed. "config" is what IS deployed (in real life you only learn that
// from the health check). Two drifts are planted: QA runs an old version, Prod-West has the wrong DTI cutoff.
(function () {
  const ENVS = [
    { id: "dev", name: "Dev", url: "http://localhost:4001", smokeOnly: false,
      expect: { version: "1.2", rulesVersion: "v3.2", dtiCutoff: 0.6 },
      config: { version: "1.2", dtiCutoff: 0.6 } },
    { id: "qa", name: "QA", url: "http://localhost:4002", smokeOnly: false,
      expect: { version: "1.2", rulesVersion: "v3.2", dtiCutoff: 0.6 },
      config: { version: "1.1", dtiCutoff: 0.6 }, planted: true }, // drift: redeployed from an old image
    { id: "prod-east", name: "Prod-East", url: "http://localhost:4003", smokeOnly: true,
      expect: { version: "1.2", rulesVersion: "v3.2", dtiCutoff: 0.6 },
      config: { version: "1.2", dtiCutoff: 0.6 } },
    { id: "prod-west", name: "Prod-West", url: "http://localhost:4004", smokeOnly: true,
      expect: { version: "1.2", rulesVersion: "v3.2", dtiCutoff: 0.6 },
      config: { version: "1.2", dtiCutoff: 0.55 }, planted: true }, // drift: old cutoff left in config
  ];

  // Prod gets only approved synthetic smoke profiles, read-only.
  const SMOKE = ["Maya Brooks", "Dev Shah", "Lena Ortiz", "Eli Brown", "Ava Wilson"];

  // Compare what an environment reports with what should be deployed.
  function healthCheck(env, h) {
    return Object.keys(env.expect).map((k) => ({ k, want: env.expect[k], got: h ? h[k] : "no answer",
      ok: !!h && h[k] === env.expect[k] }));
  }

  // For each person: did every environment that ran them give the same decision?
  function parity(matrix) {
    return Object.keys(matrix).map((name) => {
      const ds = Object.values(matrix[name]).filter(Boolean).map((r) => r.decision);
      return { name, agree: new Set(ds).size <= 1, decisions: matrix[name] };
    });
  }

  const api = { ENVS, SMOKE, healthCheck, parity };
  if (typeof module !== "undefined") module.exports = api; else window.Envs = api;
})();
