import { hasCapability } from "../../../packages/contracts/roles.ts";
import {
  Body,
  ConflictException,
  Controller,
  Get,
  Param,
  Post,
  Req,
} from "@nestjs/common";
import { createHash, randomUUID } from "node:crypto";
import type { IncomingMessage } from "node:http";
import { z } from "zod";
import { identity, projectCapability, transaction, audit } from "./access.ts";
import { scheduledDeliveries } from "./delivery-schedules.ts";
const code = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z0-9][A-Z0-9._-]{0,39}$/);
const warehouse = z.strictObject({
  operation: z.uuid(),
  code,
  expectedRevision: z.number().int().min(0).max(2147483646),
  name: z.string().trim().min(1).max(140),
  location: z.string().trim().min(1).max(300),
  active: z.boolean(),
});
const qty = z.string().regex(/^\d{1,12}(\.\d{1,3})?$/);
const line = z
  .strictObject({
    material: z.uuid(),
    batch: z.string().trim().toUpperCase().max(100),
    accepted: qty,
    rejected: qty,
    reason: z.string().trim().max(600),
  })
  .refine(
    (l) => /[1-9]/.test(l.accepted + l.rejected),
    "Enter delivered quantities.",
  )
  .refine(
    (l) => !/[1-9]/.test(l.rejected) || !!l.reason,
    "Explain the rejected quantity.",
  );
const receipt = z.strictObject({
  operation: z.uuid(),
  order: z.uuid(),
  warehouse: code,
  warehouseRevision: z.number().int().positive(),
  reference: z.string().trim().min(1).max(140),
  deliveryOn: z.iso.date(),
  lines: z
    .array(line)
    .min(1)
    .max(200)
    .refine(
      (rows) =>
        new Set(rows.map((l) => l.material + ":" + l.batch)).size ===
        rows.length,
      "Use each material and batch once.",
    ),
});
const hash = (v: unknown) =>
  createHash("sha256").update(JSON.stringify(v)).digest("hex");
const lock =
  "SELECT pg_advisory_xact_lock(hashtextextended($1::uuid::text,20))";
@Controller("v1/projects/:p/receiving")
export class ReceivingController {
  @Get() async list(@Req() req: IncomingMessage, @Param("p") p: string) {
    const u = await identity(req);
    return transaction(async (db) => {
      await db.query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ");
      const ac = await projectCapability(db, p, u.id, "procurement", true);
      const warehouses = (
        await db.query(
          "SELECT code,revision,name,location,active FROM current_warehouses WHERE project_id=$1 ORDER BY code",
          [p],
        )
      ).rows;
      const orders = (
        await db.query(
          `SELECT order_id id,number,supplier,destination,delivery_on::text,issued_on::text,
  jsonb_agg(jsonb_build_object('material',material_id,'code',code,'name',name,'specification',specification,'revision',revision,'unit',unit,
  'ordered',ordered::text,'accepted',accepted::text,'rejected',rejected::text,'remaining',remaining::text) ORDER BY code) lines
  FROM purchase_delivery_lines WHERE project_id=$1 GROUP BY order_id,number,supplier,destination,delivery_on,issued_on ORDER BY number DESC`,
          [p],
        )
      ).rows;
      const receipts = (
        await db.query(
          `SELECT h.id,h.number,h.reference,h.delivery_on::text,p.number order_number,h.warehouse_code,w.name warehouse_name,u.name receiver,
 jsonb_agg(jsonb_build_object('code',m.code,'unit',m.unit,'batch',l.batch,'accepted',l.accepted::text,'rejected',l.rejected::text,'reason',l.reason) ORDER BY m.code,l.batch) lines
 FROM goods_receipts h JOIN goods_receipt_lines l ON l.receipt_id=h.id JOIN materials m ON m.id=l.material_id JOIN purchase_orders p ON p.id=h.order_id
 JOIN warehouse_revisions w ON (w.project_id,w.code,w.revision)=(h.project_id,h.warehouse_code,h.warehouse_revision)
 JOIN "user" u ON u.id=h.actor WHERE h.project_id=$1 GROUP BY h.id,p.number,w.name,u.name ORDER BY h.number DESC`,
          [p],
        )
      ).rows;
      const stock = (
        await db.query(
          "SELECT s.warehouse_code,m.code,m.unit,s.batch,s.balance::text FROM warehouse_stock s JOIN materials m ON m.id=s.material_id WHERE s.project_id=$1 ORDER BY s.warehouse_code,m.code,s.batch",
          [p],
        )
      ).rows;
      return {
        manager: hasCapability(ac.role, "procurement"),
        schedule: {
          asOf: (
            await db.query("SELECT transaction_timestamp() AS stamp")
          ).rows[0].stamp.toISOString(),
          rows: await scheduledDeliveries(db, p),
        },
        warehouses,
        orders,
        receipts,
        stock,
      };
    });
  }
  @Post("warehouses") async store(
    @Req() req: IncomingMessage,
    @Param("p") p: string,
    @Body() raw: unknown,
  ) {
    const u = await identity(req),
      { operation, ...v } = warehouse.parse(raw),
      digest = hash(v);
    return transaction(async (db) => {
      const ac = await projectCapability(db, p, u.id, "procurement");
      await db.query(lock, [p]);
      const old = (
        await db.query(
          "SELECT code,revision,fingerprint FROM warehouse_revisions WHERE project_id=$1 AND actor=$2 AND operation=$3",
          [p, u.id, operation],
        )
      ).rows[0];
      if (old) {
        if (old.fingerprint !== digest)
          throw new ConflictException(
            "This operation recorded other warehouse details.",
          );
        return { code: old.code, revision: old.revision };
      }
      const current = (
        await db.query(
          "SELECT revision FROM current_warehouses WHERE project_id=$1 AND code=$2",
          [p, v.code],
        )
      ).rows[0];
      if ((current?.revision ?? 0) !== v.expectedRevision)
        throw new ConflictException("Warehouse changed. Reload before saving.");
      const revision = v.expectedRevision + 1;
      await db.query(
        "INSERT INTO warehouse_revisions(project_id,code,revision,name,location,active,actor,operation,fingerprint) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)",
        [
          p,
          v.code,
          revision,
          v.name,
          v.location,
          v.active,
          u.id,
          operation,
          digest,
        ],
      );
      await audit(
        db,
        ac.company_id,
        p,
        u.id,
        "warehouse.recorded",
        operation,
        revision,
        { code: v.code },
      );
      return { code: v.code, revision };
    });
  }
  @Post() async receive(
    @Req() req: IncomingMessage,
    @Param("p") p: string,
    @Body() raw: unknown,
  ) {
    const u = await identity(req),
      { operation, ...v } = receipt.parse(raw);
    v.lines.sort(
      (a, b) =>
        a.material.localeCompare(b.material) || a.batch.localeCompare(b.batch),
    );
    const digest = hash(v);
    return transaction(async (db) => {
      const ac = await projectCapability(db, p, u.id, "procurement", true);
      await db.query(lock, [p]);
      const old = (
        await db.query(
          "SELECT id,number,fingerprint FROM goods_receipts WHERE project_id=$1 AND actor=$2 AND operation=$3",
          [p, u.id, operation],
        )
      ).rows[0];
      if (old) {
        if (old.fingerprint !== digest)
          throw new ConflictException(
            "Receipt retry differs from the posted delivery.",
          );
        return { id: old.id, number: old.number };
      }
      const wh = await db.query(
        "SELECT 1 FROM current_warehouses WHERE project_id=$1 AND code=$2 AND revision=$3 AND active",
        [p, v.warehouse, v.warehouseRevision],
      );
      if (!wh.rowCount)
        throw new ConflictException(
          "Warehouse revised or inactive. Select its current revision.",
        );
      const valid = await db.query(
        `WITH posted AS (SELECT material,sum(accepted+rejected) quantity FROM jsonb_to_recordset($3::jsonb) l(material uuid,accepted numeric,rejected numeric) GROUP BY material)
 SELECT count(*) total,count(q.material_id) FILTER(WHERE posted.quantity<=q.remaining AND $4::date BETWEEN q.issued_on AND (now() AT TIME ZONE 'UTC')::date) valid FROM posted
 LEFT JOIN purchase_delivery_lines q ON q.project_id=$1 AND q.order_id=$2 AND q.material_id=posted.material`,
        [p, v.order, JSON.stringify(v.lines), v.deliveryOn],
      );
      if (valid.rows[0].valid !== valid.rows[0].total)
        throw new ConflictException(
          "Check the issued order, delivery date and remaining quantities.",
        );
      const id = randomUUID();
      await db.query(
        `INSERT INTO goods_receipt_lines(project_id,receipt_id,material_id,batch,accepted,rejected,reason)
 SELECT $1,$2,material,batch,accepted,rejected,reason FROM jsonb_to_recordset($3::jsonb) l(material uuid,batch text,accepted numeric,rejected numeric,reason text)`,
        [p, id, JSON.stringify(v.lines)],
      );
      const saved = (
        await db.query(
          `INSERT INTO goods_receipts(id,project_id,number,order_id,warehouse_code,warehouse_revision,reference,delivery_on,actor,operation,fingerprint)
 SELECT $2,$1,coalesce(max(number),0)+1,$3,$4,$5,$6,$7,$8,$9,$10 FROM goods_receipts WHERE project_id=$1 RETURNING id,number`,
          [
            p,
            id,
            v.order,
            v.warehouse,
            v.warehouseRevision,
            v.reference,
            v.deliveryOn,
            u.id,
            operation,
            digest,
          ],
        )
      ).rows[0];
      await audit(db, ac.company_id, p, u.id, "goods.received", id, 1, {
        order: v.order,
        warehouse: v.warehouse,
      });
      return saved;
    });
  }
}
