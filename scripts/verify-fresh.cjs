const { execFileSync, spawn } = require("node:child_process");
const { randomBytes, randomUUID } = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const root = path.resolve(".local");
const data = path.join(root, "verify-" + randomUUID());
const password = randomBytes(24).toString("hex");
const passwordFile = data + ".password";
const bin = process.env.PG_BIN || "C:/Program Files/PostgreSQL/16/bin";
const pg = (exe, args) =>
  execFileSync(path.join(bin, exe + ".exe"), args, { stdio: "inherit" });
const port = 55643;
const env = {
  ...process.env,
  PG_BIN: bin,
  DATABASE_URL:
    "postgresql://warehouse:" +
    password +
    "@127.0.0.1:" +
    port +
    "/postgres?schema=public",
  DEMO_PASSWORD: randomUUID(),
  SWOS_TEST_URL: "http://127.0.0.1:4177",
};
async function verify() {
  fs.mkdirSync(root, { recursive: true });
  fs.writeFileSync(passwordFile, password, { flag: "wx" });
  try {
    pg("initdb", [
      "-D",
      data,
      "-U",
      "warehouse",
      "--auth=scram-sha-256",
      "--pwfile=" + passwordFile,
      "-E",
      "UTF8",
      "--locale=C",
    ]);
  } finally {
    fs.unlinkSync(passwordFile);
  }
  fs.appendFileSync(
    path.join(data, "postgresql.conf"),
    "\nlisten_addresses='127.0.0.1'\nport=" + port + "\n",
  );
  const server = spawn(path.join(bin, "postgres.exe"), ["-D", data], {
    stdio: "inherit",
    windowsHide: true,
  });
  try {
    for (let attempt = 0; attempt < 30; attempt++) {
      if (server.exitCode !== null)
        throw Error("Scratch PostgreSQL startup failed");
      try {
        pg("pg_isready", [
          "-h",
          "127.0.0.1",
          "-p",
          String(port),
          "-t",
          "1",
          "-q",
        ]);
        break;
      } catch {
        await new Promise((r) => setTimeout(r, 700));
      }
    }
    execFileSync(
      process.execPath,
      ["node_modules/prisma/build/index.js", "migrate", "deploy"],
      { env, stdio: "inherit" },
    );
    execFileSync(
      process.execPath,
      ["node_modules/tsx/dist/cli.mjs", "server/seed.ts"],
      { env, stdio: "inherit" },
    );
    execFileSync(process.execPath, ["scripts/verify-local.cjs"], {
      env,
      stdio: "inherit",
    });
  } finally {
    // Shut down only the scratch instance created by this invocation.
    if (server.exitCode === null)
      pg("pg_ctl", ["-D", data, "stop", "-m", "fast"]);
  }
}
verify().catch((e) => {
  console.error(e.message);
  process.exitCode = 1;
});
