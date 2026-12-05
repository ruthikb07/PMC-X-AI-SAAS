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
