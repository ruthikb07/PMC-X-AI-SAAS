import {
  Body,
  Controller,
  Get,
  Header,
  Param,
  Post,
  Req,
} from "@nestjs/common";
import type { IncomingMessage } from "node:http";
import { z } from "zod";
import { audit, identity, projectCapability, transaction } from "./access.ts";
import { qualityOperation } from "./quality-operation.ts";

const amount = z
  .string()
  .regex(/^\d{1,29}(\.\d{1,2})?$/)
  .refine((v) => /[1-9]/.test(v));
const receipt = z.strictObject({
  operation: z.uuid(),
  customer: z.uuid(),
  currency: z.enum(["INR", "USD", "AED", "GBP", "EUR"]),
  reference: z.string().trim().min(1).max(140),
  receivedOn: z.iso.date(),
  amount,
  document: z.uuid(),
  documentRevision: z.int().positive(),
  allocations: z
    .array(z.strictObject({ invoice: z.uuid(), amount }))
    .min(1)
    .max(100),
});
const review = z
  .strictObject({
    operation: z.uuid(),
    expectedVersion: z.int().nonnegative().max(2147483646),
    action: z.enum(["clear", "return", "request_void", "void", "decline_void"]),
    settledOn: z.iso.date().nullable(),
    reason: z.string().trim().min(1).max(1600),
  })
  .refine(
    (v) => (v.action === "clear") === (v.settledOn !== null),
    "Only clearance requires the bank settlement date.",
  );

@Controller("v1/projects/:p/customer-receipts")
export class CustomerReceiptsController {
  @Get()
  @Header("Cache-Control", "private, no-store")
  async register(@Req() req: IncomingMessage, @Param("p") p: string) {
    const user = await identity(req);
    return transaction(async (db) => {
      await db.query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ");
      await projectCapability(db, p, user.id, "commercial");
      const balances = await db.query(
        `SELECT b.id,b.customer_id AS customer,c.name AS "customerName",b.reference,b.revision,b.due_on::text AS "dueOn",
       b.currency,b.gross,b.pending,b.cleared,b.available,b.outstanding,b.status FROM customer_invoice_balances b
       JOIN project_customers c ON (c.project_id,c.id)=(b.project_id,b.customer_id) WHERE b.project_id=$1 ORDER BY c.name,b.due_on,b.reference`,
        [p],
      );
      const documents = await db.query(
        `SELECT d.id,d.name,max(r.revision) AS revision FROM documents d JOIN document_revisions r
       ON (r.project_id,r.document_id)=(d.project_id,d.id) WHERE d.project_id=$1 GROUP BY d.id ORDER BY d.name,d.id`,
        [p],
      );
      const entries = await db.query(
        `SELECT r.id,r.reference,c.name AS "customerName",r.currency,r.amount,r.received_on::text AS "receivedOn",
       r.status,r.version,r.actor,u.name AS preparer,r.last_actor AS "lastActor",r.settled_on::text AS "settledOn",r.document_id AS document,
       r.document_revision AS "documentRevision",d.name AS "documentName",
       (SELECT jsonb_agg(jsonb_build_object('invoice',i.id,'reference',i.reference,'revision',i.revision,'amount',a.amount::text) ORDER BY i.reference)
         FROM customer_receipt_allocations a JOIN customer_invoices i ON (i.project_id,i.id)=(a.project_id,a.invoice)
         WHERE a.project_id=r.project_id AND a.receipt_id=r.id) AS allocations,
       coalesce((SELECT jsonb_agg(jsonb_build_object('action',e.action,'reason',e.reason,'name',v.name,'at',e.recorded_at) ORDER BY e.version)
         FROM customer_receipt_events e JOIN "user" v ON v.id=e.actor WHERE e.project_id=r.project_id AND e.receipt_id=r.id),'[]') AS events
       FROM customer_receipt_register r JOIN "user" u ON u.id=r.actor JOIN project_customers c ON (c.project_id,c.id)=(r.project_id,r.customer_id)
       JOIN documents d ON (d.project_id,d.id)=(r.project_id,r.document_id) WHERE r.project_id=$1 ORDER BY r.recorded_at DESC,r.id`,
        [p],
      );
      return {
        viewer: user.id,
        balances: balances.rows,
        documents: documents.rows,
        entries: entries.rows,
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
    return transaction(async (db) => {
      const ac = await projectCapability(db, p, user.id, "commercial"),
        v = receipt.parse(raw);
      const op = await qualityOperation(
        db,
        "customer_receipts",
        p,
        user.id,
        v.operation,
        v,
      );
      if (op.existing) return op.existing;
      const { rows } = await db.query(
        `INSERT INTO customer_receipts(project_id,customer_id,currency,reference,received_on,amount,allocations,
       document_id,document_revision,actor,operation,fingerprint) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) RETURNING id`,
        [
          p,
          v.customer,
          v.currency,
          v.reference,
          v.receivedOn,
          v.amount,
          JSON.stringify(v.allocations),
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
        "customer_receipt.recorded",
        rows[0].id,
      );
      return rows[0];
    });
  }
  @Post(":id/events")
  async decide(
    @Req() req: IncomingMessage,
    @Param("p") p: string,
    @Param("id") id: string,
    @Body() raw: unknown,
  ) {
    const user = await identity(req);
    return transaction(async (db) => {
      const ac = await projectCapability(db, p, user.id, "commercial"),
        v = review.parse(raw),
        receiptId = z.uuid().parse(id).toLowerCase();
      const op = await qualityOperation(
        db,
        "customer_receipt_events",
        p,
        user.id,
        v.operation,
        [receiptId, v],
      );
      if (op.existing) return op.existing;
      const { rows } = await db.query(
        `INSERT INTO customer_receipt_events(project_id,receipt_id,version,action,settled_on,reason,actor,operation,fingerprint)
       VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id`,
        [
          p,
          receiptId,
          v.expectedVersion + 1,
          v.action,
          v.settledOn,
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
        "customer_receipt." + v.action,
        receiptId,
        v.expectedVersion + 1,
      );
      return rows[0];
    });
  }
}
