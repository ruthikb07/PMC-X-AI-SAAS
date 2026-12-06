import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  ForbiddenException,
  Get,
  Param,
  Post,
  Query,
  Req,
} from "@nestjs/common";
import { createHash } from "node:crypto";
import type { IncomingMessage } from "node:http";
import type { PoolClient } from "pg";
import { z } from "zod";
import { audit, identity, projectAccess, transaction } from "./access.ts";
import { code, update, lockNetwork } from "./schedule-network.ts";
const date = update.shape.earliestStart;
const change = z.strictObject({
  operation: z.uuid(),
  expectedRevision: update.shape.expectedRevision,
  reason: update.shape.reason,
});
const rosterInput = change.extend({
  worker: code,
  name: update.shape.name,
  crew: code,
  active: z.boolean(),
  effectiveFrom: date,
});
const attendanceInput = change
  .extend({
    worker: code,
    workerRevision: z.int().positive().optional(),
    day: date,
    status: z.enum(["present", "absent", "void"]),
    minutes: z.int().min(0).max(1440),
    allocation: z
      .strictObject({ reference: code, revision: z.int().positive() })
      .nullable(),
  })
  .refine(
    (v) => (v.status === "present") === v.minutes > 0,
    "Present workers require positive minutes. Absent and void entries require zero.",
  );
async function retry(
  db: PoolClient,
  kind: "roster" | "attendance",
  p: string,
  user: string,
  id: string,
  fp: string,
) {
  const sql =
    kind === "roster"
      ? "SELECT code AS worker,revision,fingerprint FROM workforce_roster WHERE project_id=$1 AND actor=$2 AND operation=$3"
      : "SELECT worker,revision,fingerprint FROM crew_attendance WHERE project_id=$1 AND actor=$2 AND operation=$3";
  const old = (await db.query(sql, [p, user, id])).rows[0];
  if (old && old.fingerprint !== fp)
    throw new ConflictException("Retry differs from the original record.");
  return old ? { worker: old.worker, revision: old.revision } : null;
}
@Controller("v1/projects/:p/attendance")
export class AttendanceController {
  @Get() async register(
    @Req() req: IncomingMessage,
    @Param("p") p: string,
    @Query("day") raw: string,
  ) {
    const u = await identity(req),
      day = date.parse(raw);
    return transaction(async (db) => {
      await db.query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ");
      const ac = await projectAccess(db, p, u.id);
      const crews = (
        await db.query(
          `SELECT DISTINCT ON(code) code,name,time_zone FROM planning_resources WHERE project_id=$1 AND kind='crew'
        ORDER BY code,revision DESC`,
          [p],
        )
      ).rows;
      const workers = (
        await db.query(
          `SELECT DISTINCT ON(code) code,name,crew,active,revision,effective_from::text FROM workforce_roster
        WHERE project_id=$1 AND effective_from<=$2 ORDER BY code,effective_from DESC,revision DESC`,
          [p, day],
        )
      ).rows;
      const roster =
        ac.role === "manager"
          ? (
              await db.query(
                `SELECT r.code,r.name,r.crew,r.active,r.revision,r.effective_from::text,r.reason,u.name author
       FROM workforce_roster r JOIN "user" u ON u.id=r.actor WHERE project_id=$1 ORDER BY code,revision DESC`,
                [p],
              )
            ).rows
          : [];
      const entries = (
        await db.query(
          `SELECT a.worker,w.name,a.crew,a.revision,a.worker_revision,a.status,a.minutes,a.allocation,a.allocation_revision,
       a.planned_workers,a.reason,a.recorded_at,u.name author,($3 OR a.actor=$4) can_edit FROM crew_attendance a
       JOIN workforce_roster w ON (a.project_id,a.worker,a.worker_revision)=(w.project_id,w.code,w.revision)
       JOIN "user" u ON a.actor=u.id WHERE a.project_id=$1 AND a.work_date=$2 ORDER BY a.worker,a.revision DESC`,
          [p, day, ac.role === "manager", u.id],
        )
      ).rows;
      const bookings = (
        await db.query(
          `SELECT a.reference,a.revision,a.resource AS crew,a.activity,a.quantity FROM current_planning_allocations a
       JOIN planning_resources r ON (r.project_id,r.code,r.revision)=(a.project_id,a.resource,a.resource_revision)
       WHERE a.project_id=$1 AND r.kind='crew' AND a.status='reserved' AND $2::date=ANY(a.work_days) ORDER BY a.resource,a.reference`,
          [p, day],
        )
      ).rows;
      const summary = (
        await db.query(
          `WITH actual AS (SELECT crew,count(*) FILTER(WHERE status='present')::int present,
       count(*) FILTER(WHERE status='absent')::int absent,sum(minutes)::int minutes FROM current_crew_attendance WHERE project_id=$1 AND work_date=$2 AND status<>'void' GROUP BY crew),
       planned AS(SELECT d.resource crew,d.reserved FROM planning_resource_demand d WHERE d.project_id=$1 AND d.day=$2 AND EXISTS(
         SELECT 1 FROM planning_resources r WHERE r.project_id=d.project_id AND r.code=d.resource AND r.kind='crew'))
       SELECT crew,coalesce(reserved,0) planned,coalesce(present,0) present,coalesce(absent,0) absent,coalesce(minutes,0) minutes,
       coalesce(present,0)-coalesce(reserved,0) variance FROM planned FULL JOIN actual USING(crew) ORDER BY crew`,
          [p, day],
        )
      ).rows;
      return {
        day,
        manager: ac.role === "manager",
        crews,
        roster,
        workers,
        entries,
        bookings,
        summary,
      };
    });
  }
  @Post("roster") async roster(
    @Req() req: IncomingMessage,
    @Param("p") p: string,
    @Body() raw: unknown,
  ) {
    const u = await identity(req),
      { operation, ...v } = rosterInput.parse(raw),
      fp = createHash("sha256").update(JSON.stringify(v)).digest("hex");
    return transaction(async (db) => {
      const ac = await projectAccess(db, p, u.id, true);
      await lockNetwork(db, p);
      const old = await retry(db, "roster", p, u.id, operation, fp);
      if (old) return old;
      const last = (
        await db.query(
          "SELECT revision,effective_from::text FROM workforce_roster WHERE project_id=$1 AND code=$2 ORDER BY revision DESC LIMIT 1",
          [p, v.worker],
        )
      ).rows[0];
      if ((last?.revision ?? 0) !== v.expectedRevision)
        throw new ConflictException(
          "Worker roster changed. Refresh before editing.",
        );
      if (last && last.effective_from > v.effectiveFrom)
        throw new BadRequestException(
          "Use the latest roster effective date or a later date.",
        );
      const crew = (
        await db.query(
          "SELECT revision FROM planning_resources WHERE project_id=$1 AND code=$2 AND kind='crew' AND effective_from<=$3 ORDER BY effective_from DESC,revision DESC LIMIT 1",
          [p, v.crew, v.effectiveFrom],
        )
      ).rows[0];
      if (!crew)
        throw new BadRequestException(
          "Choose a project crew effective on that date.",
        );
      const conflict = await db.query(
        "SELECT 1 FROM current_crew_attendance WHERE project_id=$1 AND worker=$2 AND work_date>=$3 AND status<>'void' AND (crew<>$4 OR NOT $5) LIMIT 1",
        [p, v.worker, v.effectiveFrom, v.crew, v.active],
      );
      if (conflict.rowCount)
        throw new ConflictException(
          "The proposed roster change conflicts with recorded attendance.",
        );
      const revision = v.expectedRevision + 1;
      await db.query(
        "INSERT INTO workforce_roster(project_id,code,revision,name,crew,crew_revision,active,effective_from,reason,actor,operation,fingerprint) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)",
        [
          p,
          v.worker,
          revision,
          v.name,
          v.crew,
          crew.revision,
          v.active,
          v.effectiveFrom,
          v.reason,
          u.id,
          operation,
          fp,
        ],
      );
      await audit(
        db,
        ac.company_id,
        p,
        u.id,
        "workforce.roster.revised",
        operation,
        revision,
        { worker: v.worker },
      );
      return { worker: v.worker, revision };
    });
  }
  @Post() async record(
    @Req() req: IncomingMessage,
    @Param("p") p: string,
    @Body() raw: unknown,
  ) {
    const u = await identity(req),
      { operation, ...v } = attendanceInput.parse(raw),
      fp = createHash("sha256").update(JSON.stringify(v)).digest("hex");
    return transaction(async (db) => {
      const ac = await projectAccess(db, p, u.id);
      await lockNetwork(db, p);
      const old = await retry(db, "attendance", p, u.id, operation, fp);
      if (old) return old;
      const last = (
        await db.query(
          "SELECT * FROM current_crew_attendance WHERE project_id=$1 AND worker=$2 AND work_date=$3",
          [p, v.worker, v.day],
        )
      ).rows[0];
      if ((last?.revision ?? 0) !== v.expectedRevision)
        throw new ConflictException(
          "Attendance changed. Refresh the selected day.",
        );
      if (last && ac.role !== "manager" && last.actor !== u.id)
        throw new ForbiddenException(
          "A manager or the last recorder must correct this day.",
        );
      const worker = (
        await db.query(
          `SELECT w.*, (now() AT TIME ZONE r.time_zone)::date::text AS today FROM workforce_roster w
       JOIN planning_resources r ON (r.project_id,r.code,r.revision)=(w.project_id,w.crew,w.crew_revision)
       WHERE w.project_id=$1 AND w.code=$2 AND w.effective_from<=$3 ORDER BY w.effective_from DESC,w.revision DESC LIMIT 1`,
          [p, v.worker, v.day],
        )
      ).rows[0];
      if (!worker || (!worker.active && v.status !== "void"))
        throw new BadRequestException("Worker is not active on this date.");
      if (
        v.workerRevision !== undefined &&
        worker.revision !== v.workerRevision
      )
        throw new ConflictException(
          "Worker roster changed. Review the current crew before submitting.",
        );
      if (v.day > worker.today)
        throw new BadRequestException(
          "Attendance cannot be recorded in the future.",
        );
      if (v.status === "void" && (!last || last.status === "void"))
        throw new BadRequestException(
          "Choose an existing attendance entry to void.",
        );
      const isVoid = v.status === "void",
        revision = v.expectedRevision + 1;
      if (isVoid && v.allocation !== null)
        throw new BadRequestException(
          "Voiding preserves the previous reservation. Omit the allocation.",
        );
      await db.query(
        `INSERT INTO crew_attendance(project_id,worker,work_date,revision,worker_revision,crew,allocation,allocation_revision,status,minutes,reason,actor,operation,fingerprint)
       VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)`,
        [
          p,
          v.worker,
          v.day,
          revision,
          isVoid ? last.worker_revision : worker.revision,
          isVoid ? last.crew : worker.crew,
          isVoid ? last.allocation : (v.allocation?.reference ?? null),
          isVoid ? last.allocation_revision : (v.allocation?.revision ?? null),
          v.status,
          v.minutes,
          v.reason,
          u.id,
          operation,
          fp,
        ],
      );
      await audit(
        db,
        ac.company_id,
        p,
        u.id,
        "workforce.attendance." + v.status,
        operation,
        revision,
        { worker: v.worker, day: v.day },
      );
      return { worker: v.worker, revision };
    });
  }
}
