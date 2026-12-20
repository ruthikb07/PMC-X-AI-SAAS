import { createHash } from "node:crypto";
import { createServer } from "node:http";
import { once } from "node:events";
import { fetchWithUploadRetry } from "../packages/contracts/upload-retry.ts";
import test from "node:test";
import assert from "node:assert/strict";
import { request } from "../apps/web/app/lib/api-client.ts";
process.env.EXPO_PUBLIC_WEB_ORIGIN = process.env.EXPO_PUBLIC_API_ORIGIN =
  "https://field.cos-qa.in";
const { api } = await import("../apps/mobile/api.ts");
const session = { owner: "field", token: "fixture", until: Date.now() + 60000 };
const busy = () =>
  Response.json(
    { message: "Upload processing is busy. Retry shortly." },
    { status: 503 },
  );
const photo = {
  operation: "4ae20500-dd64-44e6-82c7-09fd83d2b022",
  photo: "original",
};
const web = (body, signal) =>
  request("/v1/projects/sample/documents", body, signal);
const mobile = (body, signal) =>
  api("/v1/projects/sample/reports", session, body, signal);
for (const [label, post, fields] of [
  ["web", web, { name: "A", image: "original", expectedRevision: 0 }],
  ["mobile", mobile, photo],
]) {
  test(
    label + " retries the same frozen upload on a full worker pool",
    async (t) => {
      const calls = [];
      const body = { ...fields };
      t.mock.method(globalThis, "fetch", async (_, options) => {
        calls.push(options.body);
        if (calls.length === 1) {
          body.name = "changed";
          return busy();
        }
        return Response.json({ ok: true });
      });
      await post(body);
      assert.deepEqual(calls, [JSON.stringify(fields), JSON.stringify(fields)]);
    },
  );
  test(
    label +
      " never retries other errors or writes without a revision or operation",
    async (t) => {
      let status = 403;
      const stub = t.mock.method(globalThis, "fetch", async () =>
        Response.json(
          { message: status === 503 ? "Other failure" : "Forbidden" },
          { status },
        ),
      );
      for (status of [403, 409, 503])
        await assert.rejects(post(fields), { status });
      stub.mock.mockImplementation(busy);
      await assert.rejects(post({ image: "x" }), { status: 503 });
      assert.equal(stub.mock.callCount(), 4);
    },
  );
  test(label + " abort while waiting prevents another upload", async (t) => {
    const c = new AbortController();
    const stub = t.mock.method(globalThis, "fetch", async () => {
      setTimeout(() => c.abort(), 20);
      return busy();
    });
    await assert.rejects(post(fields, c.signal));
    await new Promise((resolve) => setTimeout(resolve, 450));
    assert.equal(stub.mock.callCount(), 1);
  });
}

test("a persistently busy decoder stops after the initial upload and three retries", async (t) => {
  const stub = t.mock.method(globalThis, "fetch", busy);
  await assert.rejects(
    web({ name: "A", image: "original", expectedRevision: 0 }),
    { status: 503 },
  );
  assert.equal(stub.mock.callCount(), 4);
});

test("twelve concurrent site images finish without a busy response and overflow is bounded", async () => {
  const { inspectImage } = await import("../apps/api/src/storage.ts");
  const { imageFixture } = await import("./image.mjs");
  const bytes = Buffer.from(imageFixture("png"), "base64");
  const result = await Promise.allSettled(
    Array.from({ length: 13 }, () => inspectImage(bytes)),
  );
  assert.equal(result.filter((x) => x.status === "fulfilled").length, 12);
  assert.equal(result[12].reason.getStatus(), 503);
  assert.equal(
    result[12].reason.message,
    "Upload processing is busy. Retry shortly.",
  );
  for (const item of result.slice(0, 12))
    assert.deepEqual(item.value, { width: 16, height: 16, format: "png" });
});
test("a rejected file does not strand waiting photos", async () => {
  const { inspectImage } = await import("../apps/api/src/storage.ts");
  const { imageFixture } = await import("./image.mjs");
  const bytes = Buffer.from(imageFixture("jpeg"), "base64");
  const result = await Promise.allSettled(
    Array.from({ length: 12 }, (_, i) =>
      inspectImage(i < 4 ? Buffer.from("invalid") : bytes),
    ),
  );
  assert.deepEqual(
    result.map((r) =>
      r.status === "fulfilled" ? r.value.format : r.reason.getStatus(),
    ),
    [400, 400, 400, 400, ...Array(8).fill("jpeg")],
  );
});

test("expired waiters never run and new arrivals cannot take a reserved permit", async () => {
  const { ImageSlots } = await import("../apps/api/src/image-slots.ts");
  const slots = new ImageSlots(1, 2, 40);
  await slots.acquire();
  await assert.rejects(slots.acquire(), { status: 503 });
  const first = slots.acquire();
  const second = slots.acquire();
  await assert.rejects(slots.acquire(), { status: 503 });
  slots.release();
  const order = [];
  await Promise.resolve(first).then(() => order.push("first"));
  const third = slots.acquire().then(() => order.push("third"));
  slots.release();
  await second.then(() => order.push("second"));
  slots.release();
  await third;
  slots.release();
  assert.deepEqual(order, ["first", "second", "third"]);
});

test("a socket that closes after receiving a drawing gets one identical replay", async () => {
  const received = [];
  const server = createServer(async (req, res) => {
    let text = "";
    for await (const chunk of req) text += chunk;
    received.push(text);
    if (received.length === 1) return req.socket.destroy();
    res.writeHead(201, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ revision: 1 }));
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  try {
    const doc = { name: "Ramp", image: "original", expectedRevision: 0 };
    const body = JSON.stringify(doc);
    const url =
      "http://127.0.0.1:" +
      server.address().port +
      "/v1/projects/sample/documents";
    const response = await fetchWithUploadRetry(
      url,
      { method: "POST", body },
      doc,
    );
    assert.equal(response.status, 201);
    assert.deepEqual(await response.json(), { revision: 1 });
    assert.deepEqual(received, [body, body]);
  } finally {
    server.close();
    server.closeAllConnections();
  }
});
for (const [client, post, fields] of [
  ["mobile", mobile, photo],
  ["web", web, { name: "Ramp", pdf: "document", expectedRevision: 4 }],
]) {
  test(
    client +
      " retries a reset once with the frozen request, even if the caller edits the draft",
    async (t) => {
      const body = { ...fields };
      const seen = [];
      t.mock.method(globalThis, "fetch", async (_, opts) => {
        seen.push(opts.body);
        if (seen.length === 1) {
          Object.assign(body, {
            name: "different",
            operation: "changed",
            expectedRevision: 9,
          });
          throw new TypeError("fetch failed", {
            cause: { code: "ECONNRESET" },
          });
        }
        return Response.json({ ok: true });
      });
      await post(body);
      assert.deepEqual(seen, [JSON.stringify(fields), JSON.stringify(fields)]);
    },
  );
}
test("ambiguous failures, aborts and unrelated posts do not qualify for automatic reset recovery", async () => {
  const doc = { name: "Ramp", image: "original", expectedRevision: 0 };
  const controller = new AbortController();
  controller.abort();
  const reset = { code: "EPIPE" };
  for (const [path, fields, error, signal, expected] of [
    ["documents", doc, reset, undefined, 2],
    ["documents", doc, new TypeError("Failed to fetch"), undefined, 1],
    [
      "documents",
      doc,
      { name: "AbortError", code: "ECONNRESET" },
      undefined,
      1,
    ],
    ["documents", doc, reset, controller.signal, 0],
    ["documents", { ...doc, expectedRevision: -1 }, reset, undefined, 1],
    ["documents", { ...doc, expectedRevision: null }, reset, undefined, 1],
    ["reports", { ...photo, operation: " " }, reset, undefined, 1],
    ["reports/id/review", photo, reset, undefined, 1],
    ["invoices", photo, reset, undefined, 1],
  ]) {
    let calls = 0;
    await assert.rejects(
      fetchWithUploadRetry(
        "/v1/projects/sample/" + path,
        { method: "POST", body: JSON.stringify(fields), signal },
        fields,
        async () => {
          calls++;
          throw error;
        },
      ),
    );
    assert.equal(calls, expected, path);
  }
});
test("full pixel validation rejects truncated JPEG pixels, oversized frames and corrupted PNGs", async () => {
  const { inspectImage } = await import("../apps/api/src/storage.ts");
  const { imageFixture } = await import("./image.mjs");
  const valid = Buffer.from(imageFixture("jpeg"), "base64");
  const huge = Buffer.from(valid);
  const sof = huge.indexOf(Buffer.from([255, 192]));
  assert.ok(sof > 0);
  huge.writeUInt16BE(5000, sof + 5);
  huge.writeUInt16BE(5000, sof + 7);
  const crc = Buffer.from(imageFixture("png"), "base64");
  crc[31] ^= 1;
  for (const bad of [valid.subarray(0, -4), huge, crc])
    await assert.rejects(inspectImage(bad), { status: 400 });
  assert.deepEqual(await inspectImage(valid), {
    width: 16,
    height: 16,
    format: "jpeg",
  });
});

for (const [status, expectedCalls] of [
  [200, 2],
  [404, 3],
  [403, 2],
]) {
  test(
    "checking a large drawing after a reset respects receipt status " + status,
    async () => {
      const bytes = Buffer.alloc(120000, 190);
      const doc = {
        name: "North wall",
        expectedRevision: 2,
        image: bytes.toString("base64"),
      };
      const path = "/v1/projects/sample/documents";
      const sent = JSON.stringify(doc);
      const calls = [];
      const res = await fetchWithUploadRetry(
        path,
        {
          method: "POST",
          body: sent,
          headers: { "Content-Type": "application/json" },
        },
        doc,
        async (url, init) => {
          calls.push(url);
          if (calls.length === 1)
            throw Object.assign(new Error("Reset"), { code: "ECONNRESET" });
          if (calls.length === 2) {
            assert.equal(url, path + "/receipt");
            assert.ok(init.body.length < 1024);
            assert.deepEqual(JSON.parse(init.body), {
              name: doc.name,
              expectedRevision: 2,
              audience: "project",
              kind: "image",
              digest: createHash("sha256").update(bytes).digest("hex"),
            });
            return Response.json(
              status === 200 ? { id: "saved", revision: 3 } : {},
              { status },
            );
          }
          assert.equal(init.body, sent);
          assert.equal(url, path);
          return Response.json({ id: "saved", revision: 3 }, { status: 201 });
        },
      );
      assert.equal(calls.length, expectedCalls);
      assert.equal(res.status, status === 404 ? 201 : status);
    },
  );
}

test("a missing receipt on an opaque failure never causes a second write", async () => {
  const doc = {
    name: "Wall",
    expectedRevision: 0,
    pdf: Buffer.alloc(70000).toString("base64"),
  };
  const path = "/v1/projects/sample/documents";
  const calls = [];
  await assert.rejects(
    fetchWithUploadRetry(
      path,
      { method: "POST", body: JSON.stringify(doc) },
      doc,
      async (url) => {
        calls.push(url);
        if (url === path) throw new TypeError("Failed to fetch");
        return Response.json({}, { status: 404 });
      },
    ),
    /Failed to fetch/,
  );
  assert.deepEqual(calls, [path, path + "/receipt"]);
});

test("a binary PDF keeps the file and revision across a missing receipt while using JSON for the lookup", async () => {
  const { DocumentUpload } =
    await import("../packages/contracts/upload-retry.ts");
  const bytes = Buffer.alloc(80000, 17);
  const upload = new DocumentUpload("प्लान", 3, "pdf", new Blob([bytes]));
  const path = "/v1/projects/sample/documents";
  const seen = [];
  const res = await fetchWithUploadRetry(
    path,
    {
      method: "POST",
      body: upload.body,
      headers: {
        "Content-Type": "application/octet-stream",
        Authorization: "Fixture",
      },
    },
    upload,
    async (url, init) => {
      const headers = new Headers(init.headers);
      assert.equal(headers.get("Authorization"), "Fixture");
      if (url.endsWith("/receipt")) {
        assert.equal(headers.get("Content-Type"), "application/json");
        const proof = JSON.parse(init.body);
        assert.equal(proof.kind, "pdf");
        assert.equal(
          proof.digest,
          createHash("sha256").update(bytes).digest("hex"),
        );
        return Response.json({}, { status: 404 });
      }
      assert.equal(headers.get("Content-Type"), "application/octet-stream");
      const raw = Buffer.from(await init.body.arrayBuffer());
      seen.push(raw);
      assert.ok(raw.length <= bytes.length + 2049);
      assert.deepEqual(raw.subarray(raw.indexOf(10) + 1), bytes);
      if (seen.length === 1)
        throw Object.assign(Error("reset"), { code: "ECONNRESET" });
      return Response.json({ revision: 4 }, { status: 201 });
    },
  );
  assert.equal(res.status, 201);
  assert.equal(seen.length, 2);
  assert.deepEqual(seen[0], seen[1]);
});

test("PDFs keep their revision when document slots are busy", async (t) => {
  const { DocumentUpload } =
    await import("../packages/contracts/upload-retry.ts");
  for (const payload of [
    { name: "Plan", pdf: "original", expectedRevision: 0 },
    new DocumentUpload("Plan", 0, "pdf", new Blob(["original"])),
  ]) {
    const calls = [];
    const stub = t.mock.method(globalThis, "fetch", async (_, options) => {
      calls.push(options.body);
      return calls.length === 1 ? busy() : Response.json({ revision: 1 });
    });
    assert.deepEqual(await web(payload), { revision: 1 });
    assert.equal(calls.length, 2);
    assert.equal(calls[0], calls[1]);
    if (payload instanceof DocumentUpload) assert.equal(calls[0], payload.body);
    stub.mock.restore();
  }
});

test("The standalone load benchmark can import the upload contract with plain Node", async () => {
  const { spawnSync } = await import("node:child_process");
  const child = spawnSync(
    process.execPath,
    [
      "--input-type=module",
      "-e",
      "import {DocumentUpload} from './packages/contracts/upload-retry.ts';new DocumentUpload('Drawing',0,'pdf',new Blob(['file']))",
    ],
    { encoding: "utf8" },
  );
  assert.equal(child.status, 0, child.stderr);
});

test("simultaneous PDF inspections wait for isolated readers and release them after invalid input", async () => {
  const { pdfWorker } = await import("../apps/api/src/pdf-worker.ts");
  const { readFile } = await import("node:fs/promises");
  const valid = await readFile("tests/fixtures/coordination-sheets.pdf");
  const responses = await Promise.allSettled(
    [Buffer.from("%PDF-invalid"), valid, valid, valid, valid].map((bytes) =>
      pdfWorker(bytes),
    ),
  );
  assert.equal(responses[0].status, "rejected");
  assert.deepEqual(
    responses
      .slice(1)
      .map((r) =>
        r.status === "fulfilled" ? r.value.toString("ascii") : r.reason.message,
      ),
    ["2", "2", "2", "2"],
  );
});

test("PDF previews reserve two inspection slots atomically and later inspections cannot bypass them", async () => {
  const { ImageSlots } = await import("../apps/api/src/image-slots.ts");
  const slots = new ImageSlots(4, 10, 3000);
  await slots.acquire(2);
  await slots.acquire(1);
  const order = [];
  const preview = slots.acquire(2).then(() => order.push("preview"));
  const inspect = slots.acquire().then(() => order.push("inspect"));
  await new Promise((r) => setImmediate(r));
  assert.deepEqual(order, []);
  slots.release();
  await preview;
  assert.deepEqual(order, ["preview"]);
  slots.release(2);
  await inspect;
  slots.release(2);
  slots.release();
  assert.deepEqual(order, ["preview", "inspect"]);
});

test("an overlapping PDF burst shares one inspector per manager, project and audience only", async () => {
  const { readFile } = await import("node:fs/promises");
  const { pdfWorker } = await import("../apps/api/src/pdf-worker.ts");
  const valid = await readFile("tests/fixtures/coordination-sheets.pdf");
  const events = [];
  const { channel } = await import("node:diagnostics_channel");
  const spy = ({ process }) => events.push(process);
  const ch = channel("child_process");
  ch.subscribe(spy);
  try {
    const scopes = [
      ["a", "p", "project"],
      ["b", "p", "project"],
      ["a", "q", "project"],
      ["a", "p", "procurement"],
    ];
    const result = await Promise.allSettled(
      scopes.flatMap(([actor, project, audience]) =>
        [valid, Buffer.from("%PDF-invalid"), valid].map((bytes) =>
          pdfWorker(bytes, undefined, { actor, project, audience }),
        ),
      ),
    );
    const modes = events
      .filter((child) => child.spawnargs?.includes("RenderPdf"))
      .map((child) => child.spawnargs.at(-1));
    assert.equal(
      modes.length,
      4,
      "twelve documents in four isolated groups should only launch four JVMs",
    );
    assert.deepEqual(modes, Array(4).fill("inspect-stream"));
    for (let i = 0; i < result.length; i++) {
      const r = result[i];
      if (i % 3 === 1) {
        assert.equal(r.status, "rejected");
        assert.equal(r.reason.status, 400);
      } else {
        assert.equal(r.status, "fulfilled");
        assert.equal(r.value.toString(), "2");
      }
    }
  } finally {
    ch.unsubscribe(spy);
  }
});

test("a reader retires at 12 inputs and a later upload gets a fresh reader", async () => {
  const { readFile } = await import("node:fs/promises");
  const { pdfWorker } = await import("../apps/api/src/pdf-worker.ts");
  const valid = await readFile("tests/fixtures/coordination-sheets.pdf");
  const scope = { actor: "same", project: "same", audience: "project" };
  const children = [];
  const { channel } = await import("node:diagnostics_channel");
  const observe = ({ process }) => children.push(process);
  const ch = channel("child_process");
  ch.subscribe(observe);
  const readerCount = () =>
    children.filter((p) => p.spawnargs?.at(-1) === "inspect-stream").length;
  try {
    const inspect = () => pdfWorker(valid, undefined, scope);
    const results = await Promise.all(Array.from({ length: 13 }, inspect));
    assert.deepEqual(
      results.map((b) => b.toString()),
      Array(13).fill("2"),
    );
    assert.equal(readerCount(), 2);
    assert.equal((await inspect()).toString(), "2");
    assert.equal(readerCount(), 3);
  } finally {
    ch.unsubscribe(observe);
  }
});
