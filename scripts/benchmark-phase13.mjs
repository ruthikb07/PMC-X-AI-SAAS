import { spawn, execFileSync } from "node:child_process";
import { createServer } from "node:net";
import { once } from "node:events";
import assert from "node:assert/strict";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { mkdir } from "node:fs/promises";
import { setTimeout as delay } from "node:timers/promises";
import os from "node:os";
import { resolve } from "node:path";
import pg from "pg";
import jpeg from "jpeg-js";
import { fetchWithUploadRetry } from "../packages/contracts/upload-retry.ts";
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
const withBudgets = process.argv.includes("--with-budgets");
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
// Generate before opening the client pool. Synchronous fixture generation
// after sign-in can leave already-expired HTTP sockets in the pool.
function sitePhotos() {
  const width = 1920,
    height = 1080;
  const data = Buffer.alloc(width * height * 4);
  let state = 501;
  const images = Array.from({ length: 12 }, () => {
    for (let offset = 0; offset < data.length; offset += 4) {
      state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
      data[offset] = state >>> 24;
      data[offset + 1] = state >>> 16;
      data[offset + 2] = state >>> 8;
      data[offset + 3] = 255;
    }
    const bytes = jpeg.encode({ width, height, data }, 83).data;
    assert.ok(bytes.length > 1_000_000 && bytes.length < 4_500_000);
    return bytes.toString("base64");
  });
  assert.equal(new Set(images).size, 12);
  return {
    images,
    volume: {
      count: images.length,
      width,
      height,
      bytes: images.reduce(
        (sum, photo) => sum + Buffer.byteLength(photo, "base64"),
        0,
      ),
    },
  };
}
const enforceUploadSlo = process.argv.includes("--enforce-upload-slo");
const fullHd =
  process.argv.includes("--full-hd") || enforceUploadSlo ? sitePhotos() : null;
const dbName = "bench13_" + randomBytes(4).toString("hex");
const admin = new pg.Pool({ connectionString: root.href });
await admin.query("CREATE DATABASE " + dbName);
root.pathname = "/" + dbName;
const benchDb = new pg.Pool({ connectionString: root.href });
const reservation = createServer();
let child;
try {
  reservation.listen(0, "127.0.0.1");
  await once(reservation, "listening");
  const port = String(reservation.address().port);
  const evidence = resolve(".local/test-evidence", dbName);
  await mkdir(evidence, { recursive: true });

  const env = {
    ...process.env,
    DATABASE_URL: root.href,
    MIGRATION_DATABASE_URL: "",
    RESEND_API_KEY: "",
    COS_RECOVERY_WEBHOOK_URL: "",
    WEB_ORIGIN: "http://127.0.0.1:" + port,
    API_PORT: port,
    HOST: "127.0.0.1",
    PORT: port,
    COS_FIREBASE_BUCKET: "",
    API_LISTEN: "127.0.0.1",
    S3_BUCKET: "",
    EVIDENCE_DIR: evidence,
    BETTER_AUTH_SECRET: randomBytes(48).toString("hex"),
  };
  execFileSync(
    process.execPath,
    ["--import", "tsx", "apps/api/src/migrate.ts"],
    {
      env,
    },
  );

  // A successful health response from another process is not proof of ownership.
  await new Promise((resolve, reject) =>
    reservation.close((err) => (err ? reject(err) : resolve())),
  );
  child = spawn(
    process.execPath,
    ["--import", "tsx", "scripts/benchmark-api.mjs"],
    { env, stdio: ["ignore", "ignore", "ignore", "ipc"], windowsHide: true },
  );
  await new Promise((resolve, reject) => {
    const timer = setTimeout(
      () => reject(Error("Benchmark API startup timed out")),
      45000,
    );
    child.once("error", reject);
    child.once("exit", (code) => {
      clearTimeout(timer);
      reject(Error("Benchmark API exited before listening: " + code));
    });
    child.once("message", (value) => {
      clearTimeout(timer);
      if (value === "listening") resolve();
      else reject(Error("Unexpected benchmark API startup message"));
    });
  });
  const health = await fetch(env.WEB_ORIGIN + "/v1/health", {
    redirect: "error",
    signal: AbortSignal.timeout(5000),
  });
  assert.equal(health.status, 200);
  assert.equal((await health.json()).status, "ready");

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
  assert.equal(signup.ok, true, "Owner signup failed: " + signup.status);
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
  assert.equal(
    engSignup.ok,
    true,
    "Second account signup failed: " + engSignup.status,
  );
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
      throw Error(
        `Fixture request ${path} failed: ${response.status} ${(await response.json().catch(() => null))?.message ?? ""}`,
      );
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
    // Optional, independent approvals exercise a populated budget register
    // and verify variance on every read. Keep the original sparse fixture.
    if (withBudgets) {
      await postFixture(site + "/budgets/limits", token, {
        operation: randomUUID(),
        reviewer: uid,
        currency,
        ceiling: "10000.00",
        expectedRevision: 0,
        reason: "Site budget authority",
      });
      const budget = await postFixture(site + "/budgets", token, {
        operation: randomUUID(),
        currency,
        expectedRevision: 0,
        basis: "Site budget",
        lines: [{ code: "SITE", revision: 1, amount: "1000.00" }],
      });
      await postFixture(site + "/budgets/" + budget.id + "/review", engToken, {
        operation: randomUUID(),
        decision: "approved",
        reason: "Site budget reviewed",
      });
    }
    const varianceCents = 100000n - BigInt(amount.replace(".", ""));
    const variance =
      (varianceCents / 100n).toString() +
      "." +
      (varianceCents % 100n).toString().padStart(2, "0");
    costsByProject.set(id, { currency, amount, variance });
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
  // A normal burst fits four active decoders and eight waiting positions.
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
  const images = Array.from({ length: 36 }, (_, i) => ({
    name: "Bench Burst " + i,
    expectedRevision: 0,
    audience: "project",
    image: fullHd?.images[i] ?? imageFixture("png", i + 120),
  }));
  const url = env.WEB_ORIGIN + base + "/documents";
  const burst = await runConcurrent(
    fullHd
      ? "12 simultaneous 1080p JPEGs without client retries"
      : "12 simultaneous site images without client retries",
    12,
    (i) => req(base + "/documents", token, images[i]),
    true,
  );
  results.push(burst);
  assert.equal(burst.accepted, 12, JSON.stringify(burst));
  let busyResponses = 0;
  const overflow = await runConcurrent(
    "24 simultaneous documents using the app retry policy",
    24,
    (i) => {
      const body = images[12 + i];
      return fetchWithUploadRetry(
        url,
        {
          method: "POST",
          headers: {
            Origin: env.WEB_ORIGIN,
            authorization: "Bearer " + token,
            "content-type": "application/json",
          },
          body: JSON.stringify(body),
        },
        body,
        async (input, init) => {
          const response = await fetch(input, init);
          if (response.status === 503) busyResponses++;
          return response;
        },
      );
    },
  );
  results.push({ ...overflow, busyResponses });
  assert.equal(overflow.accepted, 24, JSON.stringify(overflow));
  // Repeat an acknowledged upload, then reject a conflicting new version.
  assert.equal((await req(base + "/documents", token, images[2])).status, 201);
  assert.equal(
    (
      await req(base + "/documents", token, {
        ...images[2],
        image: images[3].image,
      })
    ).status,
    409,
  );
  const { rows } = await benchDb.query(
    "SELECT d.id,d.name,r.digest,r.revision,(SELECT count(*)::int FROM audit a WHERE a.entity=d.id AND a.action='document.issued') AS events FROM documents d JOIN document_revisions r ON r.document_id=d.id WHERE d.project_id=$1 AND d.name LIKE 'Bench Burst %'",
    [pr.id],
  );
  assert.equal(rows.length, images.length);
  for (const body of images) {
    const row = rows.find((r) => r.name === body.name);
    assert.equal(row.revision, 1);
    assert.equal(row.events, 1);
    const bytes = Buffer.from(body.image, "base64");
    assert.equal(row.digest, createHash("sha256").update(bytes).digest("hex"));
    const original = await req(base + "/documents/" + row.id + "/1", token);
    assert.equal(original.status, 200);
    assert.ok(bytes.equals(Buffer.from(await original.arrayBuffer())));
  }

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
      assert.equal(
        project.currencies[0].budgetTotal,
        withBudgets ? "1000.00" : null,
      );
      assert.equal(
        project.currencies[0].budgetVariance,
        withBudgets ? expected.variance : null,
      );
    }
  }
  await checkSnapshot(true);
  if (process.argv.includes("--check-dashboard-burst")) {
    // Same manager and anchor, distinct filter sets. A second user has
    // narrower visibility and cannot read the first user's anchor.
    const [, denied, one, two] = await Promise.all([
      checkSnapshot(true),
      req(base + "/control-tower", engToken),
      req(base + "/control-tower?currency=INR", token),
      req(base + "/control-tower?currency=USD", token),
      checkSnapshot(false),
    ]);
    assert.equal(denied.status, 403);
    for (const [response, currency] of [
      [one, "INR"],
      [two, "USD"],
    ]) {
      assert.equal(response.status, 200);
      const data = await response.json();
      assert.equal(data.filters.currency, currency);
      assert.ok(
        data.projects.every((p) =>
          p.currencies.every((c) => c.currency === currency),
        ),
      );
    }
  }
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
          projectsWithApprovedBudgets: withBudgets ? costsByProject.size : 0,
          seeded,
          afterBurst: persisted,
          ...(fullHd ? { fullHd: fullHd.volume } : {}),
          verifiedUploads: {
            exactDownloads: images.length,
            singleRevisions: rows.length,
            auditEvents: rows.reduce((n, r) => n + r.events, 0),
            replayed: 1,
            conflictsDenied: 1,
          },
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
  if (process.argv.includes("--check-dashboard-burst")) {
    const samples = results.filter(
      (r) =>
        r.operation === "Concurrent control tower analytics reads" ||
        r.operation === "Concurrent portfolio reads",
    );
    assert.equal(samples.length, 2);
    for (const sample of samples) {
      assert.equal(sample.accepted, 50);
      assert.ok(
        sample.p95Ms < readP95TargetMs,
        sample.operation +
          " p95 " +
          sample.p95Ms +
          " ms, simultaneous target < " +
          readP95TargetMs +
          " ms",
      );
    }
  }
  if (enforceUploadSlo)
    assert.ok(
      burst.p95Ms < 1200,
      "Full HD upload p95 " + burst.p95Ms + " ms must be below 1200 ms",
    );
  if (enforceReadSlo && !pacedReads.meetsReadTarget)
    throw Error(
      `Read SLO missed: measured p95 ${pacedReads.p95Ms} ms, target below ${readP95TargetMs} ms; ${pacedReads.errors} request errors.`,
    );
  if (
    pacedReads?.errors ||
    results.some((sample) => sample.errors) ||
    burst.accepted !== 12 ||
    overflow.accepted !== 24 ||
    persisted.documents !== seeded.documents + images.length ||
    persisted.reports !== seeded.reports
  )
    throw Error(
      "Benchmark failed response or persistence checks. Inspect measurements above.",
    );
} finally {
  if (reservation.listening) reservation.close();
  if (child?.pid && child.exitCode === null && child.signalCode === null) {
    const stopped = once(child, "exit");
    child.kill();
    await stopped;
  }
  await benchDb.end();
  await admin.query("DROP DATABASE " + dbName + " WITH (FORCE)");
  await admin.end();
}
