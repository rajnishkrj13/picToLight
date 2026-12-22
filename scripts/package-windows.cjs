const fs = require("node:fs");
const path = require("node:path");
const { execFileSync } = require("node:child_process");
const { randomBytes } = require("node:crypto");
const { pipeline } = require("node:stream/promises");

const root = path.resolve(__dirname, "..");
const local = path.join(root, ".local");
const release = path.join(root, "release");
const postgres = process.env.PG_BIN
  ? path.dirname(path.resolve(process.env.PG_BIN))
  : "C:/Program Files/PostgreSQL/16";
const compiler = path.join(
  process.env.SystemRoot || "C:/Windows",
  "Microsoft.NET/Framework64/v4.0.30319/csc.exe",
);
const nodeLicense =
  process.env.SWOS_NODE_LICENSE ||
  path.join(local, "node-" + process.version + "-LICENSE.txt");
const crt = process.env.SWOS_CRT_DIR || path.join(local, "windows-crt", "dll");
const runtimeLibraries = [
  "msvcp140.dll",
  "msvcp140_1.dll",
  "msvcp140_2.dll",
  "msvcp140_atomic_wait.dll",
  "msvcp140_codecvt_ids.dll",
  "vcruntime140.dll",
  "vcruntime140_1.dll",
  "vcruntime140_threads.dll",
  "concrt140.dll",
];
const exe = "Smart-Warehouse-OS-Windows-x64.exe";
const run = (file, args, options = {}) =>
  execFileSync(file, args, {
    cwd: root,
    windowsHide: true,
    stdio: "inherit",
    ...options,
  });
const compile = (file, output) =>
  run(compiler, [
    "/nologo",
    "/target:exe",
    "/platform:x64",
    "/optimize+",
    "/reference:System.IO.Compression.dll",
    "/reference:System.IO.Compression.FileSystem.dll",
    "/out:" + output,
    path.join(root, "scripts", file),
  ]);

function directoryFiles(directory) {
  const files = [];
  function visit(current, prefix) {
    for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
      const name = prefix + entry.name;
      if (entry.isDirectory() && entry.name !== "node_modules")
        visit(path.join(current, entry.name), name + "/");
      if (entry.isFile() && !/\.tmp\d+$/.test(entry.name)) files.push(name);
    }
  }
  visit(directory, "");
  return files;
}

function runtimeFiles() {
  const { packages } = JSON.parse(
    fs.readFileSync(path.join(root, "package-lock.json"), "utf8"),
  );
  const visited = new Set();
  const files = [];
  const manifestPath = (absolute) =>
    path.relative(root, absolute).split(path.sep).join("/");

  function list(directory) {
    for (const file of directoryFiles(path.join(root, directory)))
      files.push(directory + "/" + file);
  }

  function include(name, from = root, optional = false) {
    for (let directory = from; ; directory = path.dirname(directory)) {
      const installed = path.join(directory, "node_modules", name);
      const relative = manifestPath(installed);
      const info = packages[relative];
      if (info && fs.existsSync(path.join(installed, "package.json"))) {
        if (visited.has(relative)) return;
        visited.add(relative);
        list(relative);
        const dependencies = {
          ...info.dependencies,
          ...info.peerDependencies,
          ...info.optionalDependencies,
        };
        for (const dependency of Object.keys(dependencies)) {
          include(
            dependency,
            installed,
            Boolean(
              info.optionalDependencies?.[dependency] ||
              info.peerDependenciesMeta?.[dependency]?.optional,
            ),
          );
        }
        return;
      }
      if (directory === root) break;
    }
    if (!optional) throw Error("Missing installed runtime dependency " + name);
  }

  // The browser dependencies are already bundled in dist.
  for (const name of [
    "@nestjs/common",
    "@nestjs/core",
    "@nestjs/platform-express",
    "@nestjs/swagger",
    "@prisma/client",
    "bullmq",
    "dotenv",
    "express",
    "express-rate-limit",
    "helmet",
    "mqtt",
    "otpauth",
    "prisma",
    "reflect-metadata",
    "rxjs",
    "ws",
    "zod",
  ])
    include(name);
  list("node_modules/.prisma/client");
  return files;
}

async function main() {
  if (process.platform !== "win32" || process.arch !== "x64")
    throw Error("Build the Windows executable on a Windows x64 machine");
  for (const input of [
    path.join(root, "build/main.js"),
    path.join(root, "dist/index.html"),
    path.join(postgres, "bin/postgres.exe"),
    compiler,
    nodeLicense,
    ...runtimeLibraries.map((name) => path.join(crt, name)),
  ]) {
    if (!fs.existsSync(input)) throw Error("Missing packaging input " + input);
  }

  fs.mkdirSync(local, { recursive: true });
  fs.mkdirSync(release, { recursive: true });
  const stage = fs.mkdtempSync(path.join(local, "windows-build-"));
  const temporaryExe = path.join(stage, exe);
  const zip = path.join(stage, "payload.zip");
  try {
    const entries = [];
    const copy = (source, name) => entries.push(source + "\t" + name);
    const copyDirectory = (source, destination) => {
      for (const file of directoryFiles(source))
        copy(path.join(source, file), destination + "/" + file);
    };
    console.log("Packing the app and production dependencies...");
    for (const directory of ["build", "dist", "prisma"])
      copyDirectory(path.join(root, directory), directory);
    copy(path.join(root, "package.json"), "package.json");
    for (const file of ["desktop-run.cjs", "provision.cjs"])
      copy(path.join(root, "scripts", file), "scripts/" + file);
    for (const file of runtimeFiles()) copy(path.join(root, file), file);

    console.log("Packing the Node.js and PostgreSQL runtimes...");
    copy(process.execPath, "runtime/node.exe");
    copy(nodeLicense, "runtime/LICENSE-node.txt");
    for (const directory of ["lib", "share"])
      copyDirectory(path.join(postgres, directory), "postgresql/" + directory);
    copy(
      path.join(postgres, "server_license.txt"),
      "postgresql/server_license.txt",
    );
    const pgNotices = path.join(
      postgres,
      "commandlinetools_3rd_party_licenses.txt",
    );
    if (fs.existsSync(pgNotices))
      copy(pgNotices, "postgresql/commandlinetools_3rd_party_licenses.txt");
    const commands = [
      "initdb",
      "postgres",
      "pg_ctl",
      "pg_dump",
      "pg_restore",
      "psql",
    ];
    for (const name of fs.readdirSync(path.join(postgres, "bin"))) {
      if (
        commands.includes(path.basename(name, ".exe")) ||
        (/\.dll$/i.test(name) && !name.startsWith("wx"))
      )
        copy(path.join(postgres, "bin", name), "postgresql/bin/" + name);
    }
    for (const name of runtimeLibraries) {
      copy(path.join(crt, name), "runtime/" + name);
      copy(path.join(crt, name), "postgresql/bin/" + name);
    }
    const archiveWriter = path.join(stage, "WindowsArchive.exe");
    const manifest = path.join(stage, "files.txt");
    fs.writeFileSync(manifest, entries.join("\n") + "\n");
    compile("WindowsArchive.cs", archiveWriter);
    console.log("Compressing " + entries.length + " files...");
    run(archiveWriter, [manifest, zip]);
    compile("WindowsLauncher.cs", temporaryExe);
    await pipeline(
      fs.createReadStream(zip),
      fs.createWriteStream(temporaryExe, { flags: "a" }),
    );
    const footer = Buffer.alloc(32);
    footer.writeBigInt64LE(BigInt(fs.statSync(zip).size));
    randomBytes(16).copy(footer, 8);
    footer.write("SWOSPKG1", 24, "ascii");
    fs.appendFileSync(temporaryExe, footer);
    fs.renameSync(temporaryExe, path.join(release, exe));
    console.log(path.join(release, exe));
  } finally {
    if (path.dirname(path.resolve(stage)) === path.resolve(local))
      fs.rmSync(stage, { recursive: true, force: true });
  }
}

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
