import { Body, Controller, Get, Param, Post, Req } from "@nestjs/common";
import type { IncomingMessage } from "node:http";
import { z } from "zod";
import { audit, identity, projectCapability, transaction } from "./access.ts";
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
const bankPayment = z.strictObject({
  operation: z.uuid(),
  reference: z.string().trim().min(1).max(140),
  settledOn: z.iso.date(),
  amount: z
    .string()
    .regex(/^\d{1,30}(\.\d{1,2})?$/)
    .refine((s) => /[1-9]/.test(s)),
  document: z.uuid(),
  documentRevision: z.int().positive(),
});
const paymentDecision = z.strictObject({
  operation: z.uuid(),
  action: z.enum(["clear", "return", "request_void", "void", "decline_void"]),
  reason: comment,
  expectedVersion: z.int().nonnegative().max(2147483646),
});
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
      await projectCapability(db, p, user.id, "commercial");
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
          (e.amount-coalesce(cash.reserved,0))::text AS "availableForPayment",
          (e.amount-coalesce(cash.cleared,0))::text AS "awaitingSettlement",
          (coalesce(e.invoice_id,e.bill_id) IS NULL OR EXISTS (SELECT 1 FROM eligible_expenditure_sources s WHERE s.project_id=e.project_id
              AND ((s.kind='supplier_invoice' AND s.id=e.invoice_id) OR (s.kind='contractor_bill' AND s.id=e.bill_id)))) AS "sourceEligible",
          coalesce((SELECT jsonb_agg(jsonb_build_object('action',v.action,'reason',v.reason,'actor',v.actor,'name',a.name,'at',v.recorded_at)
             ORDER BY v.version) FROM expenditure_events v JOIN "user" a ON a.id=v.actor
             WHERE (v.project_id,v.entry_id)=(e.project_id,e.id)),'[]'::jsonb) AS events
         FROM expenditure_register e JOIN cost_code_revisions c ON (c.project_id,c.code,c.revision)=(e.project_id,e.code,e.code_revision)
         JOIN documents d ON (d.project_id,d.id)=(e.project_id,e.document_id) JOIN "user" u ON u.id=e.actor
         LEFT JOIN LATERAL (SELECT sum(p.amount) AS reserved,
           sum(p.amount) FILTER (WHERE p.status IN ('cleared','void_requested')) AS cleared
           FROM direct_expense_payment_register p WHERE (p.project_id,p.entry_id)=(e.project_id,e.id)
           AND p.status IN ('recorded','cleared','void_requested')) cash ON true
         WHERE e.project_id=$1 ORDER BY e.incurred_on DESC,e.recorded_at DESC,e.id`,
        [p],
      );
      const payments = await db.query(
        `SELECT s.id,s.entry_id AS "entryId",s.amount::text,s.bank_reference AS reference,s.settled_on::text AS "settledOn",
          s.document_id AS document,s.document_revision AS "documentRevision",s.actor,u.name AS preparer,s.status,s.version,s.last_actor AS "lastActor",
          coalesce((SELECT jsonb_agg(jsonb_build_object('action',v.action,'name',a.name,'reason',v.reason,'at',v.recorded_at)
            ORDER BY v.version) FROM direct_expense_payment_events v JOIN "user" a ON a.id=v.actor
            WHERE (v.project_id,v.payment_id)=(s.project_id,s.id)),'[]'::jsonb) AS events
        FROM direct_expense_payment_register s JOIN "user" u ON u.id=s.actor WHERE s.project_id=$1
        ORDER BY s.settled_on DESC,s.recorded_at DESC,s.id`,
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
        payments: payments.rows,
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
      const ac = await projectCapability(db, p, user.id, "commercial");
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

  @Post(":id/payments") async recordPayment(
    @Req() req: IncomingMessage,
    @Param("p") p: string,
    @Param("id") id: string,
    @Body() raw: unknown,
  ) {
    const user = await identity(req),
      v = bankPayment.parse(raw);
    z.uuid().parse(id);
    return transaction(async (db) => {
      const ac = await projectCapability(db, p, user.id, "commercial");
      const op = await qualityOperation(
        db,
        "direct_expense_payments",
        p,
        user.id,
        v.operation,
        [id, v],
      );
      if (op.existing) return op.existing;
      const { rows } = await db.query(
        `INSERT INTO direct_expense_payments(project_id,entry_id,amount,bank_reference,settled_on,document_id,document_revision,actor,operation,fingerprint)
         VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING id`,
        [
          p,
          id,
          v.amount,
          v.reference,
          v.settledOn,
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
        "direct_expense_payment.recorded",
        rows[0].id,
      );
      return rows[0];
    });
  }

  @Post("payments/:id/events") async decidePayment(
    @Req() req: IncomingMessage,
    @Param("p") p: string,
    @Param("id") id: string,
    @Body() raw: unknown,
  ) {
    const user = await identity(req),
      v = paymentDecision.parse(raw);
    z.uuid().parse(id);
    return transaction(async (db) => {
      const ac = await projectCapability(db, p, user.id, "commercial");
      const op = await qualityOperation(
        db,
        "direct_expense_payment_events",
        p,
        user.id,
        v.operation,
        [id, v],
      );
      if (op.existing) return op.existing;
      const { rows } = await db.query(
        `INSERT INTO direct_expense_payment_events(project_id,payment_id,version,action,reason,actor,operation,fingerprint)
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
        "direct_expense_payment." + v.action,
        id,
        v.expectedVersion + 1,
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
      const ac = await projectCapability(db, p, user.id, "commercial");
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
