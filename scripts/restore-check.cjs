require("dotenv/config");
const { execFileSync } = require("node:child_process");
const { randomUUID } = require("node:crypto");
const { mkdirSync } = require("node:fs");
const path = require("node:path");
const db = new URL(process.env.DATABASE_URL);
if (db.hostname !== "127.0.0.1" || !["55641", "55643"].includes(db.port))
  throw Error(
    "Restore check is scoped to the isolated Windows development cluster",
  );
const cluster = process.env.PG_BIN || "C:/Program Files/PostgreSQL/16/bin";
const database = "swos_restore_" + randomUUID().slice(0, 8);
const source = db.pathname.slice(1);
const env = {
  ...process.env,
  PGHOST: db.hostname,
  PGPORT: db.port,
  PGUSER: decodeURIComponent(db.username),
  PGPASSWORD: decodeURIComponent(db.password),
};
mkdirSync(".local/backups", { recursive: true });
const dump = path.resolve(".local/backups/" + database + ".dump");
const run = (bin, args) =>
  execFileSync(path.join(cluster, bin + ".exe"), args, {
    encoding: "utf8",
    env,
  }).trim();
const sql =
  'SELECT count(*) FROM "Balance" b LEFT JOIN (SELECT "balanceId",sum(delta) d,sum(hold) h FROM "Movement" GROUP BY 1) m ON m."balanceId"=b.id WHERE b.physical<>coalesce(m.d,0) OR b.reserved<>coalesce(m.h,0);';
run("pg_dump", ["-Fc", "--no-owner", "-d", source, "-f", dump]);
run("createdb", [database]);
try {
  run("pg_restore", ["--exit-on-error", "--no-owner", "-d", database, dump]);
  const discrepancies = run("psql", ["-XAt", "-d", database, "-c", sql]);
  if (discrepancies !== "0")
    throw Error(
      "Restore reconciliation found " + discrepancies + " differences",
    );
  console.log("Restore passed. Ledger discrepancies:", discrepancies);
  console.log("Development backup:", dump);
} finally {
  // Only this invocation's disposable recovery database.
  run("dropdb", [database]);
}
