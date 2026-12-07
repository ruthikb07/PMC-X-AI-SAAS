import test from "node:test";
import assert from "node:assert/strict";
import { createHash, randomUUID, randomBytes } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import { imageFixture } from "./image.mjs";
const base =
  "http://127.0.0.1:5001/demo-construction-os/us-central1/construction";
const storage = "http://127.0.0.1:9199/v0/b/demo-construction-os.appspot.com/o";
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
});
