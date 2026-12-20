import { randomBytes } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
  unlinkSync,
} from "node:fs";
import { spawnSync } from "node:child_process";
import { resolve, join } from "node:path";
import { Client } from "pg";
if (process.platform !== "win32")
  throw Error(
    "Use a local PostgreSQL server and set DATABASE_URL for this platform.",
  );
const data = resolve(".local/postgres");
const bin = resolve("node_modules/@embedded-postgres/windows-x64/native/bin");
const run = (name, args, allowFailure = false) => {
  const r = spawnSync(join(bin, name + ".exe"), args, {
    stdio: args.includes("start") ? "ignore" : "inherit",
    windowsHide: true,
  });
  if (r.error) throw r.error;
  if (r.status !== 0 && !allowFailure)
    throw Error(name + " failed (" + r.status + ")");
  return r.status;
};
mkdirSync(".local", { recursive: true });
if (!existsSync(".env")) {
  const pass = randomBytes(32).toString("hex");
  writeFileSync(
    ".env",
    "DATABASE_URL=postgresql://construction:" +
      pass +
      "@127.0.0.1:55438/postgres\nBETTER_AUTH_SECRET=" +
      randomBytes(48).toString("hex") +
      "\nWEB_ORIGIN=http://127.0.0.1:3210\nAPI_PORT=4210\n",
    { flag: "wx" },
  );
}
const line = readFileSync(".env", "utf8")
  .split(/\r?\n/)
  .find((x) => x.startsWith("DATABASE_URL="));
const url = new URL(line.slice(13));
if (
  url.hostname !== "127.0.0.1" ||
  url.port !== "55438" ||
  url.username !== "construction"
)
  throw Error("Local launcher requires the dedicated loopback database URL.");
if (!existsSync(join(data, "PG_VERSION"))) {
  const file = resolve(".local/init-" + randomBytes(8).toString("hex"));
  writeFileSync(file, decodeURIComponent(url.password) + "\n", { flag: "wx" });
  try {
    run("initdb", [
      "-D",
      data,
      "-U",
      url.username,
      "--auth=scram-sha-256",
      "--encoding=UTF8",
      "--locale=C",
      "--pwfile=" + file,
    ]);
  } finally {
    unlinkSync(file);
  }
}
// A restricted Windows process may not see a server started by the desktop
// account. Refuse to restart an unverified or inaccessible instance.
async function localClusterReady() {
  const db = new Client({
    host: url.hostname,
    port: Number(url.port),
    database: "postgres",
    user: url.username,
    password: decodeURIComponent(url.password),
    connectionTimeoutMillis: 3000,
    query_timeout: 3000,
  });
  try {
    await db.connect();
    const { rows } = await db.query("SHOW data_directory");
    if (resolve(rows[0].data_directory).toLowerCase() !== data.toLowerCase())
      throw Error("A different PostgreSQL cluster is using the local port.");
    console.log("Verified the running Construction OS database on loopback.");
    return true;
  } catch (error) {
    if (error.code === "ECONNREFUSED") return false;
    throw error;
  } finally {
    await db.end();
  }
}
if (process.argv.includes("--stop")) run("pg_ctl", ["-D", data, "-w", "stop"]);
else if (
  run("pg_ctl", ["-D", data, "status"], true) !== 0 &&
  !(await localClusterReady())
)
  run("pg_ctl", [
    "-D",
    data,
    "-l",
    resolve(".local/postgres.log"),
    "-o",
    "-p 55438 -h 127.0.0.1",
    "-w",
    "start",
  ]);
