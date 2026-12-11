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
import { z } from "zod";
import { randomUUID, createHash } from "node:crypto";
import type { IncomingMessage } from "node:http";
import { audit, identity, projectCapability, transaction } from "./access.ts";
const quantity = z.string().regex(/^\d{1,12}(\.\d{1,3})?$/);
const input = z.strictObject({
  operation: z.uuid(),
  warehouse: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z0-9][A-Z0-9._-]{0,39}$/),
  warehouseRevision: z.number().int().positive(),
  material: z.uuid(),
  expectedRevision: z.number().int().min(0).max(2147483646),
  minimum: quantity,
  target: quantity,
  enabled: z.boolean(),
  reason: z.string().trim().min(1).max(600),
});
@Controller("v1/projects/:p/reorder")
export class ReorderController {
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
      const rules = (
        await db.query(
          `SELECT warehouse_code,warehouse,material_id,code,unit,revision,minimum::text,target::text,enabled,
        warehouse_active,material_active,on_hand::text,alert,suggested::text FROM warehouse_reorder_status WHERE project_id=$1 ORDER BY alert DESC,warehouse_code,code`,
          [p],
        )
      ).rows;
      const history = hasCapability(access.role, "procurement")
        ? (
            await db.query(
              `SELECT l.warehouse_code,m.code,l.revision,l.minimum::text,l.target::text,l.enabled,l.reason,l.recorded_at,u.name actor
        FROM warehouse_reorder_levels l JOIN materials m ON m.id=l.material_id JOIN "user" u ON u.id=l.actor WHERE l.project_id=$1 ORDER BY l.recorded_at DESC,l.id`,
              [p],
            )
          ).rows
        : [];
      const stores = (
        await db.query(
          "SELECT code,name,revision,active FROM current_warehouses WHERE project_id=$1 ORDER BY code",
          [p],
        )
      ).rows;
      const materials = (
        await db.query(
          "SELECT id,code,name,unit,active FROM current_project_materials WHERE project_id=$1 ORDER BY code",
          [p],
        )
      ).rows;
      return {
        manager: hasCapability(access.role, "procurement"),
        rules,
        history,
        stores,
        materials,
      };
    });
  }
  @Post() async save(
    @Req() req: IncomingMessage,
    @Param("p") p: string,
    @Body() raw: unknown,
  ) {
    const actor = await identity(req),
      { operation, ...v } = input.parse(raw),
      fingerprint = createHash("sha256")
        .update(JSON.stringify(v))
        .digest("hex");
    return transaction(async (db) => {
      const access = await projectCapability(db, p, actor.id, "procurement");
      await db.query(
        "SELECT pg_advisory_xact_lock(hashtextextended($1::uuid::text,20))",
        [p],
      );
      const prior = (
        await db.query(
          "SELECT id,revision,fingerprint FROM warehouse_reorder_levels WHERE project_id=$1 AND actor=$2 AND operation=$3",
          [p, actor.id, operation],
        )
      ).rows[0];
      if (prior) {
        if (prior.fingerprint !== fingerprint)
          throw new ConflictException(
            "This retry differs from the saved reorder level.",
          );
        return { id: prior.id, revision: prior.revision };
      }
      const level = (
        await db.query(
          `INSERT INTO warehouse_reorder_levels(id,project_id,warehouse_code,warehouse_revision,material_id,revision,minimum,target,enabled,reason,actor,operation,fingerprint)
        SELECT $2,$1,w.code,w.revision,m.id,$6::int+1,$7,$8,$9,$10,$11,$12,$13
        FROM current_warehouses w JOIN current_project_materials m ON m.project_id=w.project_id
        LEFT JOIN warehouse_reorder_status s ON (s.project_id,s.warehouse_code,s.material_id)=(w.project_id,w.code,m.id)
        WHERE w.project_id=$1 AND w.code=$3 AND w.revision=$4 AND m.id=$5 AND coalesce(s.revision,0)=$6
          AND ((w.active AND m.active) OR (s.revision IS NOT NULL AND NOT $9::boolean)) RETURNING id,revision`,
          [
            p,
            randomUUID(),
            v.warehouse,
            v.warehouseRevision,
            v.material,
            v.expectedRevision,
            v.minimum,
            v.target,
            v.enabled,
            v.reason,
            actor.id,
            operation,
            fingerprint,
          ],
        )
      ).rows[0];
      if (!level)
        throw new ConflictException(
          "Refresh the warehouse, material and reorder level before saving.",
        );
      await audit(
        db,
        access.company_id,
        p,
        actor.id,
        "warehouse.reorder.revised",
        level.id,
        level.revision,
        {
          warehouse: v.warehouse,
          material: v.material,
          minimum: v.minimum,
          target: v.target,
        },
      );
      return level;
    });
  }
}
