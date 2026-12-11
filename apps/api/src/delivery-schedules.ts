import { hasCapability } from "../../../packages/contracts/roles.ts";
import {
  Body,
  ConflictException,
  Controller,
  Get,
  Param,
  Post,
  Query,
  Req,
} from "@nestjs/common";
import { createHash } from "node:crypto";
import type { IncomingMessage } from "node:http";
import { z } from "zod";
import type { PoolClient } from "pg";
import type { ScheduledDelivery } from "../../../packages/contracts/views.ts";
import { audit, identity, projectCapability, transaction } from "./access.ts";
const schedule = z.strictObject({
  operation: z.uuid(),
  order: z.uuid(),
  material: z.uuid(),
  expectedRevision: z.int().min(0).max(2147483646),
  reason: z.string().trim().min(1).max(600),
  tranches: z
    .array(
      z.strictObject({
        due: z.iso.date(),
        quantity: z
          .string()
          .regex(/^\d{1,12}(\.\d{1,3})?$/)
          .refine((q) => /[1-9]/.test(q)),
      }),
    )
    .min(1)
    .max(120)
    .refine(
      (rows) => new Set(rows.map((r) => r.due)).size === rows.length,
      "Use each delivery date once.",
    ),
});
export async function scheduledDeliveries(db: PoolClient, project: string) {
  const result = await db.query<ScheduledDelivery>(
    "SELECT order_id,number,supplier,destination,material_id,code,unit,original_due::text,revision,due::text,quantity,fulfilled,accepted_by_due,late_accepted,outstanding,status,line_performance FROM purchase_delivery_performance WHERE project_id=$1 ORDER BY due,number,code",
    [project],
  );
  return result.rows;
}
@Controller("v1/projects/:p/delivery-schedules")
export class DeliverySchedulesController {
  @Get() async register(
    @Req() req: IncomingMessage,
    @Param("p") p: string,
    @Query("includeReceipts") includeReceipts?: string,
  ) {
    const u = await identity(req);
    return transaction(async (db) => {
      await db.query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ");
      const ac = await projectCapability(db, p, u.id, "procurement", true);
      const rows = await scheduledDeliveries(db, p);
      const revisions = (
        await db.query(
          `SELECT s.order_id,h.number,s.material_id,m.code,s.revision,s.tranches,s.reason,u.name author,s.recorded_at FROM delivery_schedules s JOIN purchase_orders h ON h.id=s.order_id JOIN materials m ON m.id=s.material_id JOIN "user" u ON u.id=s.actor WHERE s.project_id=$1 ORDER BY s.recorded_at DESC,s.id`,
          [p],
        )
      ).rows;
      const evidence =
        includeReceipts === "true"
          ? (
              await db.query(
                `SELECT h.id,h.number,h.order_id,l.material_id,h.reference,h.delivery_on::text,h.warehouse_code,l.batch,
          l.accepted::text,l.rejected::text,l.reason FROM goods_receipts h
          JOIN goods_receipt_lines l ON (l.project_id,l.receipt_id)=(h.project_id,h.id)
          WHERE h.project_id=$1 ORDER BY h.delivery_on,h.number,l.material_id,l.batch`,
                [p],
              )
            ).rows
          : undefined;
      return {
        manager: hasCapability(ac.role, "procurement"),
        rows,
        revisions,
        receipts: evidence,
      };
    });
  }
  @Post() async save(
    @Req() req: IncomingMessage,
    @Param("p") p: string,
    @Body() body: unknown,
  ) {
    const u = await identity(req),
      { operation, ...v } = schedule.parse(body);
    v.tranches.sort((a, b) => a.due.localeCompare(b.due));
    const hash = createHash("sha256").update(JSON.stringify(v)).digest("hex");
    return transaction(async (db) => {
      const ac = await projectCapability(db, p, u.id, "procurement");
      await db.query(
        "SELECT pg_advisory_xact_lock(hashtextextended($1::uuid::text,29))",
        [p],
      );
      const prior = (
        await db.query(
          "SELECT id,revision,fingerprint FROM delivery_schedules WHERE project_id=$1 AND actor=$2 AND operation=$3",
          [p, u.id, operation],
        )
      ).rows[0];
      if (prior) {
        if (prior.fingerprint !== hash)
          throw new ConflictException(
            "Schedule retry differs from the saved revision.",
          );
        return { id: prior.id, revision: prior.revision };
      }
      const record = (
        await db.query(
          "INSERT INTO delivery_schedules(project_id,order_id,material_id,revision,tranches,reason,actor,operation,fingerprint) VALUES($1,$2,$3,$4,$5::jsonb,$6,$7,$8,$9) RETURNING id,revision",
          [
            p,
            v.order,
            v.material,
            v.expectedRevision + 1,
            JSON.stringify(v.tranches),
            v.reason,
            u.id,
            operation,
            hash,
          ],
        )
      ).rows[0];
      await audit(
        db,
        ac.company_id,
        p,
        u.id,
        "purchase.delivery.scheduled",
        record.id,
        record.revision,
        { order: v.order, material: v.material },
      );
      return record;
    });
  }
}
