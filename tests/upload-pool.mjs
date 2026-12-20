import assert from "node:assert/strict";
import { origin, request, user } from "./drawing-load-fixtures.mjs";
import { Client } from "pg";
import { setTimeout as pause } from "node:timers/promises";
import { imageFixture } from "./image.mjs";
// Run against an isolated, default-size local QA pool. Hold document locks
// externally so this regression does not depend on the speed of the disk.
const url = new URL(process.env.DATABASE_URL);
assert.equal(url.hostname, "127.0.0.1");
assert.match(process.env.QA_DATABASE_NAME, /^cos_pilot_[a-f0-9]{16}$/);
url.pathname = "/" + process.env.QA_DATABASE_NAME;
const controller = new Client({ connectionString: url.href });
const owner = await user();
const post = (path, body) => request(path, owner.token, body);
const co = await post("/v1/companies", { name: "Pool probe" });
const project = await post("/v1/companies/" + co.id + "/projects", {
  name: "Upload pool",
});
const base = "/v1/projects/" + project.id;
const names = Array.from({ length: 12 }, (_, i) => "Locked " + i);
const image = imageFixture("jpeg");
await controller.connect();
let uploads = [],
  dashboard;
let blocked = 0,
  earlyRead = false;
try {
  assert.equal(
    (await controller.query("select 1 from projects where id=$1", [project.id]))
      .rowCount,
    1,
  );
  await controller.query("BEGIN");
  for (const name of names)
    await controller.query(
      "select pg_advisory_xact_lock(hashtextextended($1::uuid::text || $2,1))",
      [project.id, name],
    );
  uploads = names.map((name) =>
    post(base + "/documents", { name, image, expectedRevision: 0 }),
  );
  void Promise.allSettled(uploads);
  for (let i = 0; i < 30; i++) {
    await pause(30);
    blocked = Number(
      (
        await controller.query(
          "select count(*) from pg_locks where locktype='advisory' and not granted and database=(select oid from pg_database where datname=current_database())",
        )
      ).rows[0].count,
    );
    if (blocked >= 4) break;
  }
  assert.ok(
    blocked >= 4,
    "Expected at least four uploads blocked on the test locks",
  );
  await pause(150);
  dashboard = request(base + "/control-tower", owner.token, undefined, 200);
  earlyRead = await Promise.race([
    dashboard.then(() => true),
    pause(750).then(() => false),
  ]);
  console.log(
    "Dashboard returned while 12 document writes were held:",
    earlyRead,
  );
} finally {
  await controller.query("ROLLBACK");
  await controller.end();
}
const docs = await Promise.all(uploads);
await dashboard;
assert.equal(new Set(docs.map((d) => d.id)).size, 12);
console.log("12 distinct uploads completed after locks released.");
assert.ok(earlyRead, "Uploads occupied all connections needed for live reads");
