require("dotenv/config");
const { spawn, execFileSync } = require("node:child_process");
const node = process.execPath;
function run(args, env = process.env) {
  execFileSync(node, args, { env, stdio: "inherit" });
}
async function verify() {
  if (process.env.SWOS_RESTORE_ONLY === "1") {
    run(["scripts/restore-check.cjs"]);
    return;
  }
  if (!process.env.SWOS_TEST_URL) run(["scripts/database.cjs"]);
  run(["node_modules/prisma/build/index.js", "migrate", "deploy"]);
  const url = new URL(process.env.SWOS_TEST_URL || "http://127.0.0.1:4170");
  const env = { ...process.env, PORT: url.port, HOST: "127.0.0.1" };
  run(
    [
      "node_modules/tsx/dist/cli.mjs",
      "--test",
      "--test-concurrency=1",
      "tests/flows.test.ts",
    ],
    env,
  );
  run(["scripts/restore-check.cjs"]);
  const app = spawn(node, ["build/main.js"], {
    env,
    stdio: "inherit",
    windowsHide: true,
  });
  try {
    const start = Date.now();
    for (;;) {
      if (app.exitCode !== null) throw Error("Warehouse server exited");
      if (
        await fetch(url.origin + "/api/v1/health", {
          signal: AbortSignal.timeout(1000),
        }).then(
          (r) => r.ok,
          () => false,
        )
      )
        break;
      if (Date.now() - start > 15000) throw Error("Health check timed out");
      await new Promise((r) => setTimeout(r, 350));
    }
    run(
      ["node_modules/@playwright/test/cli.js", "test", "--reporter=line"],
      env,
    );
  } finally {
    app.kill();
  }
}
verify().catch((e) => {
  console.error(e.message);
  process.exitCode = 1;
});
