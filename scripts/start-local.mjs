import { spawn, execFileSync } from "node:child_process";
import { setTimeout as delay } from "node:timers/promises";
import { resolve } from "node:path";
const node = process.execPath;
const functionHealth =
  "http://127.0.0.1:5001/demo-construction-os/us-central1/construction/v1/health";
async function healthy(url) {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(3500) });
    return res.ok && (await res.json()).status === "ready";
  } catch {
    return false;
  }
}
const owned = [];
function start(args, cwd) {
  const proc = spawn(node, args, { cwd, stdio: "inherit", windowsHide: true });
  owned.push(proc);
  return proc;
}
async function wait(proc, url) {
  for (let i = 0; i < 90; i++) {
    if (proc.exitCode !== null)
      throw Error("Local service exited: " + proc.exitCode);
    if (await healthy(url)) return;
    await delay(1000);
  }
  throw Error("Local service timed out: " + url);
}
try {
  if (process.platform === "win32")
    execFileSync(node, ["scripts/postgres.mjs"], { stdio: "inherit" });
  execFileSync(
    node,
    ["--env-file=.env", "--import", "tsx", "apps/api/src/migrate.ts"],
    { stdio: "inherit" },
  );
  if (!(await healthy(functionHealth))) {
    await wait(
      start(["--env-file=.env", "scripts/firebase-local.mjs"], process.cwd()),
      functionHealth,
    );
  }
  const web = "http://127.0.0.1:3210";
  if (!(await healthy(web + "/v1/health")))
    await wait(
      start(
        [
          resolve("node_modules/next/dist/bin/next"),
          "dev",
          "--hostname",
          "127.0.0.1",
          "--port",
          "3210",
        ],
        resolve("apps/web"),
      ),
      web + "/v1/health",
    );
  console.log("Construction OS is ready at " + web);
} catch (e) {
  for (const proc of owned) proc.kill();
  throw e;
}
