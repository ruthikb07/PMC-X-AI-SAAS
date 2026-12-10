import { spawn, execFileSync } from "node:child_process";
import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { mkdir } from "node:fs/promises";
import { setTimeout as delay } from "node:timers/promises";
import os from "node:os";
import { resolve } from "node:path";
import pg from "pg";
import { imageFixture } from "../tests/image.mjs";

function percentile(sorted, p) {
  if (sorted.length === 0) return 0;
  const idx = Math.min(
    sorted.length - 1,
    Math.ceil((p / 100) * sorted.length) - 1,
  );
  return Number(sorted[Math.max(0, idx)].toFixed(2));
}

async function runConcurrent(label, concurrency, fn, expectBusy = false) {
  const durations = [];
  const statuses = {};
  let accepted = 0,
    busy = 0;
  let sampleError = "";
  const tStart = performance.now();
  await Promise.all(
    Array.from({ length: concurrency }, async (_, i) => {
      const t0 = performance.now();
      try {
        const res = await fn(i);
        const body = await res.text();
        statuses[res.status] = (statuses[res.status] ?? 0) + 1;
        if (res.ok) accepted++;
        else if (
          expectBusy &&
          res.status === 503 &&
          JSON.parse(body).message ===
            "Upload processing is busy. Retry shortly."
        )
          busy++;
        else if (!sampleError)
          sampleError = `${res.status}: ${body.slice(0, 200)}`;
      } catch (e) {
        if (!sampleError) sampleError = String(e);
      } finally {
        durations.push(performance.now() - t0);
      }
    }),
  );
  if (sampleError) console.error(`[${label}] sample error:`, sampleError);
  const wallMs = Number((performance.now() - tStart).toFixed(2));
  const sorted = [...durations].sort((a, b) => a - b);
  const errors = concurrency - accepted - busy;
  return {
    operation: label,
    concurrency,
    statuses,
    accepted,
    busy,
    errors,
    errorRatePercent: Number(((errors / concurrency) * 100).toFixed(2)),
    wallMs,
    p50Ms: percentile(sorted, 50),
    p95Ms: percentile(sorted, 95),
    p99Ms: percentile(sorted, 99),
  };
}

const root = new URL(process.env.DATABASE_URL);
const pacedSeconds = Number(process.env.BENCH_READ_SECONDS ?? 0);
const enforceReadSlo = process.argv.includes("--enforce-read-slo");
const readP95TargetMs = 300;
if (enforceReadSlo && !pacedSeconds)
  throw Error("Set BENCH_READ_SECONDS to measure the paced read target.");
if (!Number.isInteger(pacedSeconds) || pacedSeconds < 0 || pacedSeconds > 60)
  throw Error("BENCH_READ_SECONDS must be an integer from 0 through 60.");
if (pacedSeconds && !(Number(process.env.BENCH_PROJECTS) > 0))
  throw Error("Paced reads require at least one additional managed project.");
if (!["127.0.0.1", "localhost", "[::1]"].includes(root.hostname))
  throw Error("Use a loopback PostgreSQL server for the disposable benchmark.");
const dbName = "bench13_" + randomBytes(4).toString("hex");
const admin = new pg.Pool({ connectionString: root.href });
await admin.query("CREATE DATABASE " + dbName);
root.pathname = "/" + dbName;
const benchDb = new pg.Pool({ connectionString: root.href });
const evidence = resolve(".local/test-evidence", dbName);
await mkdir(evidence, { recursive: true });

const env = {
  ...process.env,
  DATABASE_URL: root.href,
  WEB_ORIGIN: "http://127.0.0.1:43297",
  API_PORT: "43297",
  API_LISTEN: "127.0.0.1",
  S3_BUCKET: "",
  EVIDENCE_DIR: evidence,
  BETTER_AUTH_SECRET: randomBytes(48).toString("hex"),
};
execFileSync(process.execPath, ["--import", "tsx", "apps/api/src/migrate.ts"], {
  env,
});

const child = spawn(
  process.execPath,
  ["--import", "tsx", "apps/api/src/main.ts"],
  { env, stdio: "pipe", windowsHide: true },
);
let benchReady = false;
for (let i = 0; i < 180; i++) {
  if (child.exitCode !== null) break;
  try {
    const r = await fetch(env.WEB_ORIGIN + "/v1/health");
    if (r.ok) {
      benchReady = true;
      break;
    }
  } catch {}
  await new Promise((r) => setTimeout(r, 250));
}
if (!benchReady) {
  throw Error("Benchmark API server failed to become ready within 45s.");
}

async function req(path, token, body) {
  return fetch(env.WEB_ORIGIN + path, {
    method: body ? "POST" : "GET",
    headers: {
      Origin: env.WEB_ORIGIN,
      ...(token ? { authorization: "Bearer " + token } : {}),
      ...(body ? { "content-type": "application/json" } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
}

try {
  const email = `bench.${randomBytes(4).toString("hex")}@example.test`;
  const signup = await fetch(`${env.WEB_ORIGIN}/api/auth/sign-up/email`, {
    method: "POST",
    headers: { Origin: env.WEB_ORIGIN, "content-type": "application/json" },
    body: JSON.stringify({
      name: "Bench Owner",
      email,
      password: randomBytes(24).toString("hex"),
    }),
  });
  const token = signup.headers.get("set-auth-token");
  const engEmail = `bench.eng.${randomBytes(4).toString("hex")}@example.test`;
  const engSignup = await fetch(`${env.WEB_ORIGIN}/api/auth/sign-up/email`, {
    method: "POST",
    headers: { Origin: env.WEB_ORIGIN, "content-type": "application/json" },
    body: JSON.stringify({
      name: "Bench Engineer",
      email: engEmail,
      password: randomBytes(24).toString("hex"),
    }),
  });
  const engToken = engSignup.headers.get("set-auth-token");
  const uid = (await engSignup.json()).user.id;
  const co = await (
    await req("/v1/companies", token, { name: "Bench Co" })
  ).json();
  const pr = await (
    await req(`/v1/companies/${co.id}/projects`, token, { name: "Bench Site" })
  ).json();
  const extraProjectCount = Number(process.env.BENCH_PROJECTS ?? 0);
  if (
    !Number.isInteger(extraProjectCount) ||
    extraProjectCount < 0 ||
    extraProjectCount > 50
  )
    throw Error("BENCH_PROJECTS must be an integer from 0 through 50.");
  const costsByProject = new Map();
  async function postFixture(path, actor, body) {
    const response = await req(path, actor, body);
    if (!response.ok)
      throw Error(`Fixture request ${path} failed: ${response.status}`);
    return response.json();
  }
  for (let i = 0; i < extraProjectCount; i++) {
    const extra = await req(`/v1/companies/${co.id}/projects`, token, {
      name: `Bench Site ${String(i + 2).padStart(2, "0")}`,
    });
    if (!extra.ok) throw Error(`Extra project setup failed: ${extra.status}`);
    const { id } = await extra.json();
    const site = `/v1/projects/${id}`;
    const invitation = await postFixture(site + "/invitations", token, {
      email: engEmail,
      role: "manager",
    });
    await postFixture("/v1/join", engToken, { code: invitation.code });
    await postFixture(site + "/cost-codes", token, {
      operation: randomUUID(),
      code: "SITE",
      name: "Site costs",
      description: "Field expenses",
      active: true,
      expectedRevision: 0,
    });
    const doc = await postFixture(site + "/documents", token, {
      name: "Site expense receipt",
      expectedRevision: 0,
      audience: "project",
      image: imageFixture("png", 101),
    });
    const currency = i % 2 === 0 ? "INR" : "USD";
    const amount = `${100 + i}.25`;
    const expense = await postFixture(site + "/expenditures", token, {
      operation: randomUUID(),
      reference: "BENCH-EXP-1",
      incurredOn: new Date().toISOString().slice(0, 10),
      currency,
      amount,
      code: "SITE",
      codeRevision: 1,
      document: doc.id,
      documentRevision: 1,
      basis: "Site receipt",
      sourceKind: null,
      sourceId: null,
    });
    await postFixture(
      site + "/expenditures/" + expense.id + "/events",
      engToken,
      {
        operation: randomUUID(),
        expectedVersion: 0,
        action: "post",
        reason: "Verified the site receipt",
      },
    );
    costsByProject.set(id, { currency, amount });
  }
  const base = `/v1/projects/${pr.id}`;
  const inv = await (
    await req(`${base}/invitations`, token, {
      email: engEmail,
      role: "engineer",
    })
  ).json();
  const joinRes = await req("/v1/join", engToken, { code: inv.code });
  if (!joinRes.ok)
    throw new Error(`Join failed: ${joinRes.status} ${await joinRes.text()}`);
  const loc = await (
    await req(`${base}/dimensions/locations`, token, { name: "Zone 1" })
  ).json();
  const pkg = await (
    await req(`${base}/dimensions/packages`, token, { name: "Civil" })
  ).json();
  const task = await (
    await req(`${base}/tasks`, token, {
      name: "Foundation Concreting",
      location_id: loc.id,
      package_id: pkg.id,
      unit: "m³",
      planned: "500.000",
      due: "2099-12-31",
      assignee: uid,
    })
  ).json();
  if (!task?.id) throw new Error(`Task setup failed: ${JSON.stringify(task)}`);
  const photo = imageFixture("png", 101);
  const today = new Date().toISOString().slice(0, 10);

  const results = [];
  // Image decode worker pool caps concurrent uploads at 4 (backpressure 503 above 4).
  const countRecords = async () =>
    (
      await benchDb.query(
        `SELECT (SELECT count(*)::int FROM reports WHERE project_id=$1) AS reports,
            (SELECT count(*)::int FROM documents WHERE project_id=$1) AS documents`,
        [pr.id],
      )
    ).rows[0];
  results.push(
    await runConcurrent(
      "Concurrent field report submissions (worker cap 4)",
      4,
      (i) =>
        req(`${base}/reports`, engToken, {
          operation: randomUUID(),
          task_id: task.id,
          work_date: today,
          quantity: "1.500",
          notes: `Bench batch ${i}`,
          photo,
        }),
    ),
  );
  // Seed additional reports cleanly in waves of 4
  for (let wave = 0; wave < 2; wave++) {
    await Promise.all(
      Array.from({ length: 4 }, (_, j) =>
        req(`${base}/reports`, engToken, {
          operation: randomUUID(),
          task_id: task.id,
          work_date: today,
          quantity: "1.000",
          notes: `Bench wave ${wave}-${j}`,
          photo,
        }),
      ),
    );
  }
  results.push(
    await runConcurrent("Concurrent document uploads (worker cap 4)", 4, (i) =>
      req(`${base}/documents`, token, {
        name: `Bench Doc ${i}`,
        expectedRevision: 0,
        audience: "project",
        image: photo,
      }),
    ),
  );
  for (let wave = 0; wave < 2; wave++) {
    await Promise.all(
      Array.from({ length: 4 }, (_, j) =>
        req(`${base}/documents`, token, {
          name: `Bench Doc W${wave}-${j}`,
          expectedRevision: 0,
          audience: "project",
          image: photo,
        }),
      ),
    );
  }
  const seeded = await countRecords();
  if (seeded.reports !== 12 || seeded.documents !== 12)
    throw Error("Incomplete benchmark seed: " + JSON.stringify(seeded));
  const burst = await runConcurrent(
    "Upload burst backpressure check (12 simultaneous)",
    12,
    (i) =>
      req(`${base}/documents`, token, {
        name: `Bench Burst ${i}`,
        expectedRevision: 0,
        audience: "project",
        image: photo,
      }),
    true,
  );
  results.push(burst);
  const persisted = await countRecords();
  results.push(
    await runConcurrent("Concurrent document searches", 20, () =>
      req(
        `${base}/documents/search?text=Bench&status=all&audience=all&limit=20`,
        token,
      ),
    ),
  );
  results.push(
    await runConcurrent("Concurrent portfolio reads", 50, () =>
      req(`${base}/portfolio`, token),
    ),
  );
  results.push(
    await runConcurrent("Concurrent control tower analytics reads", 50, () =>
      req(`${base}/control-tower`, token),
    ),
  );

  async function checkSnapshot(owner) {
    const anchor = owner ? pr.id : costsByProject.keys().next().value;
    const snapshot = await req(
      `/v1/projects/${anchor}/control-tower`,
      owner ? token : engToken,
    );
    assert.equal(snapshot.status, 200);
    const { projects } = await snapshot.json();
    assert.equal(projects.length, extraProjectCount + Number(owner));
    assert.equal(
      projects.some((row) => row.id === pr.id),
      owner,
    );
    for (const [id, expected] of costsByProject) {
      const project = projects.find((row) => row.id === id);
      assert.ok(project);
      assert.equal(project.currencies.length, 1);
      assert.equal(project.currencies[0].currency, expected.currency);
      assert.equal(project.currencies[0].actualCost, expected.amount);
      assert.equal(project.currencies[0].budgetTotal, null);
      assert.equal(project.currencies[0].budgetVariance, null);
    }
  }
  await checkSnapshot(true);
  let pacedReads;
  if (pacedSeconds) {
    const rate = 50;
    const started = performance.now();
    const count = pacedSeconds * rate;
    const samples = await Promise.all(
      Array.from({ length: count }, async (_, index) => {
        const scheduled = started + (index * 1000) / rate;
        await delay(Math.max(0, scheduled - performance.now()));
        const sent = performance.now();
        try {
          await checkSnapshot(index % 2 === 0);
          return {
            latency: performance.now() - scheduled,
            dispatchLag: sent - scheduled,
          };
        } catch (error) {
          return {
            error: error.message,
            latency: performance.now() - scheduled,
            dispatchLag: sent - scheduled,
          };
        }
      }),
    );
    const failures = samples.filter((s) => s.error);
    const sorted = samples.map((s) => s.latency).sort((a, b) => a - b);
    pacedReads = {
      scheduledRequestsPerSecond: rate,
      scheduledSeconds: pacedSeconds,
      requests: count,
      errors: failures.length,
      wallMs: Math.round(performance.now() - started),
      maxDispatchDelayMs: Math.round(
        Math.max(...samples.map((s) => s.dispatchLag)),
      ),
      p50Ms: percentile(sorted, 50),
      p95Ms: percentile(sorted, 95),
      p99Ms: percentile(sorted, 99),
      meetsReadTarget:
        !failures.length && percentile(sorted, 95) < readP95TargetMs,
      ...(failures.length ? { firstError: failures[0].error } : {}),
    };
  }
  console.log(
    JSON.stringify(
      {
        hardware: {
          platform: process.platform,
          arch: process.arch,
          cpus: os.cpus().length,
          cpuModel: os.cpus()[0]?.model ?? "unknown",
          totalMemGb: Number((os.totalmem() / 1024 ** 3).toFixed(2)),
        },
        volume: {
          projects: extraProjectCount + 1,
          projectsWithPostedExpenses: costsByProject.size,
          seeded,
          afterBurst: persisted,
        },
        measurements: results,
        pacedReads,
        proposedProductionSloTargets: {
          readEndpointsP95Ms: `< ${readP95TargetMs}ms at p95 under 50 req/s`,
          writeTransactionsP95Ms: "< 600ms at p95 under 25 req/s",
          fileUploadsP95Ms: "< 1200ms at p95 for <= 4.5MB raster/PDF",
        },
      },
      null,
      2,
    ),
  );
  if (enforceReadSlo && !pacedReads.meetsReadTarget)
    throw Error(
      `Read SLO missed: measured p95 ${pacedReads.p95Ms} ms, target below ${readP95TargetMs} ms; ${pacedReads.errors} request errors.`,
    );
  if (
    pacedReads?.errors ||
    results.some((sample) => sample.errors) ||
    !burst.busy ||
    !burst.accepted ||
    persisted.documents !== seeded.documents + burst.accepted ||
    persisted.reports !== seeded.reports
  )
    throw Error(
      "Benchmark failed response or persistence checks. Inspect measurements above.",
    );
} finally {
  child.kill();
  await benchDb.end();
  await admin.query("DROP DATABASE " + dbName + " WITH (FORCE)");
  await admin.end();
}
