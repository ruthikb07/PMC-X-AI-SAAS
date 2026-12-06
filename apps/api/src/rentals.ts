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
import { z } from "zod";
import { audit, identity, projectAccess, transaction } from "./access.ts";
import { code, lockNetwork, update } from "./schedule-network.ts";
const day = update.shape.earliestStart;
const common = z.strictObject({
  reference: code,
  operation: z.uuid(),
  expectedRevision: update.shape.expectedRevision,
  reason: update.shape.reason,
});
const input = z.discriminatedUnion("action", [
  common.extend({
    action: z.literal("book"),
    asset: code,
    assetRevision: z.int().positive(),
    supplier: z.uuid(),
    supplierRevision: z.int().positive(),
    from: day,
    through: day,
    currency: z.enum(["AED", "EUR", "GBP", "INR", "USD"]),
    basis: z.enum(["day", "week_prorated"]),
    rate: z
      .string()
      .regex(/^(?:0|[1-9]\d{0,11})(?:\.\d{1,4})?$/)
      .refine((v) => /[1-9]/.test(v), "Enter a positive hire rate."),
    terms: update.shape.reason,
  }),
  common.extend({ action: z.literal("receive"), onHire: day }),
  common.extend({ action: z.literal("return"), offHire: day }),
  common.extend({
    action: z.literal("record_period"),
    onHire: day,
    offHire: day,
  }),
  common.extend({
    action: z.literal("correct_dates"),
    onHire: day,
    offHire: day.nullable(),
  }),
  common.extend({ action: z.literal("cancel") }),
]);
@Controller("v1/projects/:p/equipment/rentals")
export class RentalController {
  @Get() async register(@Req() req: IncomingMessage, @Param("p") p: string) {
    const u = await identity(req);
    return transaction(async (db) => {
      await db.query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ");
      await projectAccess(db, p, u.id, true);
      const assets = (
        await db.query(
          "SELECT asset,name,revision,effective_on::text,active FROM equipment_assets WHERE project_id=$1 ORDER BY asset,effective_on DESC,revision DESC",
          [p],
        )
      ).rows;
      const suppliers = (
        await db.query(
          "SELECT * FROM (SELECT DISTINCT ON(s.id) s.id,s.code,v.revision,v.name,v.active FROM suppliers s JOIN supplier_revisions v ON v.supplier_id=s.id WHERE s.project_id=$1 ORDER BY s.id,v.revision DESC) current WHERE active ORDER BY code",
          [p],
        )
      ).rows;
      const records = (
        await db.query(
          `SELECT h.reference,h.revision,h.asset,h.asset_revision,h.supplier_id,h.supplier_revision,h.machine_name,h.supplier_code,h.supplier_name,h.planned_from::text,h.planned_through::text,h.currency,h.basis,h.rate::text,h.terms,h.status,h.on_hire::text,h.off_hire::text,h.reason,u.name author,h.planned_days,h.planned_estimate::text,h.returned_days,h.returned_estimate::text,
 CASE WHEN h.revision=latest.revision AND h.status='on_hire' THEN equipment_hire_estimate(h.rate,h.basis, (now() AT TIME ZONE r.time_zone)::date-h.on_hire+1)::text END accrued_estimate,
 (now() AT TIME ZONE r.time_zone)::date::text AS as_of,
 CASE WHEN h.revision=latest.revision AND h.status='booked' THEN (SELECT c.reference FROM current_equipment_hires c WHERE c.project_id=h.project_id AND c.asset=h.asset AND c.status='on_hire' LIMIT 1) END outstanding_agreement
 FROM equipment_hire_register h JOIN current_equipment_hires latest ON (latest.project_id,latest.reference)=(h.project_id,h.reference) JOIN "user" u ON u.id=h.actor
 JOIN equipment_assets a ON (a.project_id,a.asset,a.revision)=(h.project_id,h.asset,h.asset_revision)
 JOIN planning_resources r ON (r.project_id,r.code,r.revision)=(a.project_id,a.pool,a.pool_revision)
 WHERE h.project_id=$1 ORDER BY h.reference,h.revision DESC`,
          [p],
        )
      ).rows;
      return { assets, suppliers, records };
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
      const ac = await projectAccess(db, p, u.id, true);
      await lockNetwork(db, p);
      const replay = (
        await db.query(
          "SELECT reference,revision,fingerprint FROM equipment_hires WHERE project_id=$1 AND actor=$2 AND operation=$3",
          [p, u.id, operation],
        )
      ).rows[0];
      if (replay) {
        if (replay.fingerprint !== fp)
          throw new ConflictException(
            "Retry differs from the recorded agreement.",
          );
        return { reference: replay.reference, revision: replay.revision };
      }
      const prev = (
        await db.query(
          "SELECT *,planned_from::text AS starts,planned_through::text AS ends,on_hire::text AS received,off_hire::text AS returned FROM current_equipment_hires WHERE project_id=$1 AND reference=$2",
          [p, v.reference],
        )
      ).rows[0];
      if ((prev?.revision ?? 0) !== v.expectedRevision)
        throw new ConflictException(
          "Agreement changed. Refresh before editing.",
        );
      let asset = prev?.asset,
        assetRev = prev?.asset_revision,
        supplier = prev?.supplier_id,
        supplierRev = prev?.supplier_revision,
        from = prev?.starts,
        through = prev?.ends,
        currency = prev?.currency,
        basis = prev?.basis,
        rate = prev?.rate,
        terms = prev?.terms,
        status = prev?.status,
        on = prev?.received ?? null,
        off = prev?.returned ?? null;
      if (v.action === "book") {
        if (prev && status !== "booked")
          throw new ConflictException(
            "Only a booking can have its terms revised.",
          );
        if (v.through < v.from)
          throw new BadRequestException(
            "Planned return must be on or after hire start.",
          );
        asset = v.asset;
        assetRev = v.assetRevision;
        supplier = v.supplier;
        supplierRev = v.supplierRevision;
        from = v.from;
        through = v.through;
        currency = v.currency;
        basis = v.basis;
        rate = v.rate;
        terms = v.terms;
        status = "booked";
      } else {
        if (!prev) throw new ConflictException("Book the equipment first.");
        switch (v.action) {
          case "receive":
            if (status !== "booked")
              throw new ConflictException(
                "Only a booked machine can be received.",
              );
            on = v.onHire;
            status = "on_hire";
            break;
          case "record_period":
            if (status !== "booked")
              throw new ConflictException(
                "Choose a booking with no recorded movement.",
              );
            on = v.onHire;
            off = v.offHire;
            status = "returned";
            break;
          case "return":
            if (status !== "on_hire")
              throw new ConflictException(
                "Only an on-hire machine can be returned.",
              );
            off = v.offHire;
            status = "returned";
            break;
          case "cancel":
            if (status !== "booked")
              throw new ConflictException(
                "Only an unreceived booking can be cancelled.",
              );
            status = "cancelled";
            break;
          case "correct_dates":
            if (
              !["returned", "on_hire"].includes(status) ||
              (status === "returned") !== (v.offHire !== null)
            )
              throw new ConflictException(
                "Correct only the physical dates already recorded.",
              );
            on = v.onHire;
            off = v.offHire;
            break;
        }
      }
      if (off && off < on)
        throw new BadRequestException(
          "Off-hire date must be on or after receipt.",
        );
      const revision = v.expectedRevision + 1;
      await db.query(
        `INSERT INTO equipment_hires(project_id,reference,revision,asset,asset_revision,supplier_id,supplier_revision,planned_from,planned_through,currency,basis,rate,terms,status,on_hire,off_hire,reason,actor,operation,fingerprint)
 VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20)`,
        [
          p,
          v.reference,
          revision,
          asset,
          assetRev,
          supplier,
          supplierRev,
          from,
          through,
          currency,
          basis,
          rate,
          terms,
          status,
          on,
          off,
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
        "equipment.rental." + v.action,
        operation,
        revision,
        { reference: v.reference, asset },
      );
      return { reference: v.reference, revision };
    }).catch((e: unknown) => {
      switch ((e as { code?: string }).code) {
        case "P4201":
          throw new ConflictException(
            "Agreement changed. Refresh before editing.",
          );
        case "P4202":
          throw new BadRequestException(
            "Keep the recorded machine, supplier and agreed terms for physical movements.",
          );
        case "P4203":
          throw new ConflictException(
            "Refresh the supplier and machine records. The selected revision must be active.",
          );
        case "P4204":
          throw new ConflictException(
            "Another agreement reserves this machine for some of those dates.",
          );
        case "P4205":
          throw new BadRequestException(
            "Physical movement dates cannot be in the future.",
          );
        case "P4206":
          throw new ConflictException(
            "This machine already has a physical hire covering those dates.",
          );
        default:
          throw e;
      }
    });
  }
}
