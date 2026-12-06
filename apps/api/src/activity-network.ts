import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Get,
  Param,
  Post,
  Req,
} from "@nestjs/common";
import { createHash } from "node:crypto";
import type { IncomingMessage } from "node:http";
import type { PoolClient } from "pg";
import { z } from "zod";
import { audit, identity, projectAccess, transaction } from "./access.ts";
import { calculateNetwork } from "../../../packages/contracts/critical-path.ts";
const code = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z0-9][A-Z0-9._-]{0,39}$/);
const update = z.strictObject({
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
  reason: z.string().trim().min(1).max(600),
});
async function snapshot(db: PoolClient, p: string) {
  const activities = (
    await db.query(
      `SELECT a.code,a.name,a.revision,a.task_id,t.name task,a.calendar_code,a.calendar_revision,a.earliest_start::text,a.duration,a.predecessors,a.reason,u.name author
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
  return { activities, calendars, ...network };
}
@Controller("v1/projects/:p/activity-network")
export class ActivityNetworkController {
  @Get() async network(@Req() req: IncomingMessage, @Param("p") p: string) {
    const u = await identity(req);
    return transaction(async (db) => {
      await db.query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ");
      const ac = await projectAccess(db, p, u.id);
      const graph = await snapshot(db, p),
        tasks = (
          await db.query(
            "SELECT id,name FROM tasks WHERE project_id=$1 ORDER BY name,id",
            [p],
          )
        ).rows;
      const history = (
        await db.query(
          `SELECT a.code,a.revision,a.name,a.task_id,a.calendar_code,a.calendar_revision,a.earliest_start::text,a.duration,a.predecessors,a.reason,a.recorded_at,u.name author
   FROM activity_revisions a JOIN "user" u ON u.id=a.actor WHERE a.project_id=$1 ORDER BY a.recorded_at DESC,a.code,a.revision DESC`,
          [p],
        )
      ).rows;
      return { ...graph, tasks, history, manager: ac.role === "manager" };
    });
  }
  @Post() async save(
    @Req() req: IncomingMessage,
    @Param("p") p: string,
    @Body() raw: unknown,
  ) {
    const u = await identity(req),
      { operation, ...v } = update.parse(raw);
    v.predecessors.sort();
    const hash = createHash("sha256").update(JSON.stringify(v)).digest("hex");
    return transaction(async (db) => {
      const ac = await projectAccess(db, p, u.id, true);
      await db.query("SELECT pg_advisory_xact_lock(hashtextextended($1,31))", [
        p,
      ]);
      const old = (
        await db.query(
          "SELECT code,revision,fingerprint FROM activity_revisions WHERE project_id=$1 AND actor=$2 AND operation=$3",
          [p, u.id, operation],
        )
      ).rows[0];
      if (old) {
        if (old.fingerprint !== hash)
          throw new ConflictException(
            "Activity retry differs from the original change.",
          );
        return { code: old.code, revision: old.revision };
      }
      const revision = v.expectedRevision + 1;
      try {
        await db.query(
          `INSERT INTO activity_revisions(project_id,code,revision,name,task_id,calendar_code,calendar_revision,earliest_start,duration,predecessors,reason,actor,operation,fingerprint)
     VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)`,
          [
            p,
            v.code,
            revision,
            v.name,
            v.task,
            v.calendar,
            v.calendarRevision,
            v.earliestStart,
            v.duration,
            v.predecessors,
            v.reason,
            u.id,
            operation,
            hash,
          ],
        );
      } catch (e) {
        const issue = e as { code?: string; message?: string };
        if (
          issue.code === "23505" &&
          issue.message === "Activity revision changed"
        )
          throw new ConflictException(
            "The activity has changed. Refresh the schedule before editing.",
          );
        if (
          issue.code === "23514" &&
          [
            "Invalid project predecessor",
            "Activity dependencies form a cycle",
            "Linked activities require the same planning time zone",
          ].includes(issue.message ?? "")
        )
          throw new BadRequestException(issue.message);
        throw e;
      }
      try {
        await snapshot(db, p);
      } catch (e) {
        if (
          e instanceof Error &&
          e.message === "Schedule dates fall outside years 0001 through 9999."
        )
          throw new BadRequestException(e.message);
        throw e;
      }
      await audit(
        db,
        ac.company_id,
        p,
        u.id,
        "planning.activity.revised",
        operation,
        revision,
        { code: v.code },
      );
      return { code: v.code, revision };
    });
  }
}
