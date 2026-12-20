import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { runInNewContext } from "node:vm";
import ts from "typescript";

const app = readFileSync("apps/mobile/App.tsx", "utf8");
const section = (start, end) =>
  app.slice(app.indexOf(start), app.indexOf(end, app.indexOf(start)));
const workflow =
  section("  async function clear(", "  async function select(") +
  section("  async function sync(ss:", "  useEffect(");

for (const status of [403, 404])
  test(
    "Losing a project during sync keeps the other site's drafts and photos (" +
      status +
      ")",
    async () => {
      const ss = { owner: "sam", token: "secret" },
        storage = new Map([["field-session", "sam"]]);
      const rows = [
        {
          project: "west",
          task: "site:work-logs:1",
          state: "queued",
          body: "denied",
        },
        {
          project: "east",
          task: "capture",
          state: "queued",
          body: "unchanged photo",
        },
        { project: "east", task: "note", state: "draft", body: "notes" },
      ];
      const current = { current: ss };
      const scope = {
        current,
        valid: (s) => s === current.current,
        serviceUnavailable: "offline",
        syncing: { current: false },
        pendingSync: { current: null },
        writes: { current: Promise.resolve() },
        draftSeq: { current: 0 },
        selected: { current: "east" },
        handleFactorRequest: async () => false,
        configureBackgroundDelivery: async () => false,
        SecureStore: {
          setItemAsync: async (k, v) => storage.set(k, v),
          getItemAsync: async (k) => storage.get(k),
          deleteItemAsync: async (k) => storage.delete(k),
        },
        store: {
          drafts: async () => rows,
          snagPrefix: "snag:",
          purge: async (owner, project) => {
            assert.equal(owner, "sam");
            for (let i = rows.length - 1; i >= 0; i--)
              if (!project || rows[i].project === project) rows.splice(i, 1);
          },
        },
        sendQueuedRow: async () => {
          throw Object.assign(Error("denied"), { status });
        },
        api: async (url) => {
          assert.equal(url, "/v1/projects/west");
          throw Object.assign(Error("revoked"), { status });
        },
      };
      for (const [key] of workflow.matchAll(/\bset[A-Z]\w*(?=\()/g))
        scope[key] = () => {};
      runInNewContext(
        ts.transpileModule(workflow, {
          compilerOptions: { target: ts.ScriptTarget.ES2022 },
        }).outputText,
        scope,
      );
      await assert.rejects(scope.sync(ss), /access changed/i);
      assert.deepEqual(
        rows.map((r) => r.body),
        ["unchanged photo", "notes"],
      );
      assert.equal(storage.has("field-session"), false);
      assert.equal(storage.get("field-owner"), "sam");
      assert.equal(storage.has("field-pending-cleanup"), false);
    },
  );

// Exercise the production SQL with a real file, including a failure between
// deletes. The driver adapter stands in for Expo and the device key service.
test("a failed permission cleanup rolls back, then restarts safely without deleting a second account or site", async () => {
  const { DatabaseSync } = await import("node:sqlite");
  const { mkdtempSync, rmSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const dir = mkdtempSync(join(tmpdir(), "cos-cleanup-"));
  const file = join(dir, "local.db");
  const db = new DatabaseSync(file);
  try {
    db.exec(
      "CREATE TABLE snapshots(owner TEXT,key TEXT,body TEXT);CREATE TABLE drafts(owner TEXT,project TEXT,body TEXT);",
    );
    for (const owner of ["sam", "manager"]) {
      for (const key of ["workspace", "west", "west:daily", "western:daily"])
        db.prepare("INSERT INTO snapshots VALUES(?,?,?)").run(
          owner,
          key,
          "old",
        );
      for (const project of ["west", "western"])
        db.prepare("INSERT INTO drafts VALUES(?,?,?)").run(
          owner,
          project,
          project + " photo",
        );
    }
    const values = new Map([
      [
        "field-pending-cleanup",
        JSON.stringify({ owner: "sam", projects: ["west"] }),
      ],
      ["field-session", "old"],
      ["field-db-key", "a".repeat(64)],
    ]);
    let interrupt = true;
    const source = readFileSync("apps/mobile/store.ts", "utf8");
    const service = source
      .slice(source.indexOf("export async function purge("))
      .split("\nexport ")[0]
      .replace("export async", "async");
    const sql = await import("../packages/sync/outbox.ts");
    const start = async () => {
      const scope = {
        db: async () => {},
        sql,
        configureBackgroundDelivery: async () => false,
        SecureStore: {
          setItemAsync: async (k, v) => values.set(k, v),
          getItemAsync: async (k) => values.get(k),
          deleteItemAsync: async (k) => values.delete(k),
        },
        SQLite: {
          openDatabaseAsync: async () => {
            const c = new DatabaseSync(file);
            return {
              execAsync: async (query) => {
                assert.match(query, /^PRAGMA key/);
              },
              withTransactionAsync: async (work) => {
                c.exec("BEGIN");
                try {
                  await work();
                  c.exec("COMMIT");
                } catch (e) {
                  c.exec("ROLLBACK");
                  throw e;
                }
              },
              runAsync: async (query, ...args) => {
                if (interrupt && query.includes("DELETE FROM drafts"))
                  throw Error("disk interrupted");
                c.prepare(query).run(...args);
              },
              closeAsync: async () => c.close(),
            };
          },
        },
      };
      const cleanup = section(
        "  async function finishCleanup(",
        "  async function select(",
      );
      runInNewContext(
        ts.transpileModule(service + "\n const store={purge};\n" + cleanup, {
          compilerOptions: { target: ts.ScriptTarget.ES2022 },
        }).outputText,
        scope,
      );
      await scope.finishCleanup();
    };
    await assert.rejects(start(), /disk interrupted/);
    assert.ok(values.has("field-pending-cleanup"));
    assert.equal(db.prepare("SELECT count(*) n FROM snapshots").get().n, 8);
    assert.equal(db.prepare("SELECT count(*) n FROM drafts").get().n, 4);
    interrupt = false;
    await start();
    assert.equal(values.has("field-session"), false);
    assert.equal(values.has("field-pending-cleanup"), false);
    assert.deepEqual(
      db
        .prepare("SELECT key FROM snapshots WHERE owner='sam'")
        .all()
        .map((x) => x.key),
      ["western:daily"],
    );
    assert.deepEqual(
      db
        .prepare("SELECT body FROM drafts WHERE owner='sam'")
        .all()
        .map((x) => x.body),
      ["western photo"],
    );
    assert.equal(
      db.prepare("SELECT count(*) n FROM snapshots WHERE owner='manager'").get()
        .n,
      4,
    );
    assert.equal(
      db.prepare("SELECT count(*) n FROM drafts WHERE owner='manager'").get().n,
      2,
    );
  } finally {
    db.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
