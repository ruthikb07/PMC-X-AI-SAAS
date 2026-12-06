import { test } from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as sql from "../packages/sync/outbox.ts";
test("on-disk SQLite queue preserves an interrupted report and freezes its payload until reviewed", async () => {
  const dir = await mkdtemp(join(tmpdir(), "construction-os-outbox-"));
  const file = join(dir, "test.db");
  let db = new DatabaseSync(file);
  try {
    db.exec(sql.schema);
    const body = JSON.stringify({
      operation: "stable-operation",
      notes: "First bay",
      photo: "fixture",
    });
    db.prepare(sql.saveDraft).run("alice", "site", "task", body);
    db.close();
    db = new DatabaseSync(file);
    assert.equal(db.prepare(sql.listDrafts).all("alice")[0].body, body);
    assert.equal(db.prepare(sql.listDrafts).all("bob").length, 0);
    db.prepare(sql.changeState).run(
      "queued",
      "",
      "alice",
      "site",
      "task",
      "draft",
    );
    db.prepare(sql.saveDraft).run("alice", "site", "task", "changed");
    db.close();
    db = new DatabaseSync(file);
    assert.equal(db.prepare(sql.listDrafts).all("alice")[0].body, body);
    db.prepare(sql.changeState).run(
      "conflict",
      "Review newer version",
      "alice",
      "site",
      "task",
      "queued",
    );
    db.prepare(sql.acknowledge).run("alice", "site", "task");
    assert.equal(db.prepare(sql.listDrafts).all("alice")[0].state, "conflict");
    db.prepare(sql.changeState).run(
      "draft",
      "",
      "alice",
      "site",
      "task",
      "conflict",
    );
    db.prepare(sql.saveDraft).run("alice", "site", "task", "reconciled");
    db.prepare(sql.changeState).run(
      "queued",
      "",
      "alice",
      "site",
      "task",
      "draft",
    );
    db.prepare(sql.acknowledge).run("alice", "site", "task");
    assert.equal(db.prepare(sql.listDrafts).all("alice").length, 0);
  } finally {
    db.close();
    await rm(dir, { recursive: true, force: true });
  }
});

test("crew-day conflicts survive acknowledgment and project cache removal respects the account and project boundary", () => {
  const db = new DatabaseSync(":memory:");
  try {
    db.exec(sql.schema);
    const put = db.prepare(sql.saveDraft),
      change = db.prepare(sql.changeState),
      drop = db.prepare(sql.discardReviewedEdit);
    const task = "attendance:2026-12-06:W-17";
    const body = JSON.stringify({
      operation: "first",
      worker: "W-17",
      day: "2026-12-06",
      minutes: 455,
    });
    put.run("engineer", "west", task, body);
    change.run("queued", "", "engineer", "west", task, "draft");
    drop.run("engineer", "west", task, "first", "conflict");
    assert.equal(db.prepare(sql.listDrafts).get("engineer")?.state, "queued");
    change.run(
      "conflict",
      "manager corrected day",
      "engineer",
      "west",
      task,
      "queued",
    );
    db.prepare(sql.acknowledge).run("engineer", "west", task);
    drop.run("engineer", "west", task, "stale-operation", "conflict");
    assert.equal(db.prepare(sql.listDrafts).get("engineer")?.body, body);
    drop.run("engineer", "west", task, "first", "conflict");
    assert.equal(db.prepare(sql.listDrafts).all("engineer").length, 0);
    put.run("engineer", "west", task, body);
    drop.run("engineer", "west", task, "first", "conflict");
    assert.equal(db.prepare(sql.listDrafts).get("engineer")?.state, "draft");
    drop.run("engineer", "west", task, "first", "draft");
    assert.equal(db.prepare(sql.listDrafts).all("engineer").length, 0);
    for (const owner of ["engineer", "manager"]) {
      for (const key of [
        "west",
        "west:attendance:2026-12-05",
        "west:attendance:2026-12-06",
        "west:receiving",
        "western:attendance:2026-12-06",
        "workspace",
      ]) {
        db.prepare("INSERT INTO snapshots VALUES (?,?,?)").run(
          owner,
          key,
          "{}",
        );
      }
    }
    db.prepare(sql.purgeProjectSnapshots).run("engineer", "west", "west:");
    assert.deepEqual(
      db
        .prepare(
          "SELECT key FROM snapshots WHERE owner='engineer' ORDER BY key",
        )
        .all()
        .map((r) => r.key),
      ["western:attendance:2026-12-06", "workspace"],
    );
    assert.equal(
      db.prepare("SELECT count(*) n FROM snapshots WHERE owner='manager'").get()
        ?.n,
      6,
    );
  } finally {
    db.close();
  }
});
