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
if (process.argv.includes("--stop")) run("pg_ctl", ["-D", data, "-w", "stop"]);
else if (run("pg_ctl", ["-D", data, "status"], true) !== 0)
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
