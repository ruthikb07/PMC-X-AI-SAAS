import { Body, Controller, Get, Param, Post, Req } from "@nestjs/common";
import type { IncomingMessage } from "node:http";
import { z } from "zod";
import { audit, identity, projectAccess, transaction } from "./access.ts";
import { boqItem } from "./boq-import.ts";
import { qualityOperation } from "./quality-operation.ts";

const comment = z.string().trim().min(1).max(1600);
const input = z
  .strictObject({
    operation: z.uuid(),
    reference: z.string().trim().min(1).max(140),
    incurredOn: z.iso.date(),
    currency: z.enum(["AED", "EUR", "GBP", "INR", "USD"]),
    amount: z
      .string()
      .regex(/^\d{1,30}(\.\d{1,2})?$/)
      .refine((s) => /[1-9]/.test(s)),
    code: boqItem.shape.code,
    codeRevision: z.int().positive(),
    document: z.uuid(),
    documentRevision: z.int().positive(),
    basis: comment,
    sourceKind: z.enum(["supplier_invoice", "contractor_bill"]).nullable(),
    sourceId: z.uuid().nullable(),
  })
  .refine(
    (v) => (v.sourceId === null) === (v.sourceKind === null),
    "Select a specific source.",
  );
const event = z.strictObject({
  operation: z.uuid(),
  action: z.enum([
    "post",
    "return",
    "request_reversal",
    "reverse",
    "decline_reversal",
  ]),
  reason: comment,
  expectedVersion: z.int().nonnegative().max(2147483646),
});

@Controller("v1/projects/:p/expenditures")
export class ExpendituresController {
  @Get() async register(@Req() req: IncomingMessage, @Param("p") p: string) {
    const user = await identity(req);
    return transaction(async (db) => {
      await db.query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ");
      await projectAccess(db, p, user.id, true);
      const codes = await db.query(
        `SELECT code,revision,name FROM (SELECT DISTINCT ON(code) code,revision,name,active
        FROM cost_code_revisions WHERE project_id=$1 ORDER BY code,revision DESC) c WHERE active ORDER BY code`,
        [p],
      );
      const documents = await db.query(
        `SELECT d.id,d.name,max(r.revision) AS revision FROM documents d JOIN document_revisions r
         ON (r.project_id,r.document_id)=(d.project_id,d.id) WHERE d.project_id=$1 GROUP BY d.id ORDER BY d.name,d.id`,
        [p],
      );
      const sources = await db.query(
        `SELECT s.kind,s.id,s.reference,s.currency,s.amount::text,s.document_id AS document,s.document_revision AS "documentRevision"
         FROM eligible_expenditure_sources s WHERE s.project_id=$1 AND NOT EXISTS (
           SELECT 1 FROM expenditure_register e WHERE e.project_id=s.project_id AND e.status NOT IN ('returned','reversed')
           AND CASE s.kind WHEN 'supplier_invoice' THEN e.invoice_id=s.id ELSE e.bill_id=s.id END)
         ORDER BY s.kind,s.reference,s.id`,
        [p],
      );
      const entries = await db.query(
        `SELECT e.id,e.reference,e.incurred_on::text AS "incurredOn",e.currency,e.amount::text,e.code,e.code_revision AS "codeRevision",
          c.name AS "codeName",d.id AS document,d.name AS "documentName",e.document_revision AS "documentRevision",
          CASE WHEN e.invoice_id IS NOT NULL THEN 'supplier_invoice' WHEN e.bill_id IS NOT NULL THEN 'contractor_bill' END AS "sourceKind",
          coalesce(e.invoice_id,e.bill_id) AS "sourceId",e.source_reference AS "sourceReference",e.basis,e.actor,u.name AS preparer,e.status,
          (coalesce(e.invoice_id,e.bill_id) IS NULL OR EXISTS (SELECT 1 FROM eligible_expenditure_sources s WHERE s.project_id=e.project_id
              AND ((s.kind='supplier_invoice' AND s.id=e.invoice_id) OR (s.kind='contractor_bill' AND s.id=e.bill_id)))) AS "sourceEligible",
          coalesce((SELECT jsonb_agg(jsonb_build_object('action',v.action,'reason',v.reason,'actor',v.actor,'name',a.name,'at',v.recorded_at)
             ORDER BY v.version) FROM expenditure_events v JOIN "user" a ON a.id=v.actor
             WHERE (v.project_id,v.entry_id)=(e.project_id,e.id)),'[]'::jsonb) AS events
         FROM expenditure_register e JOIN cost_code_revisions c ON (c.project_id,c.code,c.revision)=(e.project_id,e.code,e.code_revision)
         JOIN documents d ON (d.project_id,d.id)=(e.project_id,e.document_id) JOIN "user" u ON u.id=e.actor
         WHERE e.project_id=$1 ORDER BY e.incurred_on DESC,e.recorded_at DESC,e.id`,
        [p],
      );
      const totals = await db.query(
        `SELECT currency,sum(amount)::text AS amount FROM expenditure_register
         WHERE project_id=$1 AND status IN ('posted','reversal_requested') GROUP BY currency ORDER BY currency`,
        [p],
      );
      return {
        viewer: user.id,
        codes: codes.rows,
        documents: documents.rows,
        sources: sources.rows,
        entries: entries.rows,
        totals: totals.rows,
      };
    });
  }

  @Post() async submit(
    @Req() req: IncomingMessage,
    @Param("p") p: string,
    @Body() raw: unknown,
  ) {
    const user = await identity(req),
      v = input.parse(raw);
    return transaction(async (db) => {
      const ac = await projectAccess(db, p, user.id, true);
      const op = await qualityOperation(
        db,
        "expenditure_entries",
        p,
        user.id,
        v.operation,
        v,
      );
      if (op.existing) return op.existing;
      const { rows } = await db.query(
        `INSERT INTO expenditure_entries(project_id,reference,incurred_on,currency,amount,code,code_revision,document_id,document_revision,
          invoice_id,bill_id,basis,actor,operation,fingerprint)
         VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15) RETURNING id`,
        [
          p,
          v.reference,
          v.incurredOn,
          v.currency,
          v.amount,
          v.code,
          v.codeRevision,
          v.document,
          v.documentRevision,
          v.sourceKind === "supplier_invoice" ? v.sourceId : null,
          v.sourceKind === "contractor_bill" ? v.sourceId : null,
          v.basis,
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
        "expenditure.submitted",
        rows[0].id,
      );
      return rows[0];
    });
  }

  @Post(":id/events") async recordEvent(
    @Req() req: IncomingMessage,
    @Param("p") p: string,
    @Param("id") id: string,
    @Body() raw: unknown,
  ) {
    const user = await identity(req),
      v = event.parse(raw);
    z.uuid().parse(id);
    return transaction(async (db) => {
      const ac = await projectAccess(db, p, user.id, true);
      const op = await qualityOperation(
        db,
        "expenditure_events",
        p,
        user.id,
        v.operation,
        [id, v],
      );
      if (op.existing) return op.existing;
      const { rows } = await db.query(
        `INSERT INTO expenditure_events(project_id,entry_id,version,action,reason,actor,operation,fingerprint)
          VALUES($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id`,
        [
          p,
          id,
          v.expectedVersion + 1,
          v.action,
          v.reason,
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
        "expenditure." + v.action,
        id,
        v.expectedVersion + 1,
      );
      return rows[0];
    });
  }
}
