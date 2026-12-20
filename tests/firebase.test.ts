import test from "node:test";
import assert from "node:assert/strict";
import { createHash, randomUUID, randomBytes } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import { createServer, request as httpRequest } from "node:http";
import { mkdtemp, rm, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { once } from "node:events";
import { imageFixture } from "./image.mjs";
import { DocumentUpload } from "../packages/contracts/upload-retry.ts";
const base =
  "http://127.0.0.1:5001/demo-construction-os/us-central1/construction";
const storage = "http://127.0.0.1:9199/v0/b/demo-construction-os.appspot.com/o";
test("an interrupted Firebase upload response can replay the identical private object", async () => {
  const project = randomUUID(),
    input = imageFixture("png", 143);
  const bytes = Buffer.from(input, "base64"),
    hash = createHash("sha256").update(bytes).digest("hex");
  const key = "firebase/" + project + "/" + hash + ".png";
  let uploads = 0,
    lostAcknowledgement = false;
  const proxy = createServer((req, res) => {
    const target = new URL(req.url ?? "/", "http://127.0.0.1:9199");
    if (
      target.origin !== "http://127.0.0.1:9199" ||
      target.searchParams.get("name") !== key ||
      req.method !== "POST"
    ) {
      res.writeHead(400).end();
      return;
    }
    const attempt = ++uploads;
    const forwarded = httpRequest(
      target,
      { method: "POST", headers: { ...req.headers, host: target.host } },
      (upstream) => {
        if (attempt === 1 && upstream.statusCode === 200) {
          // The emulator has accepted the bytes. Lose the first response on its way back to the caller.
          upstream.resume();
          upstream.once("end", () => {
            lostAcknowledgement = true;
            res.destroy();
          });
        } else {
          res.writeHead(upstream.statusCode ?? 500, upstream.headers);
          upstream.pipe(res);
        }
      },
    );
    forwarded.once("error", () => res.destroy());
    req.pipe(forwarded);
  });
  proxy.listen(0, "127.0.0.1");
  await once(proxy, "listening");
  const address = proxy.address();
  assert.ok(address && typeof address !== "string");
  const directory = await mkdtemp(join(tmpdir(), "cos-evidence-retry-"));
  const localEnv = {
    // emulators:exec sets both aliases. The SDK prefers STORAGE_EMULATOR_HOST
    // and would otherwise write directly to storage, bypassing the test proxy.
    STORAGE_EMULATOR_HOST: "http://127.0.0.1:" + address.port,
    FIREBASE_STORAGE_EMULATOR_HOST: "127.0.0.1:" + address.port,
    COS_FIREBASE_BUCKET: "demo-construction-os.appspot.com",
    GCLOUD_PROJECT: "demo-construction-os",
    EVIDENCE_DIR: directory,
  };
  const old = new Map(Object.keys(localEnv).map((k) => [k, process.env[k]]));
  const direct = storage + "/" + encodeURIComponent(key),
    headers = { Authorization: "Bearer owner" };
  try {
    Object.assign(process.env, localEnv);
    const { saveDrawing, retryEvidenceTransport } =
      await import("../apps/api/src/storage.ts");
    const result = await saveDrawing(project, input);
    assert.equal(lostAcknowledgement, true);
    assert.ok(uploads >= 2);
    assert.equal(result.key, key);
    assert.equal(result.hash, hash);
    const recovered = await fetch(direct + "?alt=media", { headers });
    assert.equal(recovered.status, 200);
    assert.deepEqual(Buffer.from(await recovered.arrayBuffer()), bytes);
    assert.equal((await fetch(direct + "?alt=media")).status, 403);
    let calls = 0;
    await assert.rejects(
      retryEvidenceTransport(async () => {
        calls++;
        throw Object.assign(Error("Interrupted"), { code: "ECONNABORTED" });
      }),
      (error: unknown) =>
        (error as { getStatus?: () => number }).getStatus?.() === 503,
    );
    assert.equal(calls, 2);
    calls = 0;
    const denied = Object.assign(Error("Denied"), { code: 403 });
    await assert.rejects(
      retryEvidenceTransport(async () => {
        calls++;
        throw denied;
      }),
      (error) => error === denied,
    );
    assert.equal(calls, 1);
  } finally {
    for (const [k, v] of old) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
    await new Promise<void>((resolve) => proxy.close(() => resolve()));
    await rm(directory, { recursive: true, force: true });
    await fetch(direct, { method: "DELETE", headers });
  }
});
test("Firebase HTTP function persists a revision and serves its exact bytes only after project authorization", async () => {
  const nonce = randomUUID();
  const json = async (path: string, data?: unknown, token?: string) => {
    const send = () =>
      fetch(base + path, {
        method: data === undefined ? "GET" : "POST",
        headers: {
          Origin: "http://127.0.0.1:3210",
          "Content-Type": "application/json",
          ...(token ? { Authorization: "Bearer " + token } : {}),
        },
        body: data === undefined ? undefined : JSON.stringify(data),
      });
    let res = await send();
    if (path === "/api/auth/sign-up/email" && res.status === 429) {
      const seconds = Number(
        res.headers.get("retry-after") ?? res.headers.get("x-retry-after"),
      );
      assert.ok(
        seconds > 0 && seconds <= 60,
        "Expected a bounded registration retry interval",
      );
      await res.arrayBuffer();
      await delay(seconds * 1000 + 250);
      res = await send();
    }
    assert.ok(
      res.ok,
      path +
        " HTTP " +
        res.status +
        " " +
        (!res.ok ? (await res.text()).slice(0, 200) : ""),
    );
    return res;
  };
  const user = async (tag: string) => {
    const res = await json("/api/auth/sign-up/email", {
      email: tag + "-" + nonce + "@example.test",
      name: "Firebase verification " + tag,
      password: randomBytes(32).toString("hex"),
    });
    const token = res.headers.get("set-auth-token");
    assert.ok(token);
    return token;
  };
  const manager = await user("manager"),
    outsider = await user("outside");
  const company = await (
    await json(
      "/v1/companies",
      { name: "Verification · Firebase " + nonce },
      manager,
    )
  ).json();
  const project = await (
    await json(
      "/v1/companies/" + company.id + "/projects",
      { name: "Storage acceptance" },
      manager,
    )
  ).json();
  const input = imageFixture("png", 98);
  const digest = createHash("sha256")
    .update(Buffer.from(input, "base64"))
    .digest("hex");
  const docs = "/v1/projects/" + project.id + "/documents";
  const issued = await (
    await json(
      docs,
      { name: "Test drawing", expectedRevision: 0, image: input },
      manager,
    )
  ).json();
  const envelope = new DocumentUpload(
    "Test drawing",
    0,
    "image",
    new Blob([Buffer.from(input, "base64")]),
  );
  const replay = await fetch(base + docs, {
    method: "POST",
    headers: {
      Origin: "http://127.0.0.1:3210",
      "Content-Type": envelope.body.type,
      Authorization: "Bearer " + manager,
    },
    body: envelope.body,
  });
  assert.equal(replay.status, 201);
  assert.deepEqual(await replay.json(), issued);
  const route = docs + "/" + issued.id + "/1";
  const read = await json(route, undefined, manager);
  assert.equal(Buffer.from(await read.arrayBuffer()).toString("base64"), input);
  assert.equal(
    (
      await fetch(base + route, {
        headers: { Authorization: "Bearer " + outsider },
      })
    ).status,
    404,
  );
  const object = "firebase/" + project.id + "/" + digest + ".png";
  const direct = storage + "/" + encodeURIComponent(object);
  assert.equal((await fetch(direct + "?alt=media")).status, 403);
  // The emulator's owner credential is supported only on this fixed loopback demo URL.
  const meta = await fetch(direct, {
    headers: { Authorization: "Bearer owner" },
  });
  assert.equal(meta.status, 200);
  const metadata = await meta.json();
  assert.equal(metadata.name, object);
  assert.equal(metadata.metadata.sha256, digest);
  // Remove only the object created by this test from the loopback emulator.
  const emulatorOwner = { Authorization: "Bearer owner" };
  assert.ok(
    (await fetch(direct, { method: "DELETE", headers: emulatorOwner })).ok,
  );
  assert.equal((await fetch(direct, { headers: emulatorOwner })).status, 404);
  const recovered = await json(route, undefined, manager);
  assert.equal(
    Buffer.from(await recovered.arrayBuffer()).toString("base64"),
    input,
  );
  const recoveredMetadata = await (
    await fetch(direct, { headers: emulatorOwner })
  ).json();
  assert.equal(recoveredMetadata.metadata?.sha256, digest);
  assert.equal((await fetch(direct + "?alt=media")).status, 403);
  assert.equal(
    (
      await (
        await json("/v1/projects/" + project.id + "/export", undefined, manager)
      ).json()
    ).document_revisions.length,
    1,
  );
  const pdf = await readFile("tests/fixtures/coordination-sheets.pdf"),
    pdfDigest = createHash("sha256").update(pdf).digest("hex");
  const packet = await (
    await json(
      docs,
      {
        name: "Coordination PDF",
        expectedRevision: 0,
        pdf: pdf.toString("base64"),
      },
      manager,
    )
  ).json();
  const pdfUrl = docs + "/" + packet.id + "/1",
    objectUrl =
      storage +
      "/" +
      encodeURIComponent("firebase/" + project.id + "/" + pdfDigest + ".pdf");
  assert.equal((await fetch(objectUrl + "?alt=media")).status, 403);
  assert.ok(
    (await fetch(objectUrl, { method: "DELETE", headers: emulatorOwner })).ok,
  );
  const restoredPdf = await json(pdfUrl, undefined, manager);
  assert.equal(restoredPdf.headers.get("content-type"), "application/pdf");
  assert.deepEqual(Buffer.from(await restoredPdf.arrayBuffer()), pdf);
  const metaPdf = await (
    await fetch(objectUrl, { headers: emulatorOwner })
  ).json();
  assert.equal(metaPdf.contentType, "application/pdf");
  assert.equal(metaPdf.metadata.sha256, pdfDigest);
  assert.equal(
    (
      await fetch(base + pdfUrl + "/pages/1", {
        headers: { Authorization: "Bearer " + outsider },
      })
    ).status,
    404,
  );
  assert.equal(
    (await json(pdfUrl + "/pages/2", undefined, manager)).headers.get(
      "content-type",
    ),
    "image/png",
  );

  // Verify bundled Firebase Functions runtime resolves exceljs and pdfkit (standard fonts) cleanly
  const boqRes = await json(
    "/v1/projects/" + project.id + "/boq",
    {
      currency: "INR",
      expectedRevision: 0,
      operation: randomUUID(),
      items: [
        {
          code: "FB-01",
          description: "Firebase Export Check",
          quantity: "5",
          rate: "100",
          unit: "each",
        },
      ],
    },
    manager,
  );
  assert.equal(boqRes.status, 201);
  const approver = await user("boq-approver");
  const invitation = await (
    await json(
      "/v1/projects/" + project.id + "/invitations",
      { email: "boq-approver-" + nonce + "@example.test", role: "manager" },
      manager,
    )
  ).json();
  await json("/v1/join", { code: invitation.code }, approver);
  assert.equal(
    (await json("/v1/projects/" + project.id + "/boq/1/approve", {}, approver))
      .status,
    201,
  );
  const workbookRes = await json(
    "/v1/projects/" + project.id + "/exports/commercial.xlsx",
    undefined,
    manager,
  );
  assert.equal(workbookRes.status, 200);
  assert.equal(
    Buffer.from(await workbookRes.arrayBuffer())
      .subarray(0, 2)
      .toString("latin1"),
    "PK",
  );
});
