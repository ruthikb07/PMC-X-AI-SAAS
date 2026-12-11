import {
  Body,
  Controller,
  Get,
  Header,
  Param,
  Post,
  Query,
  Req,
} from "@nestjs/common";
import type { IncomingMessage } from "node:http";
import { z } from "zod";
import { audit, identity, projectCapability, transaction } from "./access.ts";
import { boqItem } from "./boq-import.ts";
import { qualityOperation } from "./quality-operation.ts";

const revision = z.int().positive().max(2147483647);
const scope = z.strictObject({
  boqRevision: revision,
  lineCode: boqItem.shape.code,
});
const resource = z.strictObject({
  kind: z.enum(["material", "labour", "equipment", "other"]),
  name: z.string().trim().min(1).max(160),
  unit: boqItem.shape.unit,
  quantity: z
    .string()
    .regex(/^\d{1,12}(\.\d{1,6})?$/)
    .refine((v) => /[1-9]/.test(v)),
  rate: boqItem.shape.rate,
  source: z.string().trim().min(1).max(300),
});
const input = scope.extend({
  expectedRevision: z.int().nonnegative().max(2147483646),
  operation: z.uuid(),
  basis: z.string().trim().min(1).max(800),
  resources: z.array(resource).min(1).max(100),
});

@Controller("v1/projects/:p/rate-analyses")
export class RateAnalysesController {
  @Get()
  @Header("Cache-Control", "private, no-store")
  async history(
    @Req() req: IncomingMessage,
    @Param("p") p: string,
    @Query() query: unknown,
  ) {
    const user = await identity(req);
    return transaction(async (db) => {
      await projectCapability(db, p, user.id, "commercial");
      const v = scope
        .extend({ boqRevision: z.coerce.number().pipe(revision) })
        .parse(query);
      return (
        await db.query(
          `SELECT a.id,a.revision,a.basis,a.resources,a.currency,a.unit,a.quoted_rate,a.analysed_rate,
        a.analysed_rate-a.quoted_rate AS variance,a.recorded_at,u.name AS author
        FROM boq_rate_analyses a JOIN "user" u ON u.id=a.actor
        WHERE a.project_id=$1 AND a.boq_revision=$2 AND a.line_code=$3 ORDER BY a.revision DESC`,
          [p, v.boqRevision, v.lineCode],
        )
      ).rows;
    });
  }

  @Post()
  async record(
    @Req() req: IncomingMessage,
    @Param("p") p: string,
    @Body() body: unknown,
  ) {
    const user = await identity(req);
    return transaction(async (db) => {
      const access = await projectCapability(db, p, user.id, "commercial");
      const v = input.parse(body);
      const op = await qualityOperation(
        db,
        "boq_rate_analyses",
        p,
        user.id,
        v.operation,
        v,
      );
      if (op.existing) return op.existing;
      const row = (
        await db.query(
          `INSERT INTO boq_rate_analyses(project_id,boq_revision,line_code,revision,basis,resources,actor,operation,fingerprint)
         VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id`,
          [
            p,
            v.boqRevision,
            v.lineCode,
            v.expectedRevision + 1,
            v.basis,
            JSON.stringify(v.resources),
            user.id,
            v.operation,
            op.fingerprint,
          ],
        )
      ).rows[0];
      await audit(
        db,
        access.company_id,
        p,
        user.id,
        "boq.rate_analysed",
        row.id,
        v.expectedRevision + 1,
        { lineCode: v.lineCode, boqRevision: String(v.boqRevision) },
      );
      return row;
    });
  }
}
