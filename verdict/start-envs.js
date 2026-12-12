// Starts the fake bureau and all 4 environments as plain Node processes (no Docker needed).
// Run: node start-envs.js   then, in another terminal: node run-envs.js
// The same settings live in docker-compose.envs.yml for running them as containers.
const { spawn } = require("child_process");
const path = require("path");
const { ENVS } = require("./envs");

const start = (file, env, tag) => {
  const p = spawn(process.execPath, [path.join(__dirname, file)], { env: { ...process.env, ...env }, stdio: "inherit" });
  p.on("exit", (c) => console.log(`[${tag}] stopped (${c})`));
  return p;
};
const kids = [start("bureau-stub.js", { PORT: "8080" }, "bureau")];
for (const e of ENVS) {
  kids.push(start("server.js", {
    ENV_NAME: e.id, PORT: new URL(e.url).port, ENGINE_VERSION: e.config.version,
    DTI_CUTOFF: String(e.config.dtiCutoff), BUREAU_URL: "http://localhost:8080",
  }, e.id));
}
const stop = () => { kids.forEach((k) => k.kill()); process.exit(0); };
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
