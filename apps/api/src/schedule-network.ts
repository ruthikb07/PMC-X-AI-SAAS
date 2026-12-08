import { createHash } from "node:crypto";
import type { PoolClient } from "pg";
import { z } from "zod";
import { calculateNetwork } from "../../../packages/contracts/critical-path.ts";
export const code = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z0-9][A-Z0-9._-]{0,39}$/);
export const dependencyLink = z.strictObject({
  code,
  type: z.enum(["FS", "SS", "FF", "SF"]),
  lag: z.int().min(-365).max(365),
});
export const update = z.strictObject({
  operation: z.uuid(),
  expectedRevision: z.int().min(0).max(2147483646),
  code,
  name: z.string().trim().min(1).max(140),
  task: z.uuid().nullable(),
  calendar: code,
  calendarRevision: z.int().positive(),
  earliestStart: z.iso.date().refine((d) => d >= "0001-01-01"),
  duration: z.int().min(0).max(36500),
  predecessors: z
    .array(code)
    .max(200)
    .refine(
      (v) => new Set(v).size === v.length,
      "Predecessors must be distinct.",
    ),
  dependencyLinks: z
    .array(dependencyLink)
    .max(200)
    .refine(
      (v) => new Set(v.map((l) => l.code + ":" + l.type)).size === v.length,
      "Duplicate predecessor dependency relationship.",
    )
    .optional(),
  reason: z.string().trim().min(1).max(600),
});
export async function snapshot(db: PoolClient, p: string) {
  const activities = (
    await db.query(
      `SELECT a.code,a.name,a.revision,a.task_id,t.name task,a.calendar_code,a.calendar_revision,a.earliest_start::text,a.duration,a.predecessors,a.dependency_links,a.reason,u.name author
 FROM current_activities a JOIN "user" u ON u.id=a.actor LEFT JOIN tasks t ON t.id=a.task_id WHERE a.project_id=$1 ORDER BY a.code`,
      [p],
    )
  ).rows;
  const calendars = (
    await db.query(
      "SELECT code,revision,name,time_zone,working_days,exceptions,(now() AT TIME ZONE time_zone)::date::text local_today FROM project_calendars WHERE project_id=$1 ORDER BY code,revision DESC",
      [p],
    )
  ).rows;
  const network = calculateNetwork(activities, calendars);
  const networkHash = createHash("sha256")
    .update(
      JSON.stringify({
        revisions: activities.map((a) => [a.code, a.revision]),
        dates: network.dates,
      }),
    )
    .digest("hex");
  return { activities, calendars, ...network, networkHash };
}
export async function lockNetwork(db: PoolClient, p: string) {
  await db.query(
    "SELECT pg_advisory_xact_lock(hashtextextended($1::uuid::text,31))",
    [p],
  );
}
