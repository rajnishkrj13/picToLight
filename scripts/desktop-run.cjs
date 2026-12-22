const { execFile, spawn } = require("node:child_process");
const { randomBytes, randomUUID } = require("node:crypto");
const { once } = require("node:events");
const fs = require("node:fs");
const net = require("node:net");
const path = require("node:path");
const { setTimeout: delay } = require("node:timers/promises");
const { promisify } = require("node:util");
const { PrismaClient } = require("@prisma/client");
const { parse } = require("dotenv");
const { provision } = require("./provision.cjs");

const run = promisify(execFile);
const state = path.resolve(process.argv[2]);
const pgData = path.join(state, "postgres");
const pgLog = path.join(state, "postgres.log");
const loginFile = path.join(state, "Sign-in.txt");
const host = "127.0.0.1";
let stopping = false;
const stopped = new Promise((resolve) => {
  const stop = () => {
    stopping = true;
    resolve();
  };
  process.stdin.once("end", stop);
  process.on("SIGINT", stop);
  process.on("SIGTERM", stop);
  process.stdin.resume();
});

const pg = (tool, args) =>
  run(path.resolve("postgresql/bin", tool + ".exe"), args, {
    windowsHide: true,
  });

async function runProcess(file, args, options) {
  const child = spawn(file, args, { windowsHide: true, ...options });
  const [code] = await once(child, "exit");
  if (code !== 0)
    throw Error(path.basename(file) + " exited with code " + code);
}

function controlDatabase(args) {
  // Wait for pg_ctl itself. On Windows the PostgreSQL child can keep inherited
  // pipes open even after pg_ctl has finished.
  return runProcess(
    path.resolve("postgresql/bin/pg_ctl.exe"),
    ["-D", pgData, ...args],
    { stdio: "ignore" },
  );
}

async function freePort(preferred = 0) {
  const listener = net.createServer();
  listener.listen(preferred, host);
  try {
    await once(listener, "listening");
    return listener.address().port;
  } catch (error) {
    if (preferred && error.code === "EADDRINUSE") return freePort();
    throw error;
  } finally {
    listener.close();
  }
}

function keepSecret(file, value) {
  if (!fs.existsSync(file)) fs.writeFileSync(file, value, { flag: "wx" });
  return fs.readFileSync(file, "utf8").trim();
}

async function initialize(passwordFile) {
  if (fs.existsSync(path.join(pgData, "PG_VERSION"))) return;
  const scratch = path.join(state, "initialize-" + randomUUID());
  await pg("initdb", [
    "-D",
    scratch,
    "-U",
    "warehouse",
    "--auth=scram-sha-256",
    "--pwfile=" + passwordFile,
    "--encoding=UTF8",
    "--locale=C",
  ]);
  fs.renameSync(scratch, pgData);
}

async function ensureWorkspace(databaseUrl) {
  const database = new PrismaClient({ datasourceUrl: databaseUrl });
  try {
    if (await database.tenant.findUnique({ where: { code: "WAREHOUSE" } }))
      return;
    const credentials = keepSecret(
      loginFile,
      "Workspace code: WAREHOUSE\nUsername: admin\nPassword: " +
        randomBytes(24).toString("base64url") +
        "\n",
    );
    const password = credentials.match(/^Password: ([A-Za-z0-9_-]+)$/m)?.[1];
    await provision(
      "WAREHOUSE",
      "Warehouse Operations",
      "admin",
      password,
      database,
    );
  } finally {
    await database.$disconnect();
  }
}

async function waitForApp(url) {
  const until = Date.now() + 75000;
  while (!stopping && Date.now() < until) {
    const healthy = await fetch(url + "/api/v1/health", {
      signal: AbortSignal.timeout(1200),
    }).then(
      (response) => response.ok,
      () => false,
    );
    if (healthy) return;
    await delay(400);
  }
  if (!stopping) throw Error("The warehouse server did not become ready");
}

async function main() {
  fs.mkdirSync(state, { recursive: true });
  const passwordFile = path.join(state, "postgres-password.txt");
  const password = keepSecret(passwordFile, randomBytes(32).toString("hex"));
  if (!/^[a-f0-9]{64}$/.test(password))
    throw Error("Invalid local database password file");
  const dbPort = await freePort();
  const port = await freePort(4184);
  const databaseUrl = `postgresql://warehouse:${password}@${host}:${dbPort}/postgres?schema=public`;
  const integrationsFile = path.join(state, "integrations.env");
  const integrations = fs.existsSync(integrationsFile)
    ? parse(fs.readFileSync(integrationsFile))
    : {};
  const env = {
    ...process.env,
    CACHE_DIR: path.join(state, "cache"),
    CHECKPOINT_DISABLE: "1",
    DATABASE_URL: databaseUrl,
    NODE_ENV: "development",
    SWOS_DESKTOP: "1",
    SWOS_PICKLAB: "",
    HOST: host,
    PORT: String(port),
    PRISMA_SCHEMA_ENGINE_BINARY: path.resolve(
      "node_modules/@prisma/engines/schema-engine-windows.exe",
    ),
  };
  for (const key of [
    "MQTT_URL",
    "MQTT_USER",
    "MQTT_PASSWORD",
    "REDIS_URL",
    "ERP_PROFILES",
    "MFA_SECRETS",
    "WORKSPACE_PLANS",
  ])
    env[key] = integrations[key] || "";

  let databaseRunning = false;
  let app, appExit;
  try {
    console.log("Preparing the local database...");
    await initialize(passwordFile);
    if (stopping) return;
    await controlDatabase([
      "-l",
      pgLog,
      "-w",
      "-t",
      "75",
      "start",
      "-o",
      `-h ${host} -p ${dbPort}`,
    ]);
    databaseRunning = true;
    if (stopping) return;
    console.log("Applying warehouse database migrations...");
    await runProcess(
      process.execPath,
      [
        "node_modules/prisma/build/index.js",
        "migrate",
        "deploy",
        "--schema",
        "prisma/schema.prisma",
      ],
      {
        env,
        stdio: ["ignore", "inherit", "inherit"],
      },
    );
    await ensureWorkspace(databaseUrl);
    if (stopping) return;

    app = spawn(process.execPath, ["build/main.js"], {
      env,
      windowsHide: true,
      stdio: ["ignore", "inherit", "inherit"],
    });
    appExit = once(app, "exit");
    const url = `http://${host}:${port}`;
    await Promise.race([
      waitForApp(url),
      appExit.then(([code]) => {
        throw Error("Warehouse server stopped (" + code + ")");
      }),
    ]);
    if (stopping) return;
    console.log("Sign-in details are saved in " + loginFile);
    console.log("READY " + url);
    const exit = await Promise.race([stopped, appExit]);
    if (exit && !stopping)
      throw Error("Warehouse server stopped (" + exit[0] + ")");
  } finally {
    stopping = true;
    if (app && app.exitCode === null && app.signalCode === null) {
      app.kill();
      await appExit.catch(() => {});
    }
    if (databaseRunning) await controlDatabase(["-w", "stop", "-m", "fast"]);
  }
}

main()
  .catch((error) => {
    // Child-process errors can contain command output. Keep the private database URL out of the console.
    console.error(
      String(error.message).replace(
        /postgresql:\/\/[^\s"']+/g,
        "postgresql://[local database]",
      ),
    );
    console.error("PostgreSQL log: " + pgLog);
    process.exitCode = 1;
  })
  .finally(() => process.stdin.pause());
