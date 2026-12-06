import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  ForbiddenException,
  Get,
  NotFoundException,
  Param,
  Post,
  Query,
  Req,
} from "@nestjs/common";
import { createHash } from "node:crypto";
import type { IncomingMessage } from "node:http";
import { z } from "zod";
import { audit, identity, projectAccess, transaction } from "./access.ts";
import { code, lockNetwork, update } from "./schedule-network.ts";
const change = z.strictObject({
  reference: code,
  expectedRevision: update.shape.expectedRevision,
  operation: z.uuid(),
  reason: update.shape.reason,
});
const input = z.discriminatedUnion("action", [
  change.extend({
    action: z.literal("schedule"),
    asset: code,
    kind: z.enum(["preventive", "corrective"]),
    dueOn: update.shape.earliestStart,
    scope: update.shape.reason,
  }),
  change.extend({
    action: z.literal("complete"),
    performedOn: update.shape.earliestStart,
    technician: update.shape.name,
    workDone: z.string().trim().min(1).max(1200),
    shift: z
      .strictObject({ reference: code, revision: z.int().positive() })
      .nullable(),
  }),
  change.extend({ action: z.literal("cancel") }),
]);
@Controller("v1/projects/:p/equipment/maintenance")
export class MaintenanceController {
  @Get() async register(
    @Req() req: IncomingMessage,
    @Param("p") p: string,
    @Query("asset") requested?: string,
  ) {
    const u = await identity(req);
    const selected = requested === undefined ? null : code.parse(requested);
    return transaction(async (db) => {
      await db.query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ");
      const ac = await projectAccess(db, p, u.id);
      const assets = (
        await db.query(
          "SELECT DISTINCT ON(asset) asset,name FROM equipment_assets WHERE project_id=$1 ORDER BY asset,revision DESC",
          [p],
        )
      ).rows;
      const asset = selected ?? assets[0]?.asset ?? null;
      if (selected && !assets.some((a) => a.asset === selected))
        throw new NotFoundException("Machine unavailable.");
      const records = (
        await db.query(
          `SELECT m.reference,m.revision,m.asset,m.asset_revision,a.name AS machine_name,m.kind,m.due_on::text,m.scope,m.status,m.performed_on::text,m.technician,
 m.work_done,m.reason,m.shift_ref,m.shift_revision,m.recorded_at,u.name AS author,s.down,s.downtime_reason,s.work_date::text AS downtime_on,
 (s.revision IS NOT NULL AND s.revision<>cur.revision) AS superseded,
 (m.status='scheduled' AND m.due_on<(now() AT TIME ZONE r.time_zone)::date) AS overdue,
 (m.status='scheduled' OR (m.status='completed' AND ($3 OR m.actor=$4))) AS can_complete
 FROM equipment_maintenance m JOIN equipment_assets a ON (a.project_id,a.asset,a.revision)=(m.project_id,m.asset,m.asset_revision)
 JOIN planning_resources r ON (r.project_id,r.code,r.revision)=(a.project_id,a.pool,a.pool_revision)
 JOIN "user" u ON u.id=m.actor LEFT JOIN equipment_shifts s ON (s.project_id,s.reference,s.revision)=(m.project_id,m.shift_ref,m.shift_revision)
 LEFT JOIN current_equipment_shifts cur ON (cur.project_id,cur.reference)=(s.project_id,s.reference)
 WHERE m.project_id=$1 AND m.asset=$2 ORDER BY m.reference,m.revision DESC`,
          [p, asset, ac.role === "manager", u.id],
        )
      ).rows;
      const shifts = (
        await db.query(
          "SELECT reference,revision,work_date::text,down,downtime_reason FROM current_equipment_shifts WHERE project_id=$1 AND asset=$2 AND down>0 AND NOT voided ORDER BY work_date DESC,reference",
          [p, asset],
        )
      ).rows;
      return { assets, asset, records, shifts, manager: ac.role === "manager" };
    });
  }
  @Post() async change(
    @Req() req: IncomingMessage,
    @Param("p") p: string,
    @Body() raw: unknown,
  ) {
    const u = await identity(req),
      { operation, ...v } = input.parse(raw),
      fp = createHash("sha256").update(JSON.stringify(v)).digest("hex");
    return transaction(async (db) => {
      const ac = await projectAccess(db, p, u.id, v.action !== "complete");
      await lockNetwork(db, p);
      const retry = (
        await db.query(
          "SELECT reference,revision,fingerprint FROM equipment_maintenance WHERE project_id=$1 AND actor=$2 AND operation=$3",
          [p, u.id, operation],
        )
      ).rows[0];
      if (retry) {
        if (retry.fingerprint !== fp)
          throw new ConflictException(
            "Retry differs from the recorded service.",
          );
        return { reference: retry.reference, revision: retry.revision };
      }
      const prev = (
        await db.query(
          "SELECT *,due_on::text AS due FROM current_equipment_maintenance WHERE project_id=$1 AND reference=$2",
          [p, v.reference],
        )
      ).rows[0];
      if ((prev?.revision ?? 0) !== v.expectedRevision)
        throw new ConflictException(
          "Service record changed. Refresh before saving.",
        );
      if (
        prev?.status === "cancelled" ||
        (!prev && v.action !== "schedule") ||
        (prev?.status === "completed" && v.action !== "complete")
      )
        throw new ConflictException(
          "This service is unavailable for the requested change.",
        );
      if (
        prev?.status === "completed" &&
        ac.role !== "manager" &&
        prev.actor !== u.id
      )
        throw new ForbiddenException(
          "A manager or the last recorder must correct this service.",
        );
      let asset = prev?.asset,
        assetRevision = prev?.asset_revision,
        kind = prev?.kind,
        due = prev?.due,
        scope = prev?.scope;
      if (v.action === "schedule") {
        if (prev && prev.asset !== v.asset)
          throw new BadRequestException(
            "Keep the original machine when rescheduling.",
          );
        const roster = (
          await db.query(
            "SELECT revision,active FROM equipment_assets WHERE project_id=$1 AND asset=$2 AND effective_on<=$3 ORDER BY effective_on DESC,revision DESC LIMIT 1",
            [p, v.asset, v.dueOn],
          )
        ).rows[0];
        if (!roster?.active)
          throw new BadRequestException(
            "Choose an active machine for the planned date.",
          );
        asset = v.asset;
        assetRevision = roster.revision;
        kind = v.kind;
        due = v.dueOn;
        scope = v.scope;
      }
      const completion = v.action === "complete" ? v : null,
        status =
          v.action === "schedule"
            ? "scheduled"
            : v.action === "complete"
              ? "completed"
              : "cancelled";
      const revision = v.expectedRevision + 1;
      await db.query(
        `INSERT INTO equipment_maintenance(project_id,reference,revision,asset,asset_revision,kind,due_on,scope,status,performed_on,work_done,technician,shift_ref,shift_revision,reason,actor,operation,fingerprint)
 VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18)`,
        [
          p,
          v.reference,
          revision,
          asset,
          assetRevision,
          kind,
          due,
          scope,
          status,
          completion?.performedOn ?? null,
          completion?.workDone ?? null,
          completion?.technician ?? null,
          completion?.shift?.reference ?? null,
          completion?.shift?.revision ?? null,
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
        "equipment.maintenance." + status,
        operation,
        revision,
        { asset, reference: v.reference },
      );
      return { reference: v.reference, revision };
    }).catch((e: unknown) => {
      switch ((e as { code?: string }).code) {
        case "P4101":
          throw new ConflictException("Asset availability changed.");
        case "P4102":
          throw new BadRequestException(
            "Machine was unavailable on the service date.",
          );
        case "P4103":
          throw new BadRequestException(
            "Work performed must be dated today or earlier.",
          );
        case "P4104":
          throw new BadRequestException(
            "Choose a current downtime shift for this machine on or before the service date.",
          );
        default:
          throw e;
      }
    });
  }
}
