const { PrismaClient } = require("@prisma/client");
const { randomBytes, scryptSync } = require("node:crypto");
const { writeFileSync, existsSync } = require("node:fs");
const db = new PrismaClient();

async function provision() {
  const login = String(process.argv[2] || "superadmin").toLowerCase();
  if (!/^[a-z0-9][a-z0-9._-]{2,63}$/.test(login))
    throw Error("Invalid operator username");
  const file = ".local/platform-access.txt";
  const supplied = process.env.PLATFORM_INITIAL_PASSWORD;
  if (!supplied && existsSync(file))
    throw Error("Platform credential file already exists");
  const password = supplied || randomBytes(24).toString("base64url");
  if (password.length < 16 || password.length > 200)
    throw Error("Use a password between 16 and 200 characters");
  const salt = randomBytes(16).toString("hex");
  const hash = salt + "." + scryptSync(password, salt, 64).toString("hex");
  await db.platformOperator.create({ data: { login, hash } });
  if (!supplied)
    writeFileSync(
      file,
      "Super Admin console\nUsername " +
        login +
        "\nPassword " +
        password +
        "\n",
      { flag: "wx", mode: 0o600 },
    );
  console.log(
    "Created platform operator " +
      login +
      (supplied ? "" : ". Credentials saved to " + file),
  );
}

provision()
  .catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
