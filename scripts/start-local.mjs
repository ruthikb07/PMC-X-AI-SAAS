import { spawn, execFileSync } from "node:child_process";
import { setTimeout as delay } from "node:timers/promises";
import { resolve } from "node:path";
const node = process.execPath;
const functionHealth =
  "http://127.0.0.1:5001/demo-construction-os/us-central1/construction/v1/health";
// A request accepted by the emulator starts a worker. Aborting it early
// leaves that worker loading, and the next probe can start another one.
async function healthy(url, timeout = 75000) {
  const signal = AbortSignal.timeout(timeout);
  try {
    const res = await fetch(url, { signal, redirect: "error" });
    if (!res.ok) {
      await res.body?.cancel();
      return false;
    }
    return (await res.json()).status === "ready";
  } catch {
    if (signal.aborted) throw Error("Local health check timed out: " + url);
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
  const deadline = Date.now() + 180000;
  while (Date.now() < deadline) {
    if (proc.exitCode !== null)
      throw Error("Local service exited: " + proc.exitCode);
    const remaining = Math.max(1, deadline - Date.now());
    if (await healthy(url, Math.min(75000, remaining))) return;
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
