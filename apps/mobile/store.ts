import * as sql from "../../packages/sync/outbox";
import * as SQLite from "expo-sqlite";
import * as SecureStore from "expo-secure-store";
import * as Crypto from "expo-crypto";
import type { AttendanceDraft } from "../../packages/contracts/attendance";
import type { InspectionDraft } from "./inspection-draft";
import type { DefectDraft } from "./Defects";
import type { SnagRepairDraft } from "./snag-repair";
import type { SafetyDraft } from "./safety-draft";
import type { IncidentDraft } from "./incident-draft";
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
export const attendancePrefix = "attendance:";
export const inspectionPrefix = "inspection:";
export const defectPrefix = "defect:";
export const snagPrefix = "snag-repair:";
export const safetyPrefix = "safety-observation:";
export const incidentPrefix = "safety-incident:";
export const sitePrefix = "site:";
export type SiteEntry = Record<string, unknown> & { operation: string };
export type SitePath = "work-logs" | "issues";
export async function writeSiteEntry(
  owner: string,
  project: string,
  path: SitePath,
  body: SiteEntry,
  state: "draft" | "queued",
  replaces?: Saved,
) {
  const database = await db();
  const key = sitePrefix + path + ":" + body.operation;
  if (replaces && replaces.project !== project)
    throw Error("Project changed. Open this project again.");
  const result = replaces
    ? await database.runAsync(
        sql.replaceSiteEntry,
        key,
        JSON.stringify(body),
        state,
        owner,
        project,
        replaces.task,
        replaces.body,
        replaces.state,
        sitePrefix + path + ":%",
      )
    : await database.runAsync(
        "INSERT INTO drafts VALUES(?,?,?,?,?,'')",
        owner,
        project,
        key,
        state,
        JSON.stringify(body),
      );
  if (result.changes !== 1)
    throw Error("The saved entry changed. Check Today and try again.");
}
export async function deleteSiteEntry(
  owner: string,
  project: string,
  row: Saved,
) {
  if (row.project !== project || row.state !== "draft")
    throw Error("Only an unfinished draft can be deleted.");
  const result = await (
    await db()
  ).runAsync(sql.deleteSiteDraft, owner, project, row.task, row.body);
  if (result.changes !== 1)
    throw Error("The saved entry changed. Check Today and try again.");
}
export function queuedWorkflow(key: string) {
  if (key.startsWith(sitePrefix + "issues:"))
    return { path: "/execution/issues", label: "Field issue" };
  if (key.startsWith(sitePrefix + "work-logs:"))
    return { path: "/execution/work-logs", label: "Daily work log" };
  if (key.startsWith(incidentPrefix))
    return { path: "/safety-incidents", label: "Incident report" };
  if (key.startsWith(safetyPrefix))
    return { path: "/safety-observations", label: "Safety observation" };
  if (key.startsWith(snagPrefix))
    return {
      path: "/snag-lists/items/" + key.slice(snagPrefix.length) + "/events",
      label: "Snag repair",
    };
  if (key.startsWith(defectPrefix))
    return { path: "/defects", label: "Defect" };
  if (key.startsWith(inspectionPrefix))
    return { path: "/inspections", label: "Inspection" };
  if (key.startsWith(attendancePrefix))
    return { path: "/attendance", label: "Attendance" };
  if (key === receiptKey) return { path: "/receiving", label: "Goods receipt" };
  if (key === measurementKey)
    return { path: "/measurements", label: "Measurement" };
  if (key === requisitionKey)
    return { path: "/requisitions", label: "Requisition" };
  return { path: "/reports", label: "Report" };
}
export function attendanceKey(day: string, worker: string) {
  return attendancePrefix + day + ":" + worker;
}
export type WorkflowDraft =
  | MeasurementDraft
  | RequisitionDraft
  | ReceiptDraft
  | AttendanceDraft
  | InspectionDraft
  | DefectDraft
  | SafetyDraft
  | IncidentDraft
  | SnagRepairDraft;
export async function discardObservation(
  owner: string,
  project: string,
  task: string,
  operation: string,
  reviewed: Saved,
) {
  if (
    reviewed.project !== project ||
    reviewed.task !== task ||
    reviewed.state === "queued"
  )
    throw Error("Choose the original draft or conflict to discard.");
  const result = await (
    await db()
  ).runAsync(
    sql.discardReviewedEdit,
    owner,
    project,
    task,
    operation,
    reviewed.state,
    reviewed.body,
  );
  if (result.changes !== 1)
    throw Error("The local entry changed. Refresh to see its current status.");
}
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
  const result = await (
    await db()
  ).runAsync(sql.saveDraft, owner, project, key, JSON.stringify(payload));
  if (result.changes !== 1)
    throw Error(
      "This entry is no longer editable. Check Today before retrying.",
    );
}
export async function drafts(owner: string) {
  return (await db()).getAllAsync<Saved>(sql.listDrafts, owner);
}
export async function nextQueued(owner: string, project: string, task: string) {
  return (await db()).getFirstAsync<Saved>(
    sql.nextQueued,
    owner,
    project,
    task,
  );
}
export async function queueReport(
  owner: string,
  project: string,
  draft: Draft,
) {
  const result = await (
    await db()
  ).runAsync(
    sql.queueReport,
    owner,
    project,
    draft.task_id,
    JSON.stringify(draft),
  );
  if (result.changes !== 1)
    throw Error("The saved report changed. Open it again from Today.");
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
export async function reopenConflict(
  owner: string,
  project: string,
  row: Saved,
) {
  if (row.state !== "conflict" || row.project !== project)
    throw Error("Choose the project that owns this entry.");
  const next = { ...JSON.parse(row.body), operation: Crypto.randomUUID() };
  const result = await (
    await db()
  ).runAsync(
    sql.reopenConflict,
    JSON.stringify(next),
    owner,
    project,
    row.task,
    row.body,
  );
  if (result.changes !== 1)
    throw Error("This entry changed. Check Today and try again.");
}
export async function delivered(owner: string, row: Saved) {
  const connection = await db();
  const result = await connection.runAsync(
    sql.acknowledge,
    owner,
    row.project,
    row.task,
    row.body,
  );
  return result.changes > 0;
}
export async function markQueuedConflict(
  owner: string,
  row: Saved,
  message: string,
) {
  await (
    await db()
  ).runAsync(sql.rejectQueued, message, owner, row.project, row.task, row.body);
}
// Older MFA-locked installations can have drafts without a saved session or owner marker.
export async function otherOwners(owner: string) {
  const rows = await (
    await db()
  ).getAllAsync<{ owner: string }>(
    "SELECT owner FROM snapshots WHERE owner <> ? UNION SELECT owner FROM drafts WHERE owner <> ?",
    owner,
    owner,
  );
  return rows.map((row) => row.owner);
}
export async function purge(
  owner: string,
  project?: string,
  forgetWorkspace = false,
) {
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
        if (forgetWorkspace)
          await c.runAsync(
            "DELETE FROM snapshots WHERE owner=? AND key='workspace'",
            owner,
          );
        await c.runAsync(
          sql.purgeProjectSnapshots,
          owner,
          project,
          project + ":",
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
