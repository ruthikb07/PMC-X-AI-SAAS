import {
  BadRequestException,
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
import { createHash } from "node:crypto";
import type { IncomingMessage } from "node:http";
import type { PoolClient } from "pg";
import { z } from "zod";
import { audit, identity, projectCapability, transaction } from "./access.ts";
import { boqItem } from "./boq-import.ts";
import { qualityOperation } from "./quality-operation.ts";

const version = z.int().min(0).max(2147483646);
const reason = z.string().trim().min(1).max(800);
const line = z
  .strictObject({
    code: boqItem.shape.code,
    quantityDelta: z.string().regex(/^[+-]?\d{1,12}(\.\d{1,3})?$/),
    rateDelta: z.string().regex(/^[+-]?\d{1,12}(\.\d{1,4})?$/),
  })
  .refine(
    (v) => /[1-9]/.test(v.quantityDelta + v.rateDelta),
    "Enter a quantity or rate change for each line.",
  );
const pricing = z.strictObject({
  order: z.uuid(),
  expectedVersion: version,
  lines: z
    .array(line)
    .min(1)
    .max(500)
    .refine(
      (lines) => new Set(lines.map((l) => l.code)).size === lines.length,
      "Use each work-order line once.",
    ),
});
const submission = pricing.extend({
  operation: z.uuid(),
  reference: z.string().trim().min(1).max(64).toUpperCase(),
  scope: z.string().trim().min(1).max(2000),
  document: z.uuid(),
  documentRevision: z.int().positive(),
  quoteToken: z
    .string()
    .regex(/^[0-9a-f]{64}$/)
    .optional(),
});
const decision = z.strictObject({
  operation: z.uuid(),
  decision: z.enum(["approved", "returned"]),
  reason,
});
const authority = z.strictObject({
  operation: z.uuid(),
  reviewer: z.string().min(1).max(128),
  currency: z.enum(["AED", "EUR", "GBP", "INR", "USD"]),
  ceiling: z.string().regex(/^\d{1,30}(\.\d{1,2})?$/),
  expectedRevision: version,
  reason,
});

async function lockProjectTerms(db: PoolClient, p: string) {
  await db.query(
    "SELECT pg_advisory_xact_lock(hashtextextended($1::uuid::text,5))",
    [p],
  );
}

async function quote(db: PoolClient, p: string, v: z.infer<typeof pricing>) {
  const {
    rows: [value],
  } = await db.query(
    'SELECT lines,amount_delta::text AS "amountDelta" FROM variation_quote($1,$2,$3,$4::jsonb)',
    [p, v.order, v.expectedVersion, JSON.stringify(v.lines)],
  );
  if (!value)
    throw new ConflictException(
      "Refresh the work order and its available quantities.",
    );
  const quoteToken = createHash("sha256")
    .update(JSON.stringify([p, v.order, v.expectedVersion, value]))
    .digest("hex");
  return { ...value, quoteToken };
}

async function pinDocument(
  db: PoolClient,
  p: string,
  id: string,
  revision: number,
) {
  const locked = await db.query(
    "SELECT id FROM documents WHERE project_id=$1 AND id=$2 FOR UPDATE",
    [p, id],
  );
  if (!locked.rowCount)
    throw new NotFoundException("Project document unavailable.");
  const {
    rows: [doc],
  } = await db.query(
    "SELECT max(revision) AS current FROM document_revisions WHERE project_id=$1 AND document_id=$2",
    [p, id],
  );
  if (doc.current !== revision)
    throw new ConflictException("Select the current issued document revision.");
}

@Controller("v1/projects/:p/variations")
export class ContractorVariationsController {
  @Get() async register(@Req() req: IncomingMessage, @Param("p") p: string) {
    const u = await identity(req);
    return transaction(async (db) => {
      await db.query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ");
      const access = await projectCapability(db, p, u.id, "commercial");
      const orders = await db.query(
        `SELECT w.id,w.reference,w.scope,b.currency,c.name AS contractor,max(e.version)::int AS version,
          sum(o.amount)::text AS "originalAmount",sum(e.amount)::text AS amount,
          jsonb_agg(jsonb_build_object('code',e.code,'description',e.description,'unit',e.unit,
            'originalQuantity',o.quantity::text,'originalRate',o.rate::text,'originalAmount',o.amount::text,
            'quantity',e.quantity::text,'rate',e.rate::text,'amount',e.amount::text) ORDER BY e.code) AS lines
         FROM work_orders w JOIN work_order_decisions d ON (d.project_id,d.order_id)=(w.project_id,w.id)
         JOIN boq_versions b ON (b.project_id,b.revision)=(w.project_id,w.boq_revision)
         JOIN contractor_revisions c ON (c.project_id,c.contractor_id,c.revision)=(w.project_id,w.contractor_id,w.contractor_revision)
         JOIN work_order_lines o ON (o.project_id,o.order_id)=(w.project_id,w.id)
         JOIN effective_work_order_lines e ON (e.project_id,e.order_id,e.code)=(o.project_id,o.order_id,o.code)
         WHERE w.project_id=$1 AND d.decision='issued' GROUP BY w.id,b.currency,c.name ORDER BY w.reference,w.id`,
        [p],
      );
      const documents = await db.query(
        "SELECT d.id,d.name,max(r.revision) AS revision FROM documents d JOIN document_revisions r ON (r.project_id,r.document_id)=(d.project_id,d.id) WHERE d.project_id=$1 GROUP BY d.id ORDER BY d.name,d.id",
        [p],
      );
      const variations = await db.query(
        `SELECT v.id,v.reference,v.order_id AS "order",w.reference AS "orderReference",b.currency,v.scope,v.actor,
         u.name AS preparer,v.document_id AS document,v.document_revision AS "documentRevision",doc.name AS "documentName",
         v.expected_version AS "expectedVersion",v.submitted_at AS "submittedAt",v.lines,v.amount_delta::text AS "amountDelta",
         coalesce(r.decision,'submitted') AS status,reviewer.name AS reviewer,r.reason,r.reviewed_at AS "reviewedAt",
         l.ceiling::text AS "approvedCeiling",l.revision AS "limitRevision"
         FROM contractor_variations v JOIN work_orders w ON (w.project_id,w.id)=(v.project_id,v.order_id)
         JOIN boq_versions b ON (b.project_id,b.revision)=(w.project_id,w.boq_revision)
         JOIN documents doc ON (doc.project_id,doc.id)=(v.project_id,v.document_id)
         JOIN "user" u ON u.id=v.actor
         LEFT JOIN contractor_variation_reviews r ON (r.project_id,r.variation_id)=(v.project_id,v.id)
         LEFT JOIN "user" reviewer ON reviewer.id=r.actor LEFT JOIN variation_review_limits l ON l.id=r.limit_id
         WHERE v.project_id=$1 ORDER BY v.submitted_at DESC,v.id`,
        [p],
      );
      const managers = await db.query(
        "SELECT u.id,u.name FROM members m JOIN \"user\" u ON u.id=m.user_id WHERE m.project_id=$1 AND m.role IN ('manager','commercial_manager') AND m.revoked_at IS NULL ORDER BY u.name,u.id",
        [p],
      );
      const limits = await db.query(
        `SELECT a.reviewer,u.name AS "reviewerName",a.currency,a.revision,a.ceiling::text,
        a.reason,a.recorded_at AS "recordedAt" FROM variation_review_limits a JOIN "user" u ON u.id=a.reviewer
        WHERE a.project_id=$1 ORDER BY a.reviewer,a.currency,a.revision DESC`,
        [p],
      );
      return {
        viewer: u.id,
        owner: access.owner_id === u.id,
        orders: orders.rows,
        documents: documents.rows,
        variations: variations.rows,
        managers: managers.rows,
        limits: limits.rows,
      };
    });
  }

  @Post("preview") async preview(
    @Req() req: IncomingMessage,
    @Param("p") p: string,
    @Body() raw: unknown,
  ) {
    const u = await identity(req),
      v = pricing.parse(raw);
    return transaction(async (db) => {
      await projectCapability(db, p, u.id, "commercial");
      await lockProjectTerms(db, p);
      return quote(db, p, v);
    });
  }

  @Post() async submit(
    @Req() req: IncomingMessage,
    @Param("p") p: string,
    @Body() raw: unknown,
  ) {
    const u = await identity(req),
      v = submission.parse(raw);
    return transaction(async (db) => {
      const ac = await projectCapability(db, p, u.id, "commercial");
      const op = await qualityOperation(
        db,
        "contractor_variations",
        p,
        u.id,
        v.operation,
        v,
      );
      if (op.existing) return op.existing;
      await lockProjectTerms(db, p);
      await pinDocument(db, p, v.document, v.documentRevision);
      const calculated = await quote(db, p, v);
      if (v.quoteToken && v.quoteToken !== calculated.quoteToken)
        throw new ConflictException(
          "The valuation changed. Review the new price before submitting.",
        );
      const {
        rows: [row],
      } = await db.query(
        `INSERT INTO contractor_variations(project_id,order_id,reference,expected_version,scope,document_id,document_revision,actor,operation,fingerprint,lines,amount_delta)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11::jsonb,$12) RETURNING id`,
        [
          p,
          v.order,
          v.reference,
          v.expectedVersion,
          v.scope,
          v.document,
          v.documentRevision,
          u.id,
          v.operation,
          op.fingerprint,
          JSON.stringify(calculated.lines),
          calculated.amountDelta,
        ],
      );
      await audit(
        db,
        ac.company_id,
        p,
        u.id,
        "variation.submitted",
        row.id,
        v.expectedVersion + 1,
      );
      return row;
    });
  }

  @Post("limits") async reviseAuthority(
    @Req() req: IncomingMessage,
    @Param("p") p: string,
    @Body() raw: unknown,
  ) {
    const u = await identity(req),
      v = authority.parse(raw);
    return transaction(async (db) => {
      const ac = await projectCapability(db, p, u.id, "commercial");
      if (u.id !== ac.owner_id)
        throw new ForbiddenException(
          "Only the company owner can delegate variation approval.",
        );
      const op = await qualityOperation(
        db,
        "variation_review_limits",
        p,
        u.id,
        v.operation,
        v,
      );
      if (op.existing) return op.existing;
      await lockProjectTerms(db, p);
      const target = await db.query(
        "SELECT user_id FROM members WHERE project_id=$1 AND user_id=$2 AND role IN ('manager','commercial_manager') AND revoked_at IS NULL FOR SHARE",
        [p, v.reviewer],
      );
      if (!target.rowCount)
        throw new BadRequestException("Select an active project manager.");
      const {
        rows: [prior],
      } = await db.query(
        "SELECT coalesce(max(revision),0) AS revision FROM variation_review_limits WHERE project_id=$1 AND reviewer=$2 AND currency=$3",
        [p, v.reviewer, v.currency],
      );
      if (prior.revision !== v.expectedRevision)
        throw new ConflictException("Refresh the current variation authority.");
      const {
        rows: [row],
      } = await db.query(
        `INSERT INTO variation_review_limits(project_id,reviewer,currency,revision,ceiling,reason,actor,operation,fingerprint)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id`,
        [
          p,
          v.reviewer,
          v.currency,
          v.expectedRevision + 1,
          v.ceiling,
          v.reason,
          u.id,
          v.operation,
          op.fingerprint,
        ],
      );
      await audit(
        db,
        ac.company_id,
        p,
        u.id,
        "variation.authority.revised",
        row.id,
        v.expectedRevision + 1,
      );
      return row;
    });
  }

  @Post(":id/review") async review(
    @Req() req: IncomingMessage,
    @Param("p") p: string,
    @Param("id") id: string,
    @Body() raw: unknown,
  ) {
    const u = await identity(req),
      v = decision.parse(raw);
    z.uuid().parse(id);
    return transaction(async (db) => {
      const ac = await projectCapability(db, p, u.id, "commercial");
      const op = await qualityOperation(
        db,
        "contractor_variation_reviews",
        p,
        u.id,
        v.operation,
        [id, v],
      );
      if (op.existing) return op.existing;
      await lockProjectTerms(db, p);
      const {
        rows: [proposal],
      } = await db.query(
        `SELECT v.*,b.currency,v.amount_delta>0 AS increase FROM contractor_variations v
        JOIN work_orders w ON (w.project_id,w.id)=(v.project_id,v.order_id)
        JOIN boq_versions b ON (b.project_id,b.revision)=(w.project_id,w.boq_revision)
        WHERE v.project_id=$1 AND v.id=$2`,
        [p, id],
      );
      if (!proposal)
        throw new NotFoundException("Project variation unavailable.");
      if (proposal.actor === u.id)
        throw new ForbiddenException(
          "Another project manager must review this variation.",
        );
      let limitId: string | null = null;
      if (v.decision === "approved") {
        await pinDocument(
          db,
          p,
          proposal.document_id,
          proposal.document_revision,
        );
        if (proposal.increase) {
          const {
            rows: [latest],
          } = await db.query(
            "SELECT id,ceiling >= $4::numeric AS sufficient FROM variation_review_limits WHERE project_id=$1 AND reviewer=$2 AND currency=$3 ORDER BY revision DESC LIMIT 1",
            [p, u.id, proposal.currency, proposal.amount_delta],
          );
          if (!latest?.sufficient)
            throw new ForbiddenException(
              "This increase exceeds your current variation approval authority.",
            );
          limitId = latest.id;
        }
      }
      const {
        rows: [row],
      } = await db.query(
        `INSERT INTO contractor_variation_reviews(project_id,variation_id,decision,reason,actor,operation,fingerprint,limit_id)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id`,
        [
          p,
          id,
          v.decision,
          v.reason,
          u.id,
          v.operation,
          op.fingerprint,
          limitId,
        ],
      );
      await audit(
        db,
        ac.company_id,
        p,
        u.id,
        "variation." + v.decision,
        id,
        proposal.expected_version + 1,
      );
      return row;
    });
  }
}
