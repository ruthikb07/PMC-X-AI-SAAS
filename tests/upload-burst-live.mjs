import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { imageFixture } from "./image.mjs";
import { request } from "../apps/web/app/lib/api-client.ts";

test("twelve simultaneous document submissions persist as exactly twelve first revisions", async (t) => {
  const origin = process.env.WEB_TEST_ORIGIN,
    server = process.env.COS_TEST_API;
  for (const url of [origin, server])
    assert.match(url, /^http:\/\/127\.0\.0\.1:\d+$/);
  const send = globalThis.fetch;
  const signup = await send(server + "/api/auth/sign-up/email", {
    method: "POST",
    headers: { Origin: origin, "Content-Type": "application/json" },
    body: JSON.stringify({
      name: "Upload QA",
      email: randomUUID() + "@example.test",
      password: randomUUID(),
    }),
  });
  assert.equal(signup.status, 200);
  const token = signup.headers.get("set-auth-token");
  assert.ok(token);
  const statuses = {};
  const payloads = new Set();
  t.mock.method(globalThis, "fetch", async (path, init) => {
    assert.match(path, /^\/v1\//);
    const result = await send(server + path, {
      ...init,
      headers: {
        ...init.headers,
        Origin: origin,
        Authorization: "Bearer " + token,
      },
    });
    if (path.endsWith("/documents") && init.method === "POST") {
      payloads.add(init.body);
      statuses[result.status] = (statuses[result.status] ?? 0) + 1;
    }
    return result;
  });
  const co = await request("/v1/companies", { name: "Site Upload QA" });
  const project = await request("/v1/companies/" + co.id + "/projects", {
    name: "Twelve uploads",
  });
  const path = "/v1/projects/" + project.id + "/documents";
  const batch = Array.from({ length: 12 }, (_, i) => ({
    name: "Photo " + i,
    image: imageFixture("jpeg", 100 + i),
    expectedRevision: 0,
  }));
  const responses = await Promise.allSettled(
    batch.map((item) => request(path, item)),
  );
  const rows = await request(path + "?includePdf=true");
  console.log(
    "Server responses",
    statuses,
    "distinct payloads",
    payloads.size,
    "stored documents",
    rows.length,
  );
  assert.equal(responses.filter((r) => r.status === "fulfilled").length, 12);
  assert.equal(payloads.size, 12);
  assert.equal(rows.length, 12);
  assert.deepEqual(
    rows.map((r) => r.name).sort(),
    batch.map((r) => r.name).sort(),
  );
  assert.ok(rows.every((row) => row.revision === 1));
});
