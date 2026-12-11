import { hasCapability } from "../../../packages/contracts/roles.ts";
import {
  Body,
  ConflictException,
  Controller,
  ForbiddenException,
  Get,
  NotFoundException,
  Param,
  Post,
  Req,
} from "@nestjs/common";
import { createHash, randomUUID } from "node:crypto";
import type { IncomingMessage } from "node:http";
import { z } from "zod";
import { audit, identity, projectCapability, transaction } from "./access.ts";
const observation = z.strictObject({
  operation: z.uuid(),
  warehouse: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z0-9][A-Z0-9._-]{0,39}$/),
  warehouseRevision: z.number().int().positive(),
  material: z.uuid(),
  batch: z.string().trim().toUpperCase().max(100),
  expectedMovements: z.string().regex(/^(0|[1-9]\d{0,17})$/),
  observed: z.string().regex(/^\d{1,12}(\.\d{1,3})?$/),
  reference: z.string().trim().min(1).max(140),
  notes: z.string().trim().min(1).max(600),
});
const review = z.strictObject({
  decision: z.enum(["approved", "rejected"]),
  reason: z.string().trim().min(1).max(600),
});
const lock =
  "SELECT pg_advisory_xact_lock(hashtextextended($1::uuid::text,20))";
@Controller("v1/projects/:p/stock-counts")
export class StockCountController {
  @Get() async list(@Req() req: IncomingMessage, @Param("p") p: string) {
    const actor = await identity(req);
    return transaction(async (db) => {
      await db.query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ");
      const access = await projectCapability(
        db,
        p,
        actor.id,
        "procurement",
        true,
      );
      const stores = (
        await db.query(
          "SELECT code,name,revision FROM current_warehouses WHERE project_id=$1 AND active ORDER BY code",
          [p],
        )
      ).rows;
      const materials = (
        await db.query(
          "SELECT id,code,name,unit,active FROM current_project_materials WHERE project_id=$1 ORDER BY code",
          [p],
        )
      ).rows;
      const lots = (
        await db.query(
          "SELECT warehouse_code,material_id,batch,balance::text,movements::text FROM stock_count_lots WHERE project_id=$1 ORDER BY warehouse_code,material_id,batch",
          [p],
        )
      ).rows;
      const counts = (
        await db.query(
          `SELECT c.id,c.number,c.warehouse_code,c.reference,c.batch,m.code,m.unit,c.expected::text,c.observed::text,c.variance::text,c.notes,
        c.counted_at,u.name counter,r.decision,r.reason,r.reviewed_at,v.name reviewer,c.actor<>$2 eligible_reviewer,
        (coalesce(l.movements,0)<>c.movement_count OR w.revision<>c.warehouse_revision OR NOT w.active) stale
        FROM physical_stock_counts c JOIN materials m ON m.id=c.material_id JOIN "user" u ON u.id=c.actor
        JOIN current_warehouses w ON (w.project_id,w.code)=(c.project_id,c.warehouse_code)
        LEFT JOIN stock_count_lots l ON (l.project_id,l.warehouse_code,l.material_id,l.batch)=(c.project_id,c.warehouse_code,c.material_id,c.batch)
        LEFT JOIN stock_count_reviews r ON r.count_id=c.id LEFT JOIN "user" v ON v.id=r.actor WHERE c.project_id=$1 ORDER BY c.number DESC`,
          [p, actor.id],
        )
      ).rows;
      return {
        manager: hasCapability(access.role, "procurement"),
        stores,
        materials,
        lots,
        counts,
      };
    });
  }
  @Post() async submit(
    @Req() req: IncomingMessage,
    @Param("p") p: string,
    @Body() body: unknown,
  ) {
    const actor = await identity(req),
      { operation, ...v } = observation.parse(body),
      fingerprint = createHash("sha256")
        .update(JSON.stringify(v))
        .digest("hex");
    return transaction(async (db) => {
      const access = await projectCapability(
        db,
        p,
        actor.id,
        "procurement",
        true,
      );
      await db.query(lock, [p]);
      const prior = (
        await db.query(
          "SELECT id,number,fingerprint FROM physical_stock_counts WHERE project_id=$1 AND actor=$2 AND operation=$3",
          [p, actor.id, operation],
        )
      ).rows[0];
      if (prior) {
        if (prior.fingerprint !== fingerprint)
          throw new ConflictException(
            "This retry differs from the recorded count.",
          );
        return { id: prior.id, number: prior.number };
      }
      const saved = (
        await db.query(
          `INSERT INTO physical_stock_counts(id,project_id,number,warehouse_code,warehouse_revision,material_id,batch,reference,expected,movement_count,observed,notes,actor,operation,fingerprint)
        SELECT $2,$1,(SELECT coalesce(max(number),0)+1 FROM physical_stock_counts WHERE project_id=$1),w.code,w.revision,m.id,$6,$7,coalesce(l.balance,0.000),coalesce(l.movements,0),$8,$9,$10,$11,$12
        FROM current_warehouses w JOIN materials m ON m.project_id=w.project_id LEFT JOIN stock_count_lots l ON (l.project_id,l.warehouse_code,l.material_id,l.batch)=(w.project_id,w.code,m.id,$6)
        WHERE w.project_id=$1 AND w.code=$3 AND w.revision=$4 AND w.active AND m.id=$5 AND coalesce(l.movements,0)=$13::bigint RETURNING id,number`,
          [
            p,
            randomUUID(),
            v.warehouse,
            v.warehouseRevision,
            v.material,
            v.batch,
            v.reference,
            v.observed,
            v.notes,
            actor.id,
            operation,
            fingerprint,
            v.expectedMovements,
          ],
        )
      ).rows[0];
      if (!saved)
        throw new ConflictException(
          "Warehouse or lot changed. Refresh and recount before submitting.",
        );
      await audit(
        db,
        access.company_id,
        p,
        actor.id,
        "stock.counted",
        saved.id,
        1,
        { warehouse: v.warehouse, material: v.material, batch: v.batch },
      );
      return saved;
    });
  }
  @Post(":id/review") async decide(
    @Req() req: IncomingMessage,
    @Param("p") p: string,
    @Param("id") rawId: string,
    @Body() body: unknown,
  ) {
    const actor = await identity(req),
      id = z.uuid().parse(rawId),
      v = review.parse(body);
    return transaction(async (db) => {
      const access = await projectCapability(db, p, actor.id, "procurement");
      await db.query(lock, [p]);
      const count = (
        await db.query(
          `SELECT c.actor,c.variance::text,r.decision,r.reason,r.actor reviewer,
        w.revision=c.warehouse_revision AND w.active AND c.movement_count=coalesce(l.movements,0) current
        FROM physical_stock_counts c JOIN current_warehouses w ON (w.project_id,w.code)=(c.project_id,c.warehouse_code)
        LEFT JOIN stock_count_lots l ON (l.project_id,l.warehouse_code,l.material_id,l.batch)=(c.project_id,c.warehouse_code,c.material_id,c.batch)
        LEFT JOIN stock_count_reviews r ON r.count_id=c.id WHERE c.project_id=$1 AND c.id=$2`,
          [p, id],
        )
      ).rows[0];
      if (!count) throw new NotFoundException("Count unavailable.");
      if (count.actor === actor.id)
        throw new ForbiddenException("Another manager must review this count.");
      if (count.decision) {
        if (
          count.decision === v.decision &&
          count.reviewer === actor.id &&
          count.reason === v.reason
        )
          return { id, decision: v.decision };
        throw new ConflictException("The count already has a decision.");
      }
      if (v.decision === "approved" && !count.current)
        throw new ConflictException(
          "The lot or warehouse changed. Reject this count and request a recount.",
        );
      await db.query(
        "INSERT INTO stock_count_reviews(project_id,count_id,actor,decision,reason) VALUES($1,$2,$3,$4,$5)",
        [p, id, actor.id, v.decision, v.reason],
      );
      await audit(
        db,
        access.company_id,
        p,
        actor.id,
        "stock.count." + v.decision,
        id,
        2,
        { variance: count.variance, reason: v.reason },
      );
      return { id, decision: v.decision };
    });
  }
}
