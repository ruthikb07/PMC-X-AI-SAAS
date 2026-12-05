import { spawnSync } from "node:child_process";
import { Pool } from "pg";
import { createHash, randomUUID } from "node:crypto";
import { cp, mkdir, readFile, access } from "node:fs/promises";
import { resolve, join } from "node:path";
import assert from "node:assert/strict";
// Dedicated Windows development cluster only. Stop this project's API first.
const source = resolve(".local/postgres"),
  evidence = resolve(".local/evidence");
const url = new URL(process.env.DATABASE_URL);
assert.equal(url.hostname, "127.0.0.1");
assert.equal(url.port, "55438");
assert.equal(url.pathname, "/postgres");
if (process.env.S3_BUCKET || process.env.EVIDENCE_DIR)
  throw Error("This drill covers the default local evidence directory.");
for (const port of [process.env.API_PORT ?? 4210, 5001]) {
  let listening = false;
  try {
    await fetch("http://127.0.0.1:" + port + "/", {
      signal: AbortSignal.timeout(1500),
    });
    listening = true;
  } catch (e) {
    if (e.cause?.code !== "ECONNREFUSED") throw e;
  }
  if (listening)
    throw Error(
      "Stop the standalone API and Firebase Functions before taking a cold backup.",
    );
}
const ctl = resolve(
  "node_modules/@embedded-postgres/windows-x64/native/bin/pg_ctl.exe",
);
function run(dir, ...args) {
  const r = spawnSync(ctl, ["-D", dir, "-w", ...args], {
    windowsHide: true,
    stdio: "inherit",
  });
  if (r.error || r.status !== 0)
    throw Error("pg_ctl failed. See PostgreSQL log.");
}
const start = (dir, port) =>
  run(
    dir,
    "-l",
    join(dir, "recovery-run.log"),
    "-o",
    "-h 127.0.0.1 -p " + port,
    "start",
  );
async function snapshot(connection, files) {
  const pool = new Pool({ connectionString: connection.href });
  try {
    const dir = (await pool.query("SHOW data_directory")).rows[0]
      .data_directory;
    // Let PostgreSQL quote identifiers. This also includes identity tables,
    // invitation state, relationships and future public-schema migrations.
    const tables = (
      await pool.query(
        "SELECT tablename, format('%I.%I',schemaname,tablename) AS qualified FROM pg_catalog.pg_tables WHERE schemaname='public' ORDER BY tablename",
      )
    ).rows;
    const digests = {};
    for (const table of tables) {
      // Reduce sensitive records to fixed-length hashes inside PostgreSQL.
      const records = (
        await pool.query(
          "SELECT encode(sha256(convert_to(to_jsonb(t)::text,'UTF8')), 'hex') AS hash FROM " +
            table.qualified +
            " t ORDER BY 1",
        )
      ).rows;
      digests[table.tablename] = {
        count: records.length,
        sha256: createHash("sha256")
          .update(records.map((r) => r.hash).join("\n"))
          .digest("hex"),
      };
    }
    const refs = (
      await pool.query(
        "SELECT photo_key AS key,photo_hash AS hash FROM reports UNION SELECT object_key,digest FROM document_revisions",
      )
    ).rows;
    for (const r of refs) {
      assert.equal(
        createHash("sha256")
          .update(await readFile(join(files, r.key)))
          .digest("hex"),
        r.hash,
      );
    }
    const valuations = digests.contractor_reversal_reviews
      ? (
          await pool.query(`SELECT b.project_id,b.order_id,
      sum(b.current_gross)::text gross FROM contractor_bills b JOIN effective_contractor_bill_reviews v
      ON (v.project_id,v.bill_id)=(b.project_id,b.id) GROUP BY b.project_id,b.order_id ORDER BY b.project_id,b.order_id`)
        ).rows
      : [];
    const offers = digests.supplier_offers
      ? (
          await pool.query(`SELECT o.id,o.currency,
      (sum(l.amount)+o.tax+o.freight)::text total,r.digest evidence_digest
      FROM supplier_offers o JOIN supplier_offer_lines l ON (l.project_id,l.offer_id)=(o.project_id,o.id)
      JOIN document_revisions r ON (r.project_id,r.document_id,r.revision)=(o.project_id,o.document_id,o.document_revision)
      GROUP BY o.id,r.digest ORDER BY o.id`)
        ).rows
      : [];
    return { dir, digests, objects: refs.length, valuations, offers };
  } finally {
    await pool.end();
  }
}
const before = await snapshot(url, evidence);
assert.equal(resolve(before.dir).toLowerCase(), source.toLowerCase());
const destination = resolve(".local/backups", randomUUID()),
  copy = join(destination, "cluster"),
  objects = join(destination, "evidence");
await mkdir(destination, { recursive: true });
run(source, "stop", "-m", "fast");
try {
  await cp(source, copy, { recursive: true, errorOnExist: true, force: false });
  try {
    await access(evidence);
    await cp(evidence, objects, { recursive: true });
  } catch (e) {
    if (e.code !== "ENOENT" || before.objects) throw e;
    await mkdir(objects);
  }
} finally {
  start(source, "55438");
}
const restored = join(destination, "restore-drill");
await cp(copy, restored, { recursive: true });
start(restored, "55439");
try {
  const testUrl = new URL(url);
  testUrl.port = "55439";
  const after = await snapshot(testUrl, objects);
  assert.equal(resolve(after.dir).toLowerCase(), restored.toLowerCase());
  assert.deepEqual(after.digests, before.digests);
  assert.equal(after.objects, before.objects);
  assert.deepEqual(after.valuations, before.valuations);
  assert.deepEqual(after.offers, before.offers);
  console.log(
    JSON.stringify({
      backup: destination,
      verifiedTables: Object.keys(after.digests).length,
      verifiedObjects: after.objects,
      verifiedSupplierOfferRevisions: after.offers.length,
      reports: after.digests.reports.count,
      decisions: after.digests.reviews.count,
      events: after.digests.audit.count,
      contractorBills: after.digests.contractor_bills?.count ?? 0,
      reversalDecisions: after.digests.contractor_reversal_reviews?.count ?? 0,
      ordersWithEffectiveValuations: after.valuations.length,
    }),
  );
} finally {
  run(restored, "stop", "-m", "fast");
}
