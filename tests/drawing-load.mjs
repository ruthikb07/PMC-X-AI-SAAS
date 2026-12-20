import assert from "node:assert/strict";
import { origin, request, user } from "./drawing-load-fixtures.mjs";
import jpeg from "jpeg-js";
import {
  DocumentUpload,
  fetchWithUploadRetry,
} from "../packages/contracts/upload-retry.ts";
import { createHash } from "node:crypto";
const genStart = performance.now();
const images = [];
const digest = (bytes) => createHash("sha256").update(bytes).digest("hex");
let state = 501;
const width = 1920,
  height = 1490,
  data = Buffer.alloc(width * height * 4);
for (let i = 0; i < 12; i++) {
  for (let j = 0; j < data.length; j += 4) {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    data[j] = state >>> 24;
    data[j + 1] = state >>> 16;
    data[j + 2] = state >>> 8;
    data[j + 3] = 255;
  }
  const bytes = jpeg.encode({ width, height, data }, 83).data;
  assert.ok(bytes.length > 1000000 && bytes.length < 4500000);
  images.push({
    name: "Progress " + i,
    hash: digest(bytes),
    size: bytes.length,
    image: new Blob([bytes]),
  });
}
console.log("Created 12 local images before starting network requests.");
const owner = await user(),
  outsider = await user();
const post = (path, body) => request(path, owner.token, body);
const co = await post("/v1/companies", { name: "Synthetic photo QA" });
const project = await post("/v1/companies/" + co.id + "/projects", {
  name: "Studio QA",
});
const base = "/v1/projects/" + project.id + "/documents";
console.log("Fixture generation ms", Math.round(performance.now() - genStart));
const headers = {
  Origin: origin,
  Authorization: "Bearer " + owner.token,
  "content-type": "application/json",
};
import { Worker } from "node:worker_threads";
import { once } from "node:events";
const worker = new Worker(
  new URL("./drawing-load-reads.mjs", import.meta.url),
  { workerData: { origin, project: project.id, headers }, execArgv: [] },
);
assert.deepEqual(await once(worker, "message"), ["ready"]);
const reads = once(worker, "message");
let wire = 0;
const starts = performance.now();
const results = await Promise.all(
  images.map(async ({ name, image, hash, size }) => {
    const body = new DocumentUpload(name, 0, "image", image);
    const s = performance.now();
    const codes = [];
    let receipt;
    const response = await fetchWithUploadRetry(
      origin + base,
      {
        method: "POST",
        headers: { ...headers, "content-type": body.body.type },
        body: body.body,
      },
      body,
      async (...args) => {
        if (codes.length) {
          assert.equal(args[0], origin + base + "/receipt");
          assert.ok(args[1].body.length < 1024);
        }
        wire +=
          args[1].body.byteLength ??
          args[1].body.size ??
          Buffer.byteLength(args[1].body);
        const r = await fetch(...args).catch((error) => {
          console.error(name, error.cause?.code);
          throw error;
        });
        codes.push(r.status);
        if (codes.length === 1) {
          assert.equal(r.status, 201);
          receipt = await r.json();
          throw new TypeError("simulated lost reply after successful insert", {
            cause: { code: "ECONNRESET" },
          });
        }
        return r;
      },
    );
    const ms = Math.round(performance.now() - s);
    if (response.status !== 200)
      return { name, codes, ms, err: response.status };
    const { id, revision } = await response.json();
    assert.equal(revision, 1);
    assert.deepEqual({ id, revision }, receipt);
    assert.deepEqual(codes, [201, 200]);
    const url = origin + base + "/" + id + "/1";
    const download = await fetch(url, { headers });
    assert.equal(download.status, 200);
    assert.equal(digest(Buffer.from(await download.arrayBuffer())), hash);
    const denied = await fetch(url, {
      headers: { Authorization: "Bearer " + outsider.token, Origin: origin },
    });
    assert.ok([403, 404].includes(denied.status));
    return { name, size, codes, ms, id };
  }),
);
for (const { id, ...line } of results) console.log(JSON.stringify(line));
console.log(
  "1920x1490 images, total bytes",
  images.reduce((x, y) => x + y.size, 0),
  "verified downloads + denial",
  results.filter((x) => x.id).length,
  "wall",
  Math.round(performance.now() - starts),
);
assert.ok(results.every((x) => x.id));
assert.equal(new Set(results.map((x) => x.id)).size, 12);

// With 12 samples, nearest-rank p95 is the slowest request.
const p95 = Math.max(...results.map((i) => i.ms));
console.log(
  "12 forced post-commit resets, 12 file POSTs + 12 metadata checks under 1KB, same receipts, p95 including retries",
  p95,
  "ms",
);

const [load] = await reads;
console.log(
  "200 dashboard reads at 50/s",
  load,
  "upload wire body bytes",
  wire,
);
assert.equal(load.errors, 0);
assert.ok(p95 < 1200, "Target below 1,200 ms with every initial response lost");

assert.equal(load.reads, 200);
assert.ok(
  load.p95 < 300,
  "Dashboard p95 must remain below 300 ms during upload recovery",
);
