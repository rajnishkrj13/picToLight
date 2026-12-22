const { PrismaClient } = require("@prisma/client");
const { execFileSync } = require("node:child_process");
const { randomUUID } = require("node:crypto");

const database = "swos_qa_" + randomUUID().replaceAll("-", "");
const address = new URL(process.env.DATABASE_URL || "file:");
if (
  address.protocol !== "postgresql:" ||
  address.hostname !== "127.0.0.1" ||
  !["55641", "55643"].includes(address.port)
) {
  throw Error("Use the isolated local PostgreSQL cluster for acceptance tests");
}
address.pathname = "/postgres";
const postgres = new PrismaClient({ datasourceUrl: address.toString() });

async function verify() {
  let created = false;
  try {
    // The identifier contains only a constant prefix and server-generated hex.
    await postgres.$executeRawUnsafe(`CREATE DATABASE "${database}"`);
    created = true;
    address.pathname = "/" + database;
    const env = {
      ...process.env,
      DATABASE_URL: address.toString(),
      SWOS_TEST_URL: "http://127.0.0.1:4179",
      DEMO_PASSWORD: randomUUID(),
      NODE_ENV: "development",
      ERP_PROFILES: "{}",
      MQTT_URL: "",
      REDIS_URL: "",
      MFA_SECRETS: "{}",
      WORKSPACE_PLANS: "{}",
    };
    const run = (...args) =>
      execFileSync(process.execPath, args, { env, stdio: "inherit" });
    run("node_modules/prisma/build/index.js", "migrate", "deploy");
    run("build/seed.js");
    run("scripts/verify-local.cjs");
  } finally {
    // Only remove this execution's disposable database. PostgreSQL also refuses
    // the drop if a connection is still active.
    try {
      if (created)
        await postgres.$executeRawUnsafe(`DROP DATABASE "${database}"`);
    } finally {
      await postgres.$disconnect();
    }
  }
}
verify().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
