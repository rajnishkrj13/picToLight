const { PrismaClient } = require("@prisma/client");
const { randomBytes, scryptSync } = require("node:crypto");
const client = new PrismaClient();
async function provision(code, name, login, password, database = client) {
  if (
    !/^[A-Z0-9_-]{2,48}$/.test(code) ||
    !name ||
    !login ||
    !password ||
    password.length < 12
  )
    throw Error(
      "Provide code, company name, login and at least 12 characters in INITIAL_PASSWORD",
    );
  const salt = randomBytes(16).toString("hex");
  const hash = salt + "." + scryptSync(password, salt, 64).toString("hex");
  return database.tenant.create({
    data: {
      code,
      name,
      user_tenant: {
        create: {
          name: "Workspace Admin",
          login: login.toLowerCase(),
          hash,
          role: "Admin",
        },
      },
    },
  });
}
if (require.main === module)
  provision(...process.argv.slice(2, 5), process.env.INITIAL_PASSWORD)
    .then((x) => console.log("Created", x.code))
    .finally(() => client.$disconnect());
module.exports = { provision };
