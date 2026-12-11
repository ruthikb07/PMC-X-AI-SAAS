import {
  Body,
  ConflictException,
  Controller,
  ForbiddenException,
  Get,
  Header,
  NotFoundException,
  Param,
  Post,
  Req,
} from "@nestjs/common";
import type { IncomingMessage } from "node:http";
import type { PoolClient } from "pg";
import { z } from "zod";
import { audit, identity, projectCapability, transaction } from "./access.ts";
import { boqItem } from "./boq-import.ts";
import { qualityOperation } from "./quality-operation.ts";

const percent = z.string().regex(/^(100(\.0{1,3})?|\d{1,2}(\.\d{1,3})?)$/);
const reasonText = z.string().trim().min(1).max(1600);
const version = z.int().min(0).max(2147483646);

const lineInput = z
  .strictObject({
    code: boqItem.shape.code,
    description: boqItem.shape.description,
    unit: boqItem.shape.unit,
    quantity: boqItem.shape.quantity,
    rate: boqItem.shape.rate,
    costCode: boqItem.shape.code.nullable().optional(),
    costCodeRevision: z.int().positive().nullable().optional(),
    rateAnalysisRevision: z.int().positive().nullable().optional(),
  })
  .refine(
    (v) => (v.costCode == null) === (v.costCodeRevision == null),
    "Select a specific cost-code revision.",
  );

const submission = z
  .strictObject({
    operation: z.uuid(),
    expectedRevision: version,
    boqRevision: z.int().positive(),
    title: z.string().trim().min(1).max(200),
    basis: reasonText,
    indirectPercent: percent.default("0"),
    contingencyPercent: percent.default("0"),
    document: z.uuid(),
    documentRevision: z.int().positive(),
    lines: z.array(lineInput).min(1).max(5000),
  })
  .refine(
    (v) => new Set(v.lines.map((l) => l.code)).size === v.lines.length,
    "Use each item code once per estimate.",
  );

const reviewInput = z.strictObject({
  operation: z.uuid(),
  decision: z.enum(["approved", "returned"]),
  reason: reasonText,
});

async function lockEstimate(db: PoolClient, p: string) {
  await db.query(
    "SELECT pg_advisory_xact_lock(hashtextextended($1::uuid::text,71))",
    [p],
  );
  await db.query(
    "SELECT pg_advisory_xact_lock(hashtextextended($1::uuid::text,81))",
    [p],
  );
}

@Controller("v1/projects/:p/estimates")
export class ProjectEstimatesController {
  @Get()
  @Header("Cache-Control", "private, no-store")
  async register(@Req() req: IncomingMessage, @Param("p") p: string) {
    const user = await identity(req);
    return transaction(async (db) => {
      await db.query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ");
      await projectCapability(db, p, user.id, "commercial");

      const boqBaselines = (
        await db.query(
          `SELECT v.revision, v.currency, v.total::text,
            (SELECT jsonb_agg(jsonb_build_object(
              'code', item->>'code',
              'description', item->>'description',
              'unit', item->>'unit',
              'quantity', item->>'quantity',
              'rate', item->>'rate',
              'costCode', cl.cost_code,
              'costCodeRevision', cl.cost_code_revision,
              'latestRateAnalysisRevision', ra.revision,
              'analysedRate', ra.analysed_rate::text
            ) ORDER BY ord)
            FROM jsonb_array_elements(v.items) WITH ORDINALITY x(item, ord)
            LEFT JOIN LATERAL (
              SELECT c.cost_code, c.cost_code_revision
              FROM boq_cost_classification_sets s
              JOIN boq_cost_classifications c ON (c.project_id,c.set_id) = (s.project_id,s.id)
              WHERE s.project_id = v.project_id AND s.boq_revision = v.revision AND c.line_code = item->>'code'
              ORDER BY s.revision DESC LIMIT 1
            ) cl ON true
            LEFT JOIN LATERAL (
              SELECT r.revision, r.analysed_rate
              FROM boq_rate_analyses r
              WHERE r.project_id = v.project_id AND r.boq_revision = v.revision AND r.line_code = item->>'code'
              ORDER BY r.revision DESC LIMIT 1
            ) ra ON true) AS items
          FROM boq_versions v
          JOIN boq_approvals a ON (a.project_id,a.revision) = (v.project_id,v.revision)
          WHERE v.project_id = $1
          ORDER BY v.revision DESC`,
          [p],
        )
      ).rows;

      const codes = (
        await db.query(
          `SELECT code, revision, name FROM (
            SELECT DISTINCT ON (code) code, revision, name, active
            FROM cost_code_revisions WHERE project_id = $1 ORDER BY code, revision DESC
          ) c WHERE active ORDER BY code`,
          [p],
        )
      ).rows;

      const documents = (
        await db.query(
          `SELECT d.id, d.name, max(r.revision) AS revision
          FROM documents d JOIN document_revisions r ON (r.project_id,r.document_id) = (d.project_id,d.id)
          WHERE d.project_id = $1 GROUP BY d.id ORDER BY d.name, d.id`,
          [p],
        )
      ).rows;

      const approvedBudget =
        (
          await db.query(
            `SELECT b.revision, b.currency, b.total::text
            FROM project_budget_proposals b
            JOIN project_budget_reviews r ON (r.project_id,r.proposal_id) = (b.project_id,b.id)
            WHERE b.project_id = $1 AND r.decision = 'approved'
            ORDER BY b.revision DESC LIMIT 1`,
            [p],
          )
        ).rows[0] ?? null;

      const estimates = (
        await db.query(
          `SELECT e.id, e.revision, e.boq_revision AS "boqRevision", e.currency, e.title, e.basis,
            e.indirect_percent::text AS "indirectPercent",
            e.contingency_percent::text AS "contingencyPercent",
            e.direct_total::text AS "directTotal",
            e.indirect_amount::text AS "indirectAmount",
            e.contingency_amount::text AS "contingencyAmount",
            e.grand_total::text AS "grandTotal",
            e.lines, e.document_id AS document, e.document_revision AS "documentRevision",
            d.name AS "documentName", e.actor, u.name AS preparer,
            e.submitted_at::text AS "submittedAt",
            e.status, rev.name AS reviewer, e.review_reason AS "reviewReason",
            e.reviewed_at::text AS "reviewedAt"
          FROM project_estimate_register e
          JOIN documents d ON (d.project_id,d.id) = (e.project_id,e.document_id)
          JOIN "user" u ON u.id = e.actor
          LEFT JOIN "user" rev ON rev.id = e.reviewer
          WHERE e.project_id = $1
          ORDER BY e.revision DESC`,
          [p],
        )
      ).rows;

      return {
        viewer: user.id,
        boqBaselines,
        codes,
        documents,
        approvedBudget,
        estimates,
      };
    });
  }

  @Post()
  async submit(
    @Req() req: IncomingMessage,
    @Param("p") p: string,
    @Body() raw: unknown,
  ) {
    const user = await identity(req);
    const v = submission.parse(raw);
    return transaction(async (db) => {
      const ac = await projectCapability(db, p, user.id, "commercial");
      await lockEstimate(db, p);
      const op = await qualityOperation(
        db,
        "project_estimates",
        p,
        user.id,
        v.operation,
        v,
      );
      if (op.existing) return op.existing;

      const latest = (
        await db.query(
          "SELECT revision, status FROM project_estimate_register WHERE project_id=$1 ORDER BY revision DESC LIMIT 1",
          [p],
        )
      ).rows[0];
      if (
        (latest?.revision ?? 0) !== v.expectedRevision ||
        (latest && latest.status === "submitted")
      ) {
        throw new ConflictException(
          "Refresh or review the pending project estimate first.",
        );
      }

      const boq = (
        await db.query(
          `SELECT v.currency FROM boq_versions v JOIN boq_approvals a ON (a.project_id,a.revision)=(v.project_id,v.revision)
          WHERE v.project_id=$1 AND v.revision=$2`,
          [p, v.boqRevision],
        )
      ).rows[0];
      if (!boq) {
        throw new ConflictException(
          "Select an approved BOQ baseline revision.",
        );
      }

      const priced = (
        await db.query(
          `WITH lines AS (
            SELECT l.code, l.description, l.unit, l.quantity, l.rate,
              round(l.quantity::numeric * l.rate::numeric, 2) AS amount,
              l."costCode", l."costCodeRevision", l."rateAnalysisRevision"
            FROM jsonb_to_recordset($1::jsonb) AS l(
              code text, description text, unit text, quantity text, rate text,
              "costCode" text, "costCodeRevision" integer, "rateAnalysisRevision" integer
            )
          ),
          totals AS (
            SELECT coalesce(sum(amount),0)::numeric(32,2) AS direct_total FROM lines
          )
          SELECT
            jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
              'code', lines.code,
              'description', lines.description,
              'unit', lines.unit,
              'quantity', lines.quantity,
              'rate', lines.rate,
              'amount', lines.amount::numeric(32,2)::text,
              'costCode', lines."costCode",
              'costCodeRevision', lines."costCodeRevision",
              'rateAnalysisRevision', lines."rateAnalysisRevision"
            )) ORDER BY lines.code) AS computed_lines,
            t.direct_total::text AS "directTotal",
            round(t.direct_total * $2::numeric / 100, 2)::numeric(32,2)::text AS "indirectAmount",
            round((t.direct_total + round(t.direct_total * $2::numeric / 100, 2)) * $3::numeric / 100, 2)::numeric(32,2)::text AS "contingencyAmount",
            (t.direct_total + round(t.direct_total * $2::numeric / 100, 2)
              + round((t.direct_total + round(t.direct_total * $2::numeric / 100, 2)) * $3::numeric / 100, 2))::numeric(32,2)::text AS "grandTotal"
          FROM lines CROSS JOIN totals t
          GROUP BY t.direct_total`,
          [JSON.stringify(v.lines), v.indirectPercent, v.contingencyPercent],
        )
      ).rows[0];

      const {
        rows: [saved],
      } = await db.query(
        `INSERT INTO project_estimates(
          project_id, revision, boq_revision, currency, title, basis,
          indirect_percent, contingency_percent, lines,
          direct_total, indirect_amount, contingency_amount, grand_total,
          document_id, document_revision, actor, operation, fingerprint
        ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18)
        RETURNING id`,
        [
          p,
          v.expectedRevision + 1,
          v.boqRevision,
          boq.currency,
          v.title,
          v.basis,
          v.indirectPercent,
          v.contingencyPercent,
          JSON.stringify(priced.computed_lines),
          priced.directTotal,
          priced.indirectAmount,
          priced.contingencyAmount,
          priced.grandTotal,
          v.document,
          v.documentRevision,
          user.id,
          v.operation,
          op.fingerprint,
        ],
      );

      await audit(
        db,
        ac.company_id,
        p,
        user.id,
        "estimate.submitted",
        saved.id,
        v.expectedRevision + 1,
        { boqRevision: String(v.boqRevision), grandTotal: priced.grandTotal },
      );
      return saved;
    });
  }

  @Post(":id/review")
  async decide(
    @Req() req: IncomingMessage,
    @Param("p") p: string,
    @Param("id") rawId: string,
    @Body() raw: unknown,
  ) {
    const user = await identity(req);
    const id = z.uuid().parse(rawId);
    const v = reviewInput.parse(raw);
    return transaction(async (db) => {
      const ac = await projectCapability(db, p, user.id, "commercial");
      await lockEstimate(db, p);
      const op = await qualityOperation(
        db,
        "project_estimate_reviews",
        p,
        user.id,
        v.operation,
        [id, v.decision, v.reason],
      );
      if (op.existing) return op.existing;

      const estimate = (
        await db.query(
          "SELECT id, revision, actor, status FROM project_estimate_register WHERE project_id=$1 AND id=$2",
          [p, id],
        )
      ).rows[0];
      if (!estimate)
        throw new NotFoundException("Project estimate unavailable.");
      if (estimate.status !== "submitted") {
        throw new ConflictException(
          "This project estimate was already reviewed.",
        );
      }
      if (estimate.actor === user.id) {
        throw new ForbiddenException(
          "A different project manager must review this project estimate.",
        );
      }

      const {
        rows: [saved],
      } = await db.query(
        `INSERT INTO project_estimate_reviews(project_id, estimate_id, decision, reason, actor, operation, fingerprint)
        VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id`,
        [p, id, v.decision, v.reason, user.id, v.operation, op.fingerprint],
      );
      await audit(
        db,
        ac.company_id,
        p,
        user.id,
        "estimate." + v.decision,
        id,
        estimate.revision,
      );
      return { id: saved.id, status: v.decision };
    });
  }
}
