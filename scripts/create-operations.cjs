require("dotenv/config");

const { execFileSync } = require("node:child_process");
const { randomBytes, scryptSync } = require("node:crypto");
const { mkdirSync, writeFileSync, existsSync } = require("node:fs");
const { PrismaClient } = require("@prisma/client");

const databaseName = "swos_operations";
const configPath = ".local/operations.env";
const credentialsPath = ".local/operations-access.txt";

async function bootstrap() {
  const [code, companyName] = process.argv.slice(2);
  if (!/^[A-Z0-9_-]{2,48}$/.test(code) || !companyName?.trim()) {
    throw Error("Supply a workspace code and company name");
  }
  const source = new URL(process.env.DATABASE_URL);
  if (
    source.hostname !== "127.0.0.1" ||
    !["55641", "55643"].includes(source.port)
  ) {
    throw Error("This command requires the isolated local PostgreSQL cluster");
  }
  if (existsSync(configPath) || existsSync(credentialsPath)) {
    throw Error(
      "Operational configuration already exists. Use npm run start:operations.",
    );
  }

  const connection = new PrismaClient({ datasourceUrl: source.toString() });
  try {
    // The database name is fixed by the application and cannot include user input.
    await connection.$executeRawUnsafe('CREATE DATABASE "swos_operations"');
  } finally {
    await connection.$disconnect();
  }

  source.pathname = "/" + databaseName;
  const databaseUrl = source.toString();
  execFileSync(
    process.execPath,
    ["node_modules/prisma/build/index.js", "migrate", "deploy"],
    {
      env: { ...process.env, DATABASE_URL: databaseUrl },
      stdio: "inherit",
    },
  );

  mkdirSync(".local", { recursive: true });
  const password = randomBytes(24).toString("base64url");
  const salt = randomBytes(16).toString("hex");
  const hash = salt + "." + scryptSync(password, salt, 64).toString("hex");
  const db = new PrismaClient({ datasourceUrl: databaseUrl });
  try {
    await db.tenant.create({
      data: {
        name: companyName.trim(),
        code,
        company_tenant: { create: { name: companyName.trim(), code } },
        user_tenant: {
          create: {
            name: "Workspace Administrator",
            login: "admin",
            role: "Admin",
            hash,
          },
        },
      },
    });
  } finally {
    await db.$disconnect();
  }

  writeFileSync(
    credentialsPath,
    [
      "Smart Warehouse OS operational workspace",
      "URL http://127.0.0.1:4178",
      "Workspace " + code,
      "Username admin",
      "Password " + password,
      "",
    ].join("\n"),
    { flag: "wx", mode: 0o600 },
  );
  writeFileSync(
    configPath,
    [
      "DATABASE_URL=" + databaseUrl,
      "HOST=127.0.0.1",
      "PORT=4178",
      "NODE_ENV=development",
      "",
    ].join("\n"),
    { flag: "wx", mode: 0o600 },
  );
  console.log(
    "Operational workspace created. Credentials saved to " + credentialsPath,
  );
}

bootstrap().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
