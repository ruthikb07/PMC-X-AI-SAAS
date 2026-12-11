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
import { audit, identity, projectCapability, transaction } from "./access.ts";

const store = z.strictObject({
  code: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z0-9][A-Z0-9._-]{0,39}$/),
  revision: z.number().int().positive(),
});
const shared = {
  operation: z.uuid(),
  source: store,
  material: z.uuid(),
  batch: z.string().trim().toUpperCase().max(100),
  quantity: z
    .string()
    .regex(/^\d{1,12}(\.\d{1,3})?$/)
    .refine((v) => /[1-9]/.test(v)),
  reference: z.string().trim().min(1).max(140),
};
const dispatch = z.discriminatedUnion("kind", [
  z.strictObject({ ...shared, kind: z.literal("issue"), package: z.uuid() }),
  z.strictObject({
    ...shared,
    kind: z.literal("transfer"),
    destination: store,
  }),
]);

@Controller("v1/projects/:p/stock-dispatches")
export class StockDispatchController {
  @Get() async register(@Req() req: IncomingMessage, @Param("p") p: string) {
    const u = await identity(req);
    return transaction(async (db) => {
      await db.query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ");
      await projectCapability(db, p, u.id, "procurement", true);
      const stores = (
        await db.query(
          "SELECT code,name,revision FROM current_warehouses WHERE project_id=$1 AND active ORDER BY code",
          [p],
        )
      ).rows;
      const packages = (
        await db.query(
          "SELECT id,name FROM packages WHERE project_id=$1 ORDER BY name",
          [p],
        )
      ).rows;
      const lots = (
        await db.query(
          `SELECT s.warehouse_code,s.material_id,m.code,m.unit,s.batch,s.balance::text
        FROM warehouse_stock s JOIN materials m ON m.id=s.material_id WHERE s.project_id=$1 ORDER BY s.warehouse_code,m.code,s.batch`,
          [p],
        )
      ).rows;
      const postings = (
        await db.query(
          `SELECT d.number,d.kind,d.source_code,d.destination_code,k.name package_name,
        m.code,m.unit,d.batch,d.quantity::text,d.reference,d.posted_at,u.name actor
        FROM stock_dispatches d JOIN materials m ON m.id=d.material_id JOIN "user" u ON u.id=d.actor
        LEFT JOIN packages k ON k.id=d.package_id WHERE d.project_id=$1 ORDER BY d.number DESC`,
          [p],
        )
      ).rows;
      return { stores, packages, lots, postings };
    });
  }
  @Post() async post(
    @Req() req: IncomingMessage,
    @Param("p") p: string,
    @Body() body: unknown,
  ) {
    const u = await identity(req);
    const { operation, ...v } = dispatch.parse(body);
    const dest = v.kind === "transfer" ? v.destination : null;
    const digest = createHash("sha256").update(JSON.stringify(v)).digest("hex");
    return transaction(async (db) => {
      const ac = await projectCapability(db, p, u.id, "procurement", true);
      await db.query(
        "SELECT pg_advisory_xact_lock(hashtextextended($1::uuid::text,20))",
        [p],
      );
      const prior = (
        await db.query(
          "SELECT id,number,fingerprint FROM stock_dispatches WHERE project_id=$1 AND actor=$2 AND operation=$3",
          [p, u.id, operation],
        )
      ).rows[0];
      if (prior) {
        if (prior.fingerprint !== digest)
          throw new ConflictException(
            "The retry differs from the posted stock movement.",
          );
        return { id: prior.id, number: prior.number };
      }
      if (dest?.code === v.source.code)
        throw new ConflictException(
          "Select a different destination warehouse.",
        );
      const valid = await db.query(
        `SELECT 1 FROM warehouse_stock s JOIN current_warehouses w ON (w.project_id,w.code)=(s.project_id,s.warehouse_code)
        WHERE s.project_id=$1 AND s.warehouse_code=$2 AND w.active AND w.revision=$3 AND s.material_id=$4 AND s.batch=$5 AND s.balance>=$6
        AND ($7::text IS NULL OR EXISTS(SELECT 1 FROM current_warehouses WHERE project_id=$1 AND code=$7 AND revision=$8 AND active))`,
        [
          p,
          v.source.code,
          v.source.revision,
          v.material,
          v.batch,
          v.quantity,
          dest?.code ?? null,
          dest?.revision ?? null,
        ],
      );
      if (!valid.rowCount)
        throw new ConflictException(
          "Stock or warehouse details changed. Refresh and check the available lot quantity.",
        );
      const saved = (
        await db.query(
          `INSERT INTO stock_dispatches(project_id,id,number,kind,source_code,source_revision,destination_code,destination_revision,package_id,material_id,batch,quantity,reference,actor,operation,fingerprint)
        SELECT $1,$2,coalesce(max(number),0)+1,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15 FROM stock_dispatches WHERE project_id=$1 RETURNING id,number`,
          [
            p,
            randomUUID(),
            v.kind,
            v.source.code,
            v.source.revision,
            dest?.code ?? null,
            dest?.revision ?? null,
            v.kind === "issue" ? v.package : null,
            v.material,
            v.batch,
            v.quantity,
            v.reference,
            u.id,
            operation,
            digest,
          ],
        )
      ).rows[0];
      await audit(db, ac.company_id, p, u.id, "stock." + v.kind, saved.id, 1, {
        source: v.source.code,
        material: v.material,
        batch: v.batch,
        quantity: v.quantity,
      });
      return saved;
    });
  }
}
