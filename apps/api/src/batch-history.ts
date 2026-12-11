import {
  Controller,
  Get,
  NotFoundException,
  Param,
  Query,
  Req,
} from "@nestjs/common";
import { z } from "zod";
import type { IncomingMessage } from "node:http";
import { identity, projectCapability, transaction } from "./access.ts";

const pageKey = z.tuple([
  z.iso.datetime({ precision: 6 }),
  z.enum([
    "receipt",
    "transfer",
    "issue",
    "use",
    "use_reversal",
    "return",
    "count",
    "count_review",
  ]),
  z.uuid(),
]);
const query = z.strictObject({
  batch: z.string().trim().toUpperCase().max(100),
  after: z.string().max(240).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});
@Controller("v1/projects/:p/batch-history")
export class BatchHistoryController {
  @Get() async index(@Req() req: IncomingMessage, @Param("p") project: string) {
    const actor = await identity(req);
    return transaction(async (db) => {
      await projectCapability(db, project, actor.id, "procurement", true);
      return (
        await db.query(
          `SELECT b.material_id,m.code,m.unit,b.batch FROM (
        SELECT material_id,batch FROM goods_receipt_lines WHERE project_id=$1 UNION
        SELECT material_id,batch FROM stock_dispatches WHERE project_id=$1 UNION
        SELECT material_id,batch FROM physical_stock_counts WHERE project_id=$1
        ) b JOIN materials m ON m.id=b.material_id ORDER BY m.code,b.batch`,
          [project],
        )
      ).rows;
    });
  }
  @Get(":material") async read(
    @Req() req: IncomingMessage,
    @Param("p") project: string,
    @Param("material") rawMaterial: string,
    @Query() raw: unknown,
  ) {
    const actor = await identity(req),
      material = z.uuid().parse(rawMaterial),
      { batch, after, limit } = query.parse(raw);
    const cursor = after === undefined ? null : pageKey.parse(after.split("|"));
    return transaction(async (db) => {
      await db.query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ");
      await projectCapability(db, project, actor.id, "procurement", true);
      const item = (
        await db.query(
          `SELECT m.id,m.code,m.unit FROM materials m WHERE m.id=$2 AND m.project_id=$1 AND EXISTS(
        SELECT 1 FROM material_batch_events b WHERE b.project_id=$1 AND b.material_id=$2 AND b.batch=$3)`,
          [project, material, batch],
        )
      ).rows[0];
      if (!item) throw new NotFoundException("Material batch unavailable.");
      const positions = (
        await db.query(
          "SELECT warehouse_code,balance::text FROM warehouse_stock WHERE project_id=$1 AND material_id=$2 AND batch=$3 ORDER BY warehouse_code",
          [project, material, batch],
        )
      ).rows;
      const packages = (
        await db.query(
          `SELECT k.name package_name,i.number,i.reference,i.issued::text,i.installed::text,i.wasted::text,i.returned::text,i.remaining::text
        FROM package_issue_balances i JOIN packages k ON k.id=i.package_id WHERE i.project_id=$1 AND i.material_id=$2 AND i.batch=$3 ORDER BY i.number`,
          [project, material, batch],
        )
      ).rows;
      const rows = (
        await db.query(
          `SELECT e.event_id,e.kind,to_char(e.occurred_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') occurred_at,
        u.name actor,e.reference,e.source_ref,e.origin,e.destination,e.details
        FROM material_batch_events e JOIN "user" u ON u.id=e.actor WHERE e.project_id=$1 AND e.material_id=$2 AND e.batch=$3
        AND ($4::timestamptz IS NULL OR (e.occurred_at,e.kind,e.event_id)<($4::timestamptz,$5::text,$6::uuid))
        ORDER BY e.occurred_at DESC,e.kind DESC,e.event_id DESC LIMIT $7`,
          [
            project,
            material,
            batch,
            cursor?.[0] ?? null,
            cursor?.[1] ?? null,
            cursor?.[2] ?? null,
            limit + 1,
          ],
        )
      ).rows;
      const events = rows.slice(0, limit),
        last = events.at(-1);
      return {
        material: item,
        batch,
        positions,
        packages,
        events,
        next:
          rows.length > limit
            ? [last.occurred_at, last.kind, last.event_id].join("|")
            : null,
      };
    });
  }
}
