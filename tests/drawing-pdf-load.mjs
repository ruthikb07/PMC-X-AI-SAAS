import assert from "node:assert/strict";
import { origin, request, user } from "./drawing-load-fixtures.mjs";
import { randomUUID } from "node:crypto";
import jpeg from "jpeg-js";
import {
  DocumentUpload,
  fetchWithUploadRetry,
} from "../packages/contracts/upload-retry.ts";

import { createRequire } from "node:module";
import { once } from "node:events";
const Pdf = createRequire(new URL("../apps/api/package.json", import.meta.url))(
  "pdfkit",
);
const width = 1920,
  height = 1490,
  data = Buffer.alloc(width * height * 4);
let state = 501;
for (let j = 0; j < data.length; j += 4) {
  state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
  data[j] = state >>> 24;
  data[j + 1] = state >>> 16;
  data[j + 2] = state >>> 8;
  data[j + 3] = 255;
}
const photo = jpeg.encode({ width, height, data }, 83).data;
const inputs = await Promise.all(
  Array.from({ length: 12 }, async (_, index) => {
    const doc = new Pdf({ size: "A4" }),
      chunks = [];
    doc.on("data", (buf) => chunks.push(buf));
    const done = once(doc, "end");
    doc.text("Field verification " + index);
    doc.image(photo, 50, 140, { width: 480 });
    doc.end();
    await done;
    const file = Buffer.concat(chunks);
    assert.ok(file.length > 4000000 && file.length <= 4500000);
    return file;
  }),
);
console.log(
  "Twelve PDFs with embedded site photos. Total bytes",
  inputs.reduce((a, b) => a + b.length, 0),
);
const owner = await user(),
  outsider = await user();
const post = (path, body) => request(path, owner.token, body);
const co = await post("/v1/companies", { name: "Document photos" });
const project = await post("/v1/companies/" + co.id + "/projects", {
  name: "PDF burst",
  operation: randomUUID(),
});
const base = "/v1/projects/" + project.id + "/documents";
const headers = { Origin: origin, Authorization: "Bearer " + owner.token };
const results = await Promise.all(
  inputs.map(async (file, index) => {
    const upload = new DocumentUpload(
      "Drawing " + index,
      0,
      "pdf",
      new Blob([file]),
    );
    const start = performance.now(),
      codes = [];
    const res = await fetchWithUploadRetry(
      origin + base,
      {
        method: "POST",
        headers: { ...headers, "content-type": upload.body.type },
        body: upload.body,
      },
      upload,
      async (...args) => {
        const response = await fetch(...args);
        codes.push(response.status);
        return response;
      },
    );
    const ms = Math.round(performance.now() - start);
    if (res.status !== 201)
      return { codes, ms, err: (await res.json()).message };
    const { id, revision } = await res.json();
    assert.equal(revision, 1);
    const url = origin + base + "/" + id + "/1";
    const r = await fetch(url, { headers });
    assert.equal(r.status, 200);
    assert.ok(Buffer.from(await r.arrayBuffer()).equals(file));
    const denied = await fetch(url, {
      headers: { ...headers, Authorization: "Bearer " + outsider.token },
    });
    assert.ok([403, 404].includes(denied.status));
    return { codes, ms, ok: true };
  }),
);
console.log(results);
console.log(
  "Complete",
  results.filter((r) => r.ok).length,
  "p95",
  Math.max(...results.map((r) => r.ms)),
);
assert.ok(
  results.every((r) => r.ok),
  "Each concurrent PDF must be delivered unchanged and denied to an outsider",
);
assert.ok(
  results.every((r) => r.ms < 1200),
  "PDF p95 below 1200 ms",
);
