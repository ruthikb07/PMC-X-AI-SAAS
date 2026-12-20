import { test } from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer } from "node:http";
import { spawn } from "node:child_process";

// A second local API can be healthy and still point at the wrong database.
// The benchmark must never send this server any setup traffic.
test("dashboard benchmark owns its loopback server even when the old port is occupied", async (t) => {
  let requests = 0;
  const other = createServer((req, res) => {
    requests++;
    req.resume();
    res.writeHead(req.url === "/v1/health" ? 200 : 409, {
      "content-type": "application/json",
    });
    res.end(JSON.stringify({ status: "ready" }));
  });
  other.listen(43297, "127.0.0.1");
  await once(other, "listening");
  t.after(() => other.close());
  const proc = spawn(
    process.execPath,
    ["--env-file=.env", "scripts/benchmark-phase13.mjs", "--with-budgets"],
    {
      env: {
        ...process.env,
        HOST: "127.0.0.1",
        PORT: "43297",
        BENCH_PROJECTS: "2",
        BENCH_READ_SECONDS: "0",
      },
      windowsHide: true,
      stdio: ["ignore", "pipe", "inherit"],
    },
  );
  let output = "";
  proc.stdout.setEncoding("utf8").on("data", (part) => {
    output += part;
  });
  const [status] = await once(proc, "close");
  assert.equal(
    requests,
    0,
    "A different local server received benchmark traffic",
  );
  assert.equal(status, 0);
  const result = JSON.parse(output);
  assert.equal(result.volume.projectsWithApprovedBudgets, 2);
  assert.equal(result.measurements.at(-1).accepted, 50);
  assert.equal(result.volume.afterBurst.documents, 48);
  assert.deepEqual(result.volume.verifiedUploads, {
    exactDownloads: 36,
    singleRevisions: 36,
    auditEvents: 36,
    replayed: 1,
    conflictsDenied: 1,
  });
});

test("opt-in full-HD run measures twelve different 1080p JPEGs with revision and audit checks", async () => {
  const proc = spawn(
    process.execPath,
    ["--env-file=.env", "scripts/benchmark-phase13.mjs", "--full-hd"],
    {
      env: { ...process.env, BENCH_PROJECTS: "1", BENCH_READ_SECONDS: "0" },
      windowsHide: true,
      stdio: ["ignore", "pipe", "inherit"],
    },
  );
  let output = "";
  proc.stdout.setEncoding("utf8").on("data", (part) => {
    output += part;
  });
  const [status] = await once(proc, "close");
  assert.equal(status, 0);
  const result = JSON.parse(output);
  assert.deepEqual(result.volume.fullHd, {
    count: 12,
    width: 1920,
    height: 1080,
    bytes: 37324927,
  });
  const burst = result.measurements.find(
    (m) => m.concurrency === 12 && m.operation.includes("1080p"),
  );
  assert.equal(burst.accepted, 12);
  assert.equal(burst.errors, 0);
  assert.equal(result.volume.verifiedUploads.exactDownloads, 36);
  console.log("Full HD, 12 uploads, p95", burst.p95Ms, "ms");
});
