import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Get,
  Param,
  Post,
  Req,
  Query,
} from "@nestjs/common";
import { createHash } from "node:crypto";
import type { IncomingMessage } from "node:http";
import type { PoolClient } from "pg";
import { z } from "zod";
import { audit, identity, projectCapability, transaction } from "./access.ts";
import { code, update, lockNetwork, snapshot } from "./schedule-network.ts";
const base = z.strictObject({
  expectedRevision: update.shape.expectedRevision,
  reason: update.shape.reason,
  operation: z.uuid(),
});
const poolInput = base.extend({
  code,
  kind: z.enum(["crew", "equipment"]),
  name: update.shape.name,
  timeZone: z.string().trim().min(1).max(100),
  capacity: z.int().min(0).max(100000),
  effectiveFrom: update.shape.earliestStart,
});
const booking = base
  .omit({ reason: true, operation: true })
  .extend({
    reference: code,
    resource: code,
    activity: code,
    starts: update.shape.earliestStart,
    ends: update.shape.earliestStart,
    quantity: z.int().positive().max(100000),
  })
  .refine(
    (v) => v.ends >= v.starts,
    "The end date must follow or equal the start date.",
  );
const confirm = booking.safeExtend({
  operation: z.uuid(),
  reason: update.shape.reason,
  preview: z.hash("sha256"),
});
const digest = (v: unknown) =>
  createHash("sha256").update(JSON.stringify(v)).digest("hex");
async function replay(
  db: PoolClient,
  p: string,
  actor: string,
  op: string,
  fp: string,
  kind: "resource" | "allocation",
) {
  const sql =
    kind === "resource"
      ? "SELECT code,revision,fingerprint FROM planning_resources WHERE project_id=$1 AND actor=$2 AND operation=$3"
      : "SELECT reference AS code,revision,fingerprint FROM planning_allocations WHERE project_id=$1 AND actor=$2 AND operation=$3";
  const old = (await db.query(sql, [p, actor, op])).rows[0];
  if (old && old.fingerprint !== fp)
    throw new ConflictException("Retry differs from the saved operation.");
  return old ? { code: old.code, revision: old.revision } : null;
}
async function capacity(db: PoolClient, p: string, v: z.infer<typeof booking>) {
  const graph = await snapshot(db, p);
  const activity = graph.activities.find((a) => a.code === v.activity),
    dates = graph.dates.find((a) => a.code === v.activity);
  if (!activity || !dates || !activity.duration)
    throw new BadRequestException(
      "Choose a scheduled activity with working days.",
    );
  if (v.starts < dates.earlyStart || v.ends > dates.earlyFinish)
    throw new BadRequestException(
      "Reservation dates must fall within the current activity dates.",
    );
  const resource = (
    await db.query(
      "SELECT * FROM planning_resources WHERE project_id=$1 AND code=$2 ORDER BY revision DESC LIMIT 1",
      [p, v.resource],
    )
  ).rows[0];
  if (!resource)
    throw new BadRequestException("Resource unavailable in this project.");
  const cal = graph.calendars.find(
    (c) =>
      c.code === activity.calendar_code &&
      c.revision === activity.calendar_revision,
  );
  if (cal.time_zone !== resource.time_zone)
    throw new BadRequestException(
      "Choose a resource in the activity calendarâ€™s time zone.",
    );
  const old = (
    await db.query(
      "SELECT revision,resource,status FROM current_planning_allocations WHERE project_id=$1 AND reference=$2",
      [p, v.reference],
    )
  ).rows[0];
  if ((old?.revision ?? 0) !== v.expectedRevision || old?.status === "released")
    throw new ConflictException(
      "Allocation changed. Refresh the resource register.",
    );
  if (old && old.resource !== v.resource)
    throw new BadRequestException(
      "Release the existing reservation to switch resources.",
    );
  const days = (
    await db.query(
      `SELECT d.day::text,d.capacity,d.reserved,d.available FROM planning_capacity_days($1,$2,
    ARRAY(SELECT day FROM project_calendar_days($1,$3,$4,$5,$6) WHERE working),$7) d ORDER BY d.day`,
      [
        p,
        v.resource,
        activity.calendar_code,
        activity.calendar_revision,
        v.starts,
        v.ends,
        v.reference,
      ],
    )
  ).rows;
  if (!days.length)
    throw new BadRequestException(
      "The selected period contains no working days.",
    );
  const conflicts = days.filter((d) => d.available < v.quantity);
  return {
    preview: digest([
      p,
      v.reference,
      v.expectedRevision,
      v.resource,
      v.activity,
      v.starts,
      v.ends,
      v.quantity,
      graph.networkHash,
      resource.revision,
      days,
    ]),
    workingDays: days.length,
    minimumAvailable: days.reduce((n, d) => Math.min(n, d.available), Infinity),
    conflictCount: conflicts.length,
    conflicts: conflicts.slice(0, 30),
    activityRevision: activity.revision,
    resourceRevision: resource.revision,
    scheduledStart: dates.earlyStart,
    scheduledFinish: dates.earlyFinish,
  };
}
@Controller("v1/projects/:p/activity-network/resources")
export class PlanningResourcesController {
  @Get("availability") async availability(
    @Req() req: IncomingMessage,
    @Param("p") p: string,
    @Query("day") date: unknown,
  ) {
    const u = await identity(req),
      day = update.shape.earliestStart.parse(date);
    return transaction(async (db) => {
      await db.query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ");
      await projectCapability(db, p, u.id, "planning", true);
      const rows = await db.query(
        `WITH r AS(SELECT DISTINCT ON(code) code,name,kind,capacity,time_zone FROM planning_resources
          WHERE project_id=$1 AND effective_from<=$2 ORDER BY code,effective_from DESC,revision DESC)
        SELECT r.*,coalesce(d.reserved,0) reserved,r.capacity-coalesce(d.reserved,0) available,
          coalesce(d.bookings,'[]') bookings
        FROM r LEFT JOIN LATERAL (SELECT sum(a.quantity)::int reserved,jsonb_agg(jsonb_build_object('reference',a.reference,'activity',a.activity,'quantity',a.quantity) ORDER BY a.reference) bookings
          FROM current_planning_allocations a WHERE a.project_id=$1 AND a.resource=r.code AND a.status='reserved' AND $2::date BETWEEN a.starts AND a.ends AND $2::date=ANY(a.work_days))d ON true ORDER BY r.code`,
        [p, day],
      );
      return { day, resources: rows.rows };
    });
  }
  @Get() async register(@Req() req: IncomingMessage, @Param("p") p: string) {
    const u = await identity(req);
    return transaction(async (db) => {
      await db.query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ");
      await projectCapability(db, p, u.id, "planning", true);
      const resources = (
        await db.query(
          `SELECT r.code,r.revision,r.kind,r.name,r.time_zone,r.capacity,r.effective_from::text,r.reason,u.name author
        FROM planning_resources r JOIN "user" u ON u.id=r.actor WHERE r.project_id=$1 ORDER BY code,revision DESC`,
          [p],
        )
      ).rows;
      const allocations = (
        await db.query(
          `SELECT a.reference,a.revision,a.resource,a.resource_revision,a.activity,a.activity_revision,a.scheduled_start::text,a.scheduled_finish::text,
        a.starts::text,a.ends::text,a.quantity,cardinality(a.work_days) AS working_days,a.status,a.reason,u.name author
        FROM planning_allocations a JOIN "user" u ON u.id=a.actor WHERE a.project_id=$1 ORDER BY a.reference,a.revision DESC`,
          [p],
        )
      ).rows;
      return { resources, allocations };
    });
  }
  @Post() async resource(
    @Req() req: IncomingMessage,
    @Param("p") p: string,
    @Body() raw: unknown,
  ) {
    const u = await identity(req),
      { operation, ...v } = poolInput.parse(raw),
      fp = digest(v);
    return transaction(async (db) => {
      const ac = await projectCapability(db, p, u.id, "planning");
      await lockNetwork(db, p);
      const old = await replay(db, p, u.id, operation, fp, "resource");
      if (old) return old;
      const prev = (
        await db.query(
          "SELECT revision,kind,time_zone,effective_from::text FROM planning_resources WHERE project_id=$1 AND code=$2 ORDER BY revision DESC LIMIT 1",
          [p, v.code],
        )
      ).rows[0];
      if ((prev?.revision ?? 0) !== v.expectedRevision)
        throw new ConflictException(
          "Resource revision changed. Refresh before editing.",
        );
      if (
        prev &&
        (prev.kind !== v.kind ||
          prev.time_zone !== v.timeZone ||
          v.effectiveFrom < prev.effective_from)
      )
        throw new BadRequestException(
          "Keep the resource type and time zone and use the latest effective date or a later date.",
        );
      const over = (
        await db.query(
          "SELECT day::text,reserved FROM planning_resource_demand WHERE project_id=$1 AND resource=$2 AND day>=$3 AND reserved>$4 ORDER BY day LIMIT 1",
          [p, v.code, v.effectiveFrom, v.capacity],
        )
      ).rows[0];
      if (over)
        throw new ConflictException(
          over.day +
            " already has " +
            over.reserved +
            " reserved. Revise the affected bookings first.",
        );
      const revision = v.expectedRevision + 1;
      await db.query(
        `INSERT INTO planning_resources(project_id,code,revision,kind,name,time_zone,capacity,effective_from,reason,actor,operation,fingerprint)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,
        [
          p,
          v.code,
          revision,
          v.kind,
          v.name,
          v.timeZone,
          v.capacity,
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
        "planning.resource.revised",
        operation,
        revision,
        { code: v.code },
      );
      return { code: v.code, revision };
    });
  }
  @Post("preview") async preview(
    @Req() req: IncomingMessage,
    @Param("p") p: string,
    @Body() raw: unknown,
  ) {
    const u = await identity(req);
    return transaction(async (db) => {
      await db.query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ");
      await projectCapability(db, p, u.id, "planning");
      return capacity(db, p, booking.parse(raw));
    });
  }
  @Post("reserve") async reserve(
    @Req() req: IncomingMessage,
    @Param("p") p: string,
    @Body() raw: unknown,
  ) {
    const u = await identity(req),
      { operation, ...v } = confirm.parse(raw),
      fp = digest(["reserve", v]);
    return transaction(async (db) => {
      const ac = await projectCapability(db, p, u.id, "planning");
      await lockNetwork(db, p);
      const old = await replay(db, p, u.id, operation, fp, "allocation");
      if (old) return old;
      const plan = await capacity(db, p, v);
      if (plan.conflictCount)
        throw new ConflictException(
          "Insufficient capacity on " +
            plan.conflicts[0].day +
            ". Refresh the availability preview.",
        );
      if (v.preview !== plan.preview)
        throw new ConflictException(
          "The schedule or capacity changed. Preview again.",
        );
      const revision = v.expectedRevision + 1;
      await db.query(
        `INSERT INTO planning_allocations(project_id,reference,revision,resource,resource_revision,activity,activity_revision,
        scheduled_start,scheduled_finish,starts,ends,quantity,status,reason,actor,operation,fingerprint)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,'reserved',$13,$14,$15,$16)`,
        [
          p,
          v.reference,
          revision,
          v.resource,
          plan.resourceRevision,
          v.activity,
          plan.activityRevision,
          plan.scheduledStart,
          plan.scheduledFinish,
          v.starts,
          v.ends,
          v.quantity,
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
        "planning.capacity.reserved",
        operation,
        revision,
        { resource: v.resource, reference: v.reference },
      );
      return { code: v.reference, revision };
    });
  }
  @Post("release") async release(
    @Req() req: IncomingMessage,
    @Param("p") p: string,
    @Body() raw: unknown,
  ) {
    const u = await identity(req),
      { operation, ...v } = base.extend({ reference: code }).parse(raw),
      fp = digest(["release", v]);
    return transaction(async (db) => {
      const ac = await projectCapability(db, p, u.id, "planning");
      await lockNetwork(db, p);
      const old = await replay(db, p, u.id, operation, fp, "allocation");
      if (old) return old;
      const result = await db.query(
        `INSERT INTO planning_allocations(project_id,reference,revision,resource,resource_revision,activity,activity_revision,scheduled_start,scheduled_finish,
        starts,ends,quantity,status,reason,actor,operation,fingerprint) SELECT project_id,reference,revision+1,resource,resource_revision,activity,activity_revision,scheduled_start,scheduled_finish,
        starts,ends,quantity,'released',$4,$5,$6,$7 FROM current_planning_allocations WHERE project_id=$1 AND reference=$2 AND revision=$3 AND status='reserved' RETURNING revision`,
        [p, v.reference, v.expectedRevision, v.reason, u.id, operation, fp],
      );
      if (!result.rowCount)
        throw new ConflictException(
          "The active allocation has changed. Refresh before releasing it.",
        );
      const revision = result.rows[0].revision;
      await audit(
        db,
        ac.company_id,
        p,
        u.id,
        "planning.capacity.released",
        operation,
        revision,
        { reference: v.reference },
      );
      return { code: v.reference, revision };
    });
  }
}
