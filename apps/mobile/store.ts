import * as sql from "../../packages/sync/outbox";
import * as SQLite from "expo-sqlite";
import * as SecureStore from "expo-secure-store";
import * as Crypto from "expo-crypto";
import type {
  RequisitionDraft,
  ReceiptDraft,
} from "../../packages/contracts/views";

export type Draft = {
  operation: string;
  task_id: string;
  corrects?: string;
  work_date: string;
  quantity: string;
  notes: string;
  photo: string;
};
export type Saved = {
  project: string;
  task: string;
  state: "draft" | "queued" | "conflict";
  body: string;
  message: string;
};
let opening: Promise<SQLite.SQLiteDatabase> | undefined;
async function open() {
  let key = await SecureStore.getItemAsync("field-db-key");
  if (!key) {
    key = Array.from(await Crypto.getRandomBytesAsync(32), (n) =>
      n.toString(16).padStart(2, "0"),
    ).join("");
    await SecureStore.setItemAsync("field-db-key", key);
  }
  if (!/^[0-9a-f]{64}$/.test(key)) throw Error("Invalid device key.");
  const db = await SQLite.openDatabaseAsync("field.db");
  await db.execAsync("PRAGMA key = \"x'" + key + "'\";");
  if (!(await db.getFirstAsync("PRAGMA cipher_version")))
    throw Error("Install a native SQLCipher-enabled build.");
  await db.execAsync("PRAGMA journal_mode=WAL;" + sql.schema);
  return db;
}
const db = () => (opening ??= open());
export async function cache(owner: string, key: string, data: unknown) {
  await (
    await db()
  ).runAsync(
    "INSERT OR REPLACE INTO snapshots VALUES(?,?,?)",
    owner,
    key,
    JSON.stringify(data),
  );
}
export async function cached<T>(owner: string, key: string) {
  const r = await (
    await db()
  ).getFirstAsync<{ body: string }>(
    "SELECT body FROM snapshots WHERE owner=? AND key=?",
    owner,
    key,
  );
  return r ? (JSON.parse(r.body) as T) : null;
}
export async function save(owner: string, project: string, v: Draft) {
  return saveOutbox(owner, project, v.task_id, v);
}
export const measurementKey = "measurement";
export const requisitionKey = "requisition";
export const receiptKey = "goods-receipt";
export type WorkflowDraft = MeasurementDraft | RequisitionDraft | ReceiptDraft;
export type MeasurementDraft = {
  operation: string;
  report: string;
  revision: number;
  code: string;
  quantity: string;
  particulars: string;
};
export async function saveOutbox(
  owner: string,
  project: string,
  key: string,
  payload: Draft | WorkflowDraft,
) {
  await (
    await db()
  ).runAsync(sql.saveDraft, owner, project, key, JSON.stringify(payload));
}
export async function drafts(owner: string) {
  return (await db()).getAllAsync<Saved>(sql.listDrafts, owner);
}
export async function transition(
  owner: string,
  project: string,
  task: string,
  from: string,
  to: string,
  message = "",
) {
  await (
    await db()
  ).runAsync(sql.changeState, to, message, owner, project, task, from);
}
export async function delivered(owner: string, project: string, task: string) {
  await (await db()).runAsync(sql.acknowledge, owner, project, task);
}
export async function purge(owner: string, project?: string) {
  await db();
  const key = await SecureStore.getItemAsync("field-db-key");
  if (!key || !/^[0-9a-f]{64}$/.test(key))
    throw Error("Device key unavailable.");
  // Expo's exclusive transaction opens a fresh native connection. SQLCipher
  // needs the key on that connection before its first access to the schema.
  const c = await SQLite.openDatabaseAsync("field.db", {
    useNewConnection: true,
  });
  try {
    await c.execAsync("PRAGMA key = \"x'" + key + "'\";");
    await c.withTransactionAsync(async () => {
      if (project) {
        await c.runAsync(
          "DELETE FROM snapshots WHERE owner=? AND key IN (?,?,?,?)",
          owner,
          project,
          project + ":measurements",
          project + ":requisitions",
          project + ":receiving",
        );
        await c.runAsync(
          "DELETE FROM drafts WHERE owner=? AND project=?",
          owner,
          project,
        );
      } else {
        await c.runAsync("DELETE FROM snapshots WHERE owner=?", owner);
        await c.runAsync("DELETE FROM drafts WHERE owner=?", owner);
      }
    });
  } finally {
    await c.closeAsync();
  }
}
