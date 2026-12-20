import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import child from "node:child_process";
import { syncBuiltinESMExports } from "node:module";
import test from "node:test";
import { setTimeout as delay } from "node:timers/promises";

test("local startup waits for one cold function instead of spawning more workers", async (t) => {
  // No real services or migration commands. Simulate an absent emulator,
  // followed by one function that needs five seconds to initialize.
  const started = [];
  t.mock.method(child, "execFileSync", () => {});
  t.mock.method(child, "spawn", (_node, args) => {
    started.push(args);
    return { exitCode: null, kill() {} };
  });
  syncBuiltinESMExports();
  t.after(() => {
    t.mock.restoreAll();
    syncBuiltinESMExports();
  });
  let calls = 0;
  t.mock.method(globalThis, "fetch", async (url, { signal }) => {
    if (new URL(url).port === "5001") {
      calls++;
      if (calls === 1) throw new TypeError("connection refused");
      if (calls === 2) await delay(5000, undefined, { signal });
    }
    return Response.json({ status: "ready" });
  });
  await import("../scripts/start-local.mjs");
  assert.equal(started.length, 1);
  assert.ok(started[0].includes("scripts/firebase-local.mjs"));
  assert.equal(calls, 2, "A premature retry can create another cold worker");
});

test("both production web launchers leave room to prepare a full-size photo on an idle connection", () => {
  const pkg = JSON.parse(readFileSync("apps/web/package.json", "utf8"));
  const docker = readFileSync("Dockerfile.web", "utf8");
  const timeout = (cmd) =>
    Number(/--keepAliveTimeout\s+(\d+)/.exec(cmd)?.[1] ?? 0);
  const local = timeout(pkg.scripts.start);
  assert.ok(
    local >= 15000,
    "next start needs a bounded photo preparation window",
  );
  assert.equal(
    timeout(docker.split("CMD").at(-1)),
    local,
    "container should use the tested window",
  );
});
