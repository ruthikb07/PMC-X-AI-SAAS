// After pnpm build:api run from the repository root:
// node --env-file=.env --test tests/cloud-ready.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:net";
import { once } from "node:events";
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import { readFile, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { performance } from "node:perf_hooks";

test("compiled API reaches PostgreSQL and rejects anonymous workspace access within the startup check", async () => {
  const db = new URL(process.env.DATABASE_URL);
  assert.ok(
    ["localhost", "127.0.0.1"].includes(db.hostname) && !db.search && !db.hash,
    "Use a local PostgreSQL URL without overrides.",
  );
  const spec = await readFile("Dockerfile.api", "utf8");
  const cmd = JSON.parse(spec.match(/^CMD (.+)$/m)[1]);
  assert.deepEqual(cmd, ["node", "apps/api/dist/main.mjs"]);
  const reservation = createServer().listen(0, "127.0.0.1");
  await once(reservation, "listening");
  const port = String(reservation.address().port);
  await new Promise((resolve) => reservation.close(resolve));
  const origin = "http://127.0.0.1:" + port;
  const tmp = await mkdtemp(join(tmpdir(), "cos-ready-"));
  const env = {
    PATH: process.env.PATH,
    SystemRoot: process.env.SystemRoot,
    TEMP: tmp,
    TMP: tmp,
    TMPDIR: tmp,
    EVIDENCE_DIR: tmp,
    NODE_DISABLE_COMPILE_CACHE: "1",
    HOST: "127.0.0.1",
    PORT: port,
    WEB_ORIGIN: origin,
    BETTER_AUTH_SECRET: randomBytes(40).toString("hex"),
    DATABASE_URL: db.href,
  };
  const start = performance.now();
  const child = spawn(process.execPath, cmd.slice(1), {
    env,
    windowsHide: true,
    stdio: ["ignore", "ignore", "inherit"],
  });
  const exit = once(child, "exit");
  try {
    let ready = false;
    while (performance.now() - start < 63000) {
      assert.equal(
        child.exitCode,
        null,
        "Application exited before it became ready.",
      );
      const reply = await fetch(origin + "/v1/health", {
        signal: AbortSignal.timeout(1000),
        redirect: "error",
      }).catch(() => null);
      if (reply?.ok && (await reply.json()).status === "ready") {
        ready = true;
        break;
      }
      await delay(150);
    }
    const ms = Math.round(performance.now() - start);
    console.log("PostgreSQL readiness after", ms, "ms");
    assert.ok(ready && ms < 63000, "API missed the 63 second startup deadline");
    const denied = await fetch(origin + "/v1/workspace", {
      redirect: "error",
      signal: AbortSignal.timeout(5000),
    });
    assert.equal(denied.status, 401);
  } finally {
    child.kill();
    await exit;
    await rm(tmp, { recursive: true, force: true });
  }
});
