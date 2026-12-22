// Isolated Windows development cluster. Never changes an existing server.
const { execFileSync } = require("node:child_process");
const fs = require("node:fs"),
  path = require("node:path"),
  { randomBytes } = require("node:crypto");
const dir = path.resolve(".local"),
  data = path.join(dir, "pgdata");
const bin = process.env.PG_BIN || "C:/Program Files/PostgreSQL/16/bin";
const run = (tool, args, silent = false) =>
  execFileSync(path.join(bin, tool + ".exe"), args, {
    stdio: silent ? "ignore" : "inherit",
  });
fs.mkdirSync(dir, { recursive: true });
const port = "55641";
if (process.argv[2] === "stop") {
  run("pg_ctl", ["-D", data, "stop"]);
  process.exit();
}
if (!fs.existsSync(data)) {
  if (fs.existsSync(".env"))
    throw Error(
      "Existing .env detected. Use npm run migrate with your configured database.",
    );
  const secret = randomBytes(24).toString("hex");
  const pass = path.join(dir, "pg.password");
  fs.writeFileSync(pass, secret);
  try {
    run("initdb", [
      "-D",
      data,
      "-U",
      "warehouse",
      "--auth=scram-sha-256",
      "--pwfile=" + pass,
      "-E",
      "UTF8",
      "--locale=C",
    ]);
  } finally {
    fs.unlinkSync(pass);
  }
  fs.appendFileSync(
    path.join(data, "postgresql.conf"),
    "\nlisten_addresses='127.0.0.1'\nport=" + port + "\n",
  );
  fs.writeFileSync(
    ".env",
    "DATABASE_URL=postgresql://warehouse:" +
      secret +
      "@127.0.0.1:" +
      port +
      "/postgres?schema=public\nDEMO_PASSWORD=" +
      randomBytes(12).toString("base64url") +
      "\nPORT=4170\n",
  );
}
try {
  run("pg_ctl", ["-D", data, "status"], true);
  console.log("Local database running");
} catch {
  run("pg_ctl", ["-D", data, "-l", path.join(dir, "pg.log"), "-w", "start"]);
}
