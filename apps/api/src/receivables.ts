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
import { boqItem } from "./boq-import.ts";

const customer = z.strictObject({
  operation: z.uuid(),
  code: boqItem.shape.code,
  name: z.string().trim().min(1).max(200),
});
const money = z.string().regex(/^\d{1,28}(\.\d{1,2})?$/);
const reason = z.string().trim().min(1).max(1600);
const invoice = z
  .strictObject({
    operation: z.uuid(),
    customer: z.uuid(),
    reference: z.string().trim().min(1).max(140),
    issuedOn: z.iso.date(),
    dueOn: z.iso.date(),
    currency: z.enum(["INR", "USD", "AED", "GBP", "EUR"]),
    net: money.refine((v) => /[1-9]/.test(v)),
    tax: money,
    document: z.uuid(),
    documentRevision: z.int().positive(),
    basis: reason,
    replaces: z.uuid().nullable(),
  })
  .refine(
    (v) => v.dueOn >= v.issuedOn,
    "Due date must follow or equal issue date.",
  );
const decision = z.strictObject({
  operation: z.uuid(),
  expectedVersion: z.int().nonnegative().max(2147483646),
  action: z.enum([
    "post",
    "return",
    "request_reversal",
    "reverse",
    "decline_reversal",
  ]),
  reason,
});

@Controller("v1/projects/:p/receivables")
export class ReceivablesController {
  @Get()
  @Header("Cache-Control", "private, no-store")
  async register(@Req() req: IncomingMessage, @Param("p") p: string) {
    const u = await identity(req);
    return transaction(async (db) => {
      await db.query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ");
      await projectCapability(db, p, u.id, "commercial");
      const customers = await db.query(
        "SELECT id,code,name FROM project_customers WHERE project_id=$1 ORDER BY code",
        [p],
      );
      const documents = await db.query(
        `SELECT d.id,d.name,max(r.revision) AS revision FROM documents d JOIN document_revisions r
        ON (r.project_id,r.document_id)=(d.project_id,d.id) WHERE d.project_id=$1 GROUP BY d.id ORDER BY d.name,d.id`,
        [p],
      );
      const entries = await db.query(
        `SELECT i.id,i.reference,i.customer_id AS customer,c.name AS "customerName",i.currency,
        i.issued_on::text AS "issuedOn",i.due_on::text AS "dueOn",i.net,i.tax,i.gross,i.basis,
        i.document_id AS document,i.document_revision AS "documentRevision",d.name AS "documentName",i.revision,i.replaces,
        i.actor,u.name AS preparer,i.status,i.version,i.last_actor AS "lastActor",
        NOT EXISTS(SELECT 1 FROM customer_invoices n WHERE n.project_id=i.project_id AND n.replaces=i.id) AS latest,
        coalesce((SELECT jsonb_agg(jsonb_build_object('action',e.action,'reason',e.reason,'author',a.name,'at',e.recorded_at) ORDER BY e.version)
          FROM customer_invoice_events e JOIN "user" a ON a.id=e.actor WHERE e.project_id=i.project_id AND e.invoice_id=i.id),'[]') AS events
        FROM customer_invoice_register i JOIN project_customers c ON (c.project_id,c.id)=(i.project_id,i.customer_id)
        JOIN documents d ON (d.project_id,d.id)=(i.project_id,i.document_id) JOIN "user" u ON u.id=i.actor
        WHERE i.project_id=$1 ORDER BY i.recorded_at DESC,i.id`,
        [p],
      );
      const totals = await db.query(
        `SELECT currency,sum(net)::text AS net,sum(tax)::text AS tax,sum(gross)::text AS gross
        FROM customer_invoice_register WHERE project_id=$1 AND status IN ('posted','reversal_requested') GROUP BY currency ORDER BY currency`,
        [p],
      );
      return {
        viewer: u.id,
        customers: customers.rows,
        documents: documents.rows,
        entries: entries.rows,
        totals: totals.rows,
      };
    });
  }
  @Post("customers")
  async addCustomer(
    @Req() req: IncomingMessage,
    @Param("p") p: string,
    @Body() raw: unknown,
  ) {
    const u = await identity(req);
    return transaction(async (db) => {
      const ac = await projectCapability(db, p, u.id, "commercial"),
        v = customer.parse(raw);
      const op = await qualityOperation(
        db,
        "project_customers",
        p,
        u.id,
        v.operation,
        v,
      );
      if (op.existing) return op.existing;
      const { rows } = await db.query(
        "INSERT INTO project_customers(project_id,code,name,actor,operation,fingerprint) VALUES($1,$2,$3,$4,$5,$6) RETURNING id",
        [p, v.code, v.name, u.id, v.operation, op.fingerprint],
      );
      await audit(
        db,
        ac.company_id,
        p,
        u.id,
        "customer.registered",
        rows[0].id,
      );
      return rows[0];
    });
  }
  @Post()
  async submit(
    @Req() req: IncomingMessage,
    @Param("p") p: string,
    @Body() raw: unknown,
  ) {
    const u = await identity(req);
    return transaction(async (db) => {
      const ac = await projectCapability(db, p, u.id, "commercial"),
        v = invoice.parse(raw);
      const op = await qualityOperation(
        db,
        "customer_invoices",
        p,
        u.id,
        v.operation,
        v,
      );
      if (op.existing) return op.existing;
      const { rows } = await db.query(
        `INSERT INTO customer_invoices(project_id,customer_id,reference,issued_on,due_on,currency,net,tax,
        document_id,document_revision,basis,replaces,actor,operation,fingerprint)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15) RETURNING id,revision`,
        [
          p,
          v.customer,
          v.reference,
          v.issuedOn,
          v.dueOn,
          v.currency,
          v.net,
          v.tax,
          v.document,
          v.documentRevision,
          v.basis,
          v.replaces,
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
        "customer_invoice.submitted",
        rows[0].id,
        rows[0].revision,
      );
      return { id: rows[0].id };
    });
  }
  @Post(":id/events")
  async review(
    @Req() req: IncomingMessage,
    @Param("p") p: string,
    @Param("id") id: string,
    @Body() raw: unknown,
  ) {
    const u = await identity(req);
    return transaction(async (db) => {
      const ac = await projectCapability(db, p, u.id, "commercial"),
        v = decision.parse(raw),
        invoiceId = z.uuid().parse(id).toLowerCase();
      const op = await qualityOperation(
        db,
        "customer_invoice_events",
        p,
        u.id,
        v.operation,
        [invoiceId, v],
      );
      if (op.existing) return op.existing;
      const { rows } = await db.query(
        `INSERT INTO customer_invoice_events(project_id,invoice_id,version,action,reason,actor,operation,fingerprint)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id`,
        [
          p,
          invoiceId,
          v.expectedVersion + 1,
          v.action,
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
        "customer_invoice." + v.action,
        invoiceId,
        v.expectedVersion + 1,
      );
      return rows[0];
    });
  }
}
