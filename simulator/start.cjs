const { PrismaClient } = require("@prisma/client");
const { execFileSync, spawn } = require("node:child_process");
const {
  existsSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
} = require("node:fs");
const { randomBytes, randomUUID } = require("node:crypto");
const assert = require("node:assert/strict");
const { startBench, startPanel } = require("./bench.cjs");

const labName = "swos_picklab";
const configPath = ".local/picklab.json";
const warehousePort = 4180;
const simulatorPort = 4181;
const workspace = "PICKLAB";

async function init() {
  if (!existsSync("build/app.js") || !existsSync("dist/index.html"))
    throw Error("Build the warehouse app before starting the simulator");
  const url = new URL(process.env.DATABASE_URL || "file:");
  if (
    url.protocol !== "postgresql:" ||
    url.hostname !== "127.0.0.1" ||
    !["55641", "55643"].includes(url.port)
  ) {
    throw Error("The simulator requires the isolated local PostgreSQL cluster");
  }
  url.pathname = "/postgres";
  const connection = new PrismaClient({ datasourceUrl: url.toString() });
  try {
    const existing =
      await connection.$queryRaw`SELECT 1 FROM pg_database WHERE datname = ${labName}`;
    if (!existing.length) {
      // Constant identifier for the simulator database. No operational database is altered.
      await connection.$executeRawUnsafe('CREATE DATABASE "swos_picklab"');
    }
  } finally {
    await connection.$disconnect();
  }
  url.pathname = "/" + labName;
  const databaseUrl = url.toString();
  const env = {
    ...process.env,
    DATABASE_URL: databaseUrl,
    NODE_ENV: "development",
    HOST: "127.0.0.1",
    PORT: String(warehousePort),
    REDIS_URL: "",
    ERP_PROFILES: "{}",
    MFA_SECRETS: "{}",
    WORKSPACE_PLANS: "{}",
    SWOS_PICKLAB: "1",
  };
  execFileSync(
    process.execPath,
    ["node_modules/prisma/build/index.js", "migrate", "deploy"],
    { stdio: "inherit", env },
  );
  Object.assign(process.env, env);
  // Loading the app registers its ordinary organization, inventory and material commands.
  require("../build/app");
  const { db, execute, passwordHash } = require("../build/core");
  try {
    const lab = await db.tenant.findUnique({ where: { code: workspace } });
    if (lab) {
      const config = JSON.parse(readFileSync(configPath, "utf8"));
      assert(
        await db.device.findFirst({
          where: { id: config.id, tenantId: lab.id },
        }),
        "Simulator registration is unavailable",
      );
      return { config, env };
    }
    mkdirSync(".local", { recursive: true });
    const pickerPassword = randomBytes(18).toString("base64url");
    const adminPassword = randomBytes(18).toString("base64url");
    const eventSecret = randomBytes(24).toString("base64url");
    const hash = await passwordHash(adminPassword);
    const config = await db.$transaction(
      async (t) => {
        const tenant = await t.tenant.create({
          data: {
            code: workspace,
            name: "Pick-to-Light Test Warehouse",
            settings: { autoLimit: 10 },
          },
        });
        const tenantId = tenant.id;
        const user = await t.user.create({
          data: {
            tenantId,
            name: "Lab Administrator",
            login: "admin",
            hash,
            role: "Admin",
          },
        });
        const sites = [];
        const run = (action, data) =>
          execute(
            { t, tenantId, user, sites, key: randomUUID(), sessionId: "" },
            action,
            data,
          );
        const company = await run("companies", {
          name: "Pick-to-Light Test Lab",
          code: "LAB",
        });
        const branch = await run("branches", {
          companyId: company.id,
          name: "Testing",
          code: "TEST",
        });
        const warehouse = await run("warehouses", {
          branchId: branch.id,
          name: "Virtual Warehouse",
          code: "SIM",
        });
        sites.push(warehouse.id);
        const bin = await run("bins", {
          warehouseId: warehouse.id,
          code: "PTL-01",
          zone: "A",
          kind: "Picking",
          capacity: 200,
        });
        const category = await run("categories", { name: "Test parts" });
        const product = await run("products", {
          categoryId: category.id,
          name: "M8 bolt",
          sku: "BOLT-M8",
          unit: "pcs",
        });
        const picker = await run("users", {
          name: "Virtual Picker",
          login: "picker",
          password: pickerPassword,
          role: "Employee",
          sites,
        });
        const device = await run("devices", {
          binId: bin.id,
          name: "Virtual Controller",
          secret: eventSecret,
        });
        await run("opening", {
          binId: bin.id,
          productId: product.id,
          quantity: 60,
        });
        for (const label of [
          "Confirm a five-bolt pick",
          "Test a reported failure",
          "Test a timeout or disconnect",
        ]) {
          await run("requests", {
            warehouseId: warehouse.id,
            employeeId: picker.id,
            note: label,
            lines: [{ productId: product.id, quantity: 5 }],
          });
        }
        return {
          id: device.id,
          eventSecret,
          pickerPassword,
          adminPassword,
          warehouseId: warehouse.id,
          productId: product.id,
        };
      },
      { timeout: 20000 },
    );
    writeFileSync(configPath, JSON.stringify(config, null, 2) + "\n", {
      mode: 0o600,
    });
    writeFileSync(
      ".local/picklab-access.txt",
      "Test warehouse http://127.0.0.1:4180\nSimulator http://127.0.0.1:4181\nWorkspace " +
        workspace +
        "\nPicker username picker\nPicker password " +
        pickerPassword +
        "\nAdministrator username admin\nAdministrator password " +
        adminPassword +
        "\n",
      { mode: 0o600 },
    );
    return { config, env };
  } finally {
    await db.$disconnect();
  }
}

async function main() {
  const { config, env } = await init();
  const bench = await startBench(config);
  let app;
  let panel;
  let closing = false;
  const stop = async (code) => {
    if (closing) return;
    closing = true;
    panel?.close();
    if (app && app.exitCode === null) app.kill();
    await bench.close();
    process.exitCode = code;
  };
  try {
    app = spawn(process.execPath, ["build/main.js"], {
      stdio: "inherit",
      windowsHide: true,
      env: {
        ...env,
        MQTT_URL: bench.url,
        MQTT_USER: "warehouse",
        MQTT_PASSWORD: bench.warehousePassword,
      },
    });
    app.on("exit", () => stop(1));
    for (const signal of ["SIGINT", "SIGTERM"])
      process.once(signal, () => stop(0));
    const root = "http://127.0.0.1:" + warehousePort;
    const started = Date.now();
    while (
      !(await fetch(root + "/api/v1/health", {
        signal: AbortSignal.timeout(1500),
      }).then(
        (r) => r.ok,
        () => false,
      ))
    ) {
      if (app.exitCode !== null || Date.now() - started > 15000)
        throw Error("Test warehouse did not become healthy");
      await new Promise((resolve) => setTimeout(resolve, 300));
    }
    await bench.controller.open();
    panel = await startPanel(bench.controller, simulatorPort);
    console.log("Pick-to-Light Simulator · http://127.0.0.1:" + simulatorPort);
    console.log(
      "Test warehouse · " +
        root +
        " · credentials in .local/picklab-access.txt",
    );
  } catch (error) {
    await stop(1);
    throw error;
  }
}

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
