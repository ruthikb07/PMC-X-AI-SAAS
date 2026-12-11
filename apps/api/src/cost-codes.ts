import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Get,
  NotFoundException,
  Param,
  Post,
  Query,
  Req,
} from "@nestjs/common";
import type { IncomingMessage } from "node:http";
import { z } from "zod";
import { audit, identity, projectCapability, transaction } from "./access.ts";
import { qualityOperation } from "./quality-operation.ts";
import { boqItem } from "./boq-import.ts";

const code = boqItem.shape.code;
const expected = z.int().min(0).max(2147483646);
const input = z.strictObject({
  operation: z.uuid(),
  code,
  name: z.string().trim().min(1).max(160),
  description: z.string().trim().max(1000),
  active: z.boolean(),
  expectedRevision: expected,
});
const change = z
  .strictObject({
    operation: z.uuid(),
    boqRevision: z.int().positive(),
    expectedRevision: expected,
    lineCode: code,
    costCode: code.nullable(),
    costCodeRevision: z.int().positive().nullable(),
    reason: z.string().trim().min(1).max(800),
  })
  .refine(
    (v) => (v.costCode === null) === (v.costCodeRevision === null),
    "Select a specific cost-code revision.",
  );
const version = z.coerce.number().int().positive().max(2147483647);

@Controller("v1/projects/:p/cost-codes")
export class CostCodesController {
  @Get() async register(@Req() req: IncomingMessage, @Param("p") p: string) {
    const u = await identity(req);
    return transaction(async (db) => {
      await projectCapability(db, p, u.id, "commercial");
      const codes = (
        await db.query(
          `SELECT c.code,c.revision,c.name,c.description,c.active,c.recorded_at,u.name AS author
      FROM cost_code_revisions c JOIN "user" u ON u.id=c.actor WHERE c.project_id=$1 ORDER BY code,revision DESC`,
          [p],
        )
      ).rows;
      const baselines = (
        await db.query(
          "SELECT b.revision,b.currency,b.total::text FROM boq_versions b JOIN boq_approvals a USING(project_id,revision) WHERE project_id=$1 ORDER BY revision DESC",
          [p],
        )
      ).rows;
      return { codes, baselines };
    });
  }
  @Get("baselines/:b") async baseline(
    @Req() req: IncomingMessage,
    @Param("p") p: string,
    @Param("b") b: string,
    @Query("classification") value?: string,
  ) {
    const u = await identity(req),
      boq = version.parse(b),
      selected =
        value === undefined ? undefined : expected.parse(Number(value));
    return transaction(async (db) => {
      await db.query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ");
      await projectCapability(db, p, u.id, "commercial");
      const base = (
        await db.query(
          "SELECT b.currency,b.total::text FROM boq_versions b JOIN boq_approvals a USING(project_id,revision) WHERE project_id=$1 AND revision=$2",
          [p, boq],
        )
      ).rows[0];
      if (!base) throw new NotFoundException("Approved baseline unavailable.");
      const history = (
        await db.query(
          `SELECT s.revision,s.reason,u.name AS author,s.recorded_at FROM boq_cost_classification_sets s JOIN "user" u ON u.id=s.actor WHERE s.project_id=$1 AND s.boq_revision=$2 ORDER BY s.revision DESC`,
          [p, boq],
        )
      ).rows;
      const latest = history[0]?.revision ?? 0,
        revision = selected ?? latest;
      if (revision > latest)
        throw new NotFoundException("Classification unavailable.");
      const lines = (
        await db.query(
          `SELECT item->>'code' line_code,item->>'description' description,item->>'unit' unit,item->>'amount' amount,
       c.cost_code,c.cost_code_revision,r.name AS cost_name
       FROM boq_versions b CROSS JOIN LATERAL jsonb_array_elements(b.items) WITH ORDINALITY i(item,ord)
       LEFT JOIN boq_cost_classifications c ON (c.project_id,c.boq_revision,c.classification_revision,c.line_code)=($1,$2,$3,item->>'code')
       LEFT JOIN cost_code_revisions r ON (r.project_id,r.code,r.revision)=(c.project_id,c.cost_code,c.cost_code_revision)
       WHERE b.project_id=$1 AND b.revision=$2 ORDER BY ord`,
          [p, boq, revision],
        )
      ).rows;
      const totals = (
        await db.query(
          `SELECT c.cost_code,sum((item->>'amount')::numeric)::numeric(32,2)::text AS amount,
      coalesce(sum(sum((item->>'amount')::numeric)) FILTER (WHERE c.cost_code IS NOT NULL) OVER(),0)::numeric(32,2)::text AS classified
      FROM boq_versions b CROSS JOIN LATERAL jsonb_array_elements(b.items) item LEFT JOIN boq_cost_classifications c
      ON (c.project_id,c.boq_revision,c.classification_revision,c.line_code)=($1,$2,$3,item->>'code')
      WHERE b.project_id=$1 AND b.revision=$2 GROUP BY c.cost_code ORDER BY c.cost_code NULLS LAST`,
          [p, boq, revision],
        )
      ).rows;
      return {
        ...base,
        boq,
        revision,
        latest,
        lines,
        classified: totals[0]?.classified ?? "0.00",
        unclassified:
          totals.find((t) => t.cost_code === null)?.amount ?? "0.00",
        totals: totals.map(({ cost_code, amount }) => ({ cost_code, amount })),
        history,
      };
    });
  }
  @Post() async define(
    @Req() req: IncomingMessage,
    @Param("p") p: string,
    @Body() raw: unknown,
  ) {
    const u = await identity(req),
      v = input.parse(raw);
    return transaction(async (db) => {
      const access = await projectCapability(db, p, u.id, "commercial");
      const op = await qualityOperation(
        db,
        "cost_code_revisions",
        p,
        u.id,
        v.operation,
        v,
      );
      if (op.existing) return op.existing;
      const row = (
        await db.query(
          `INSERT INTO cost_code_revisions(project_id,code,revision,name,description,active,actor,operation,fingerprint) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id`,
          [
            p,
            v.code,
            v.expectedRevision + 1,
            v.name,
            v.description,
            v.active,
            u.id,
            v.operation,
            op.fingerprint,
          ],
        )
      ).rows[0];
      await audit(
        db,
        access.company_id,
        p,
        u.id,
        "cost-code.revised",
        row.id,
        v.expectedRevision + 1,
        { code: v.code },
      );
      return row;
    });
  }
  @Post("classifications") async classify(
    @Req() req: IncomingMessage,
    @Param("p") p: string,
    @Body() raw: unknown,
  ) {
    const u = await identity(req),
      v = change.parse(raw);
    return transaction(async (db) => {
      const access = await projectCapability(db, p, u.id, "commercial");
      const op = await qualityOperation(
        db,
        "boq_cost_classification_sets",
        p,
        u.id,
        v.operation,
        v,
      );
      if (op.existing) return op.existing;
      await db.query(
        "SELECT pg_advisory_xact_lock(hashtextextended($1::uuid::text,71))",
        [p],
      );
      if (v.costCode) {
        const cost = (
          await db.query(
            "SELECT revision,active FROM cost_code_revisions WHERE project_id=$1 AND code=$2 ORDER BY revision DESC LIMIT 1",
            [p, v.costCode],
          )
        ).rows[0];
        if (!cost?.active || cost.revision !== v.costCodeRevision)
          throw new ConflictException("Refresh the current active cost code.");
      }
      const set = (
        await db.query(
          `INSERT INTO boq_cost_classification_sets(project_id,boq_revision,revision,reason,actor,operation,fingerprint)
     VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING id`,
          [
            p,
            v.boqRevision,
            v.expectedRevision + 1,
            v.reason,
            u.id,
            v.operation,
            op.fingerprint,
          ],
        )
      ).rows[0];
      const previous = (
        await db.query(
          `SELECT c.cost_code,c.cost_code_revision FROM boq_versions b CROSS JOIN LATERAL jsonb_array_elements(b.items) item
     LEFT JOIN boq_cost_classifications c ON (c.project_id,c.boq_revision,c.classification_revision,c.line_code)=($1,$2,$3,$4)
     WHERE b.project_id=$1 AND b.revision=$2 AND item->>'code'=$4`,
          [p, v.boqRevision, v.expectedRevision, v.lineCode],
        )
      ).rows[0];
      if (!previous)
        throw new BadRequestException(
          "Choose a line in this approved baseline.",
        );
      if (
        previous.cost_code === v.costCode &&
        previous.cost_code_revision === v.costCodeRevision
      )
        throw new ConflictException(
          "The line already has this classification.",
        );
      await db.query(
        `INSERT INTO boq_cost_classifications(set_id,project_id,boq_revision,classification_revision,line_code,cost_code,cost_code_revision)
     SELECT $1,b.project_id,b.revision,$3::int+1,item->>'code',CASE WHEN item->>'code'=$4 THEN $5 ELSE old.cost_code END,
     CASE WHEN item->>'code'=$4 THEN $6::int ELSE old.cost_code_revision END
     FROM boq_versions b CROSS JOIN LATERAL jsonb_array_elements(b.items) item LEFT JOIN boq_cost_classifications old
     ON (old.project_id,old.boq_revision,old.classification_revision,old.line_code)=($7,$2,$3,item->>'code')
     WHERE b.project_id=$7 AND b.revision=$2`,
        [
          set.id,
          v.boqRevision,
          v.expectedRevision,
          v.lineCode,
          v.costCode,
          v.costCodeRevision,
          p,
        ],
      );
      await audit(
        db,
        access.company_id,
        p,
        u.id,
        "boq.cost-classified",
        set.id,
        v.expectedRevision + 1,
        { line: v.lineCode },
      );
      return set;
    });
  }
}
