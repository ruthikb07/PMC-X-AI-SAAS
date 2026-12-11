import {
  Body,
  ConflictException,
  Controller,
  Get,
  NotFoundException,
  Param,
  Post,
  Req,
} from "@nestjs/common";
import type { IncomingMessage } from "node:http";
import { createHash } from "node:crypto";
import type { PoolClient } from "pg";
import { z } from "zod";
import { audit, identity, projectCapability, transaction } from "./access.ts";
import { boqItem } from "./boq-import.ts";

const percent = z
  .string()
  .regex(/^\d{1,3}(\.\d{1,3})?$/)
  .refine((s) => Number(s) <= 100);
const terms = z.strictObject({
  operation: z.uuid(),
  reference: z.string().trim().toUpperCase().min(1).max(64),
  contractor: z.uuid(),
  contractorRevision: z.number().int().positive(),
  package: z.uuid(),
  revision: z.number().int().positive(),
  contractId: z.uuid().nullable().optional(),
  scope: z.string().trim().min(1).max(2000),
  withholding: z
    .strictObject({
      retentionPercent: percent,
      retentionCap: z
        .string()
        .regex(/^\d{1,18}(\.\d{1,2})?$/)
        .optional(),
      deductionPercent: percent,
      basis: z.string().trim().min(1).max(1000),
    })
    .optional(),
  lines: z
    .array(boqItem.pick({ code: true, quantity: true, rate: true }))
    .min(1)
    .max(500)
    .refine(
      (lines) => new Set(lines.map((l) => l.code)).size === lines.length,
      "Use each BOQ item once per order.",
    ),
});
const decision = z
  .strictObject({
    decision: z.enum(["issued", "withdrawn"]),
    reason: z.string().trim().max(1000).default(""),
  })
  .refine(
    (v) => v.decision === "issued" || !!v.reason,
    "Give a withdrawal reason.",
  );

// The other writers of these records take one of these locks. Always acquire
// the BOQ lock first so an issue sees a consistent baseline and contractor.
async function lockTerms(db: PoolClient, p: string) {
  await db.query(
    "SELECT pg_advisory_xact_lock(hashtextextended($1::uuid::text,5))",
    [p],
  );
  await db.query(
    "SELECT pg_advisory_xact_lock(hashtextextended($1::uuid::text,7))",
    [p],
  );
  await db.query(
    "SELECT pg_advisory_xact_lock(hashtextextended($1::uuid::text,82))",
    [p],
  );
}
async function checkTerms(
  db: PoolClient,
  p: string,
  contractor: string,
  contractorRevision: number,
  revision: number,
) {
  const current = (
    await db.query(
      "SELECT revision,active FROM contractor_revisions WHERE project_id=$1 AND contractor_id=$2 ORDER BY revision DESC LIMIT 1",
      [p, contractor],
    )
  ).rows[0];
  if (!current?.active || current.revision !== contractorRevision)
    throw new ConflictException(
      "Select the current active contractor profile.",
    );
  const baseline = (
    await db.query(
      "SELECT max(revision) revision FROM boq_approvals WHERE project_id=$1",
      [p],
    )
  ).rows[0];
  if (baseline.revision !== revision)
    throw new ConflictException("Use the currently approved BOQ.");
}
const availableItems = `WITH committed AS (
  SELECT l.code,l.unit,sum(l.quantity) AS committed FROM effective_work_order_lines l
  JOIN work_order_decisions d USING(project_id,order_id) WHERE l.project_id=$1 AND d.decision='issued' GROUP BY l.code,l.unit
), baseline AS (
  SELECT b.revision,b.currency,jsonb_array_elements(b.items) item FROM boq_versions b
  WHERE b.project_id=$1 AND b.revision=(SELECT max(revision) FROM boq_approvals WHERE project_id=$1)
) SELECT b.revision,b.currency,item->>'code' code,item->>'description' description,item->>'unit' unit,
  item->>'rate' rate,((item->>'quantity')::numeric-coalesce(c.committed,0))::numeric(16,3) AS remaining
  FROM baseline b LEFT JOIN committed c ON c.code=item->>'code' AND c.unit=item->>'unit'`;
@Controller("v1/projects/:p/work-orders")
export class WorkOrdersController {
  @Get() async list(@Req() req: IncomingMessage, @Param("p") p: string) {
    const user = await identity(req);
    return transaction(async (db) => {
      await db.query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ");
      await projectCapability(db, p, user.id, "commercial");
      const items = (await db.query(availableItems + " ORDER BY code", [p]))
        .rows;
      const contractors = (
        await db.query(
          `SELECT id,name,revision FROM (
        SELECT DISTINCT ON (contractor_id) contractor_id id,name,active,revision FROM contractor_revisions
        WHERE project_id=$1 ORDER BY contractor_id,revision DESC) profiles WHERE active ORDER BY name,id`,
          [p],
        )
      ).rows;
      const contracts = (
        await db.query(
          `SELECT id, reference, title, contractor_id AS contractor, package_id AS package,
            currency, effective_contract_value::text AS effective_value,
            effective_retention_percent::text AS retention_percent,
            effective_retention_cap::text AS retention_cap,
            deduction_percent::text AS deduction_percent,
            deduction_basis
          FROM effective_contractor_contracts
          WHERE project_id=$1 AND status='active'
          ORDER BY reference`,
          [p],
        )
      ).rows;
      const orders = (
        await db.query(
          `SELECT o.id,o.reference,o.scope,o.boq_revision,b.currency,c.name contractor,o.contractor_revision,
        o.contract_id,ct.reference AS contract_reference,
        o.retention_percent,o.retention_cap,o.deduction_percent,o.deduction_basis,
        pkg.name package,coalesce(d.decision,'draft') status,d.reason,o.recorded_at,d.decided_at,
        sum(l.amount)::text total,sum(e.amount)::text effective_total,max(e.version) variation_version,
        jsonb_agg(jsonb_build_object('code',l.code,'description',l.description,'unit',l.unit,
        'quantity',l.quantity::text,'rate',l.rate::text,'amount',l.amount::text,'effectiveQuantity',e.quantity::text,
        'effectiveRate',e.rate::text,'effectiveAmount',e.amount::text) ORDER BY l.code) lines
        FROM work_orders o JOIN work_order_lines l ON (l.project_id,l.order_id)=(o.project_id,o.id)
        JOIN effective_work_order_lines e ON (e.project_id,e.order_id,e.code)=(l.project_id,l.order_id,l.code)
        JOIN boq_versions b ON (b.project_id,b.revision)=(o.project_id,o.boq_revision)
        JOIN contractor_revisions c ON (c.project_id,c.contractor_id,c.revision)=(o.project_id,o.contractor_id,o.contractor_revision)
        JOIN packages pkg ON (pkg.project_id,pkg.id)=(o.project_id,o.package_id)
        LEFT JOIN contractor_contracts ct ON (ct.project_id,ct.id)=(o.project_id,o.contract_id)
        LEFT JOIN work_order_decisions d ON (d.project_id,d.order_id)=(o.project_id,o.id)
        WHERE o.project_id=$1 GROUP BY o.id,b.currency,c.name,ct.reference,pkg.name,d.decision,d.reason,d.decided_at ORDER BY o.recorded_at DESC,o.id`,
          [p],
        )
      ).rows;
      const totals = (
        await db.query(
          `SELECT b.currency,sum(l.amount)::text amount FROM work_order_decisions d
        JOIN effective_work_order_lines l USING(project_id,order_id) JOIN work_orders o ON o.id=d.order_id
        JOIN boq_versions b ON (b.project_id,b.revision)=(o.project_id,o.boq_revision)
        WHERE d.project_id=$1 AND d.decision='issued' GROUP BY b.currency`,
          [p],
        )
      ).rows;
      return { items, contractors, contracts, orders, totals };
    });
  }
  @Post() async draft(
    @Req() req: IncomingMessage,
    @Param("p") p: string,
    @Body() body: unknown,
  ) {
    const user = await identity(req),
      { operation, ...v } = terms.parse(body);
    const fingerprint = createHash("sha256")
      .update(JSON.stringify(v))
      .digest("hex");
    return transaction(async (db) => {
      const ac = await projectCapability(db, p, user.id, "commercial");
      await lockTerms(db, p);
      const replay = (
        await db.query(
          "SELECT id,fingerprint FROM work_orders WHERE project_id=$1 AND actor=$2 AND operation=$3",
          [p, user.id, operation],
        )
      ).rows[0];
      if (replay) {
        if (replay.fingerprint !== fingerprint)
          throw new ConflictException(
            "Operation already used for different terms.",
          );
        return { id: replay.id };
      }
      await checkTerms(db, p, v.contractor, v.contractorRevision, v.revision);
      let inheritedWithholding = v.withholding;
      if (v.contractId && !inheritedWithholding) {
        const ct = (
          await db.query(
            `SELECT effective_retention_percent::text AS retention_percent,
              effective_retention_cap::text AS retention_cap,
              deduction_percent::text AS deduction_percent,
              deduction_basis
            FROM effective_contractor_contracts
            WHERE project_id=$1 AND id=$2 AND status='active'`,
            [p, v.contractId],
          )
        ).rows[0];
        if (ct) {
          inheritedWithholding = {
            retentionPercent: ct.retention_percent,
            retentionCap: ct.retention_cap,
            deductionPercent: ct.deduction_percent,
            basis: ct.deduction_basis,
          };
        }
      }
      const { id } = (
        await db.query(
          `INSERT INTO work_orders(project_id,reference,contractor_id,contractor_revision,package_id,boq_revision,contract_id,scope,actor,operation,fingerprint,line_count,
        retention_percent,retention_cap,deduction_percent,deduction_basis)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16) RETURNING id`,
          [
            p,
            v.reference,
            v.contractor,
            v.contractorRevision,
            v.package,
            v.revision,
            v.contractId ?? null,
            v.scope,
            user.id,
            operation,
            fingerprint,
            v.lines.length,
            inheritedWithholding?.retentionPercent,
            inheritedWithholding?.retentionCap,
            inheritedWithholding?.deductionPercent,
            inheritedWithholding?.basis,
          ],
        )
      ).rows[0];
      const lines = await db.query(
        `INSERT INTO work_order_lines(project_id,order_id,code,description,unit,quantity,rate)
        SELECT $1,$2,a.code,a.description,a.unit,requested.quantity,requested.rate FROM (` +
          availableItems +
          `) a
        JOIN jsonb_to_recordset($3::jsonb) requested(code text,quantity numeric,rate numeric) ON requested.code=a.code
        WHERE requested.quantity<=a.remaining`,
        [p, id, JSON.stringify(v.lines)],
      );
      if (lines.rowCount !== v.lines.length)
        throw new ConflictException(
          "Each line must fit the remaining approved BOQ quantity.",
        );
      await audit(db, ac.company_id, p, user.id, "work-order.drafted", id, 1, {
        reference: v.reference,
      });
      return { id };
    });
  }
  @Post(":id/decision") async decide(
    @Req() req: IncomingMessage,
    @Param("p") p: string,
    @Param("id") raw: string,
    @Body() body: unknown,
  ) {
    const user = await identity(req),
      id = z.uuid().parse(raw),
      v = decision.parse(body);
    return transaction(async (db) => {
      const ac = await projectCapability(db, p, user.id, "commercial");
      await lockTerms(db, p);
      const order = (
        await db.query(
          "SELECT * FROM work_orders WHERE project_id=$1 AND id=$2",
          [p, id],
        )
      ).rows[0];
      if (!order) throw new NotFoundException("Work order unavailable.");
      const prior = (
        await db.query(
          "SELECT decision,reason,actor FROM work_order_decisions WHERE project_id=$1 AND order_id=$2",
          [p, id],
        )
      ).rows[0];
      if (prior) {
        if (
          prior.actor !== user.id ||
          prior.decision !== v.decision ||
          prior.reason !== v.reason
        )
          throw new ConflictException(
            "This work order already has a decision.",
          );
        return { id, status: prior.decision };
      }
      if (v.decision === "issued") {
        await checkTerms(
          db,
          p,
          order.contractor_id,
          order.contractor_revision,
          order.boq_revision,
        );
        const invalid = await db.query(
          "SELECT l.code FROM work_order_lines l LEFT JOIN (" +
            availableItems +
            ") a ON a.code=l.code AND a.unit=l.unit WHERE l.project_id=$1 AND l.order_id=$2 AND (a.code IS NULL OR l.quantity>a.remaining) LIMIT 1",
          [p, id],
        );
        if (invalid.rowCount)
          throw new ConflictException(
            "Issued orders already use the remaining quantity for " +
              invalid.rows[0].code +
              ".",
          );
      }
      await db.query(
        "INSERT INTO work_order_decisions(project_id,order_id,decision,reason,actor) VALUES($1,$2,$3,$4,$5)",
        [p, id, v.decision, v.reason, user.id],
      );
      await audit(
        db,
        ac.company_id,
        p,
        user.id,
        "work-order." + v.decision,
        id,
        1,
        { reference: order.reference },
      );
      return { id, status: v.decision };
    });
  }
}
