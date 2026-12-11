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
import { createHash, randomUUID } from "node:crypto";
import type { IncomingMessage } from "node:http";
import { z } from "zod";
import { audit, identity, projectCapability, transaction } from "./access.ts";
const quantity = z
  .string()
  .regex(/^\d{1,12}(\.\d{1,3})?$/)
  .refine((v) => /[1-9]/.test(v));
const money = z.string().regex(/^\d{1,13}(\.\d{1,2})?$/);
const entry = z.strictObject({
  operation: z.uuid(),
  order: z.uuid(),
  reference: z.string().trim().min(1).max(140),
  expectedRevision: z.int().min(0).max(2147483646),
  issuedOn: z.iso.date(),
  currency: z.enum(["AED", "EUR", "GBP", "INR", "USD"]),
  tax: money,
  freight: money,
  statedTotal: z.string().regex(/^\d{1,28}(\.\d{1,2})?$/),
  document: z.uuid(),
  documentRevision: z.int().positive(),
  lines: z
    .array(
      z.strictObject({
        material: z.uuid(),
        quantity,
        rate: z.string().regex(/^\d{1,12}(\.\d{1,4})?$/),
        allocations: z
          .array(
            z.strictObject({
              receipt: z.uuid(),
              batch: z.string().min(1).max(120),
              quantity,
            }),
          )
          .max(100),
      }),
    )
    .min(1)
    .max(200),
});
const review = z.strictObject({
  decision: z.enum(["matched", "returned"]),
  reason: z.string().trim().min(1).max(1500),
});
const lock =
  "SELECT pg_advisory_xact_lock(hashtextextended($1::uuid::text,27))";
@Controller("v1/projects/:p/supplier-invoices")
export class SupplierInvoicesController {
  @Get()
  @Header("Cache-Control", "private, no-store")
  async list(@Req() req: IncomingMessage, @Param("p") p: string) {
    const u = await identity(req);
    return transaction(async (db) => {
      await db.query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ");
      await projectCapability(db, p, u.id, "procurement");
      const orders = (
        await db.query(
          `SELECT q.order_id,q.number,q.supplier,q.material_id,q.name,q.unit,q.code,l.rate,o.currency
    FROM purchase_delivery_lines q JOIN purchase_orders h ON h.id=q.order_id JOIN supplier_offers o ON o.id=h.offer_id
    JOIN supplier_offer_lines l ON l.offer_id=o.id AND l.material_id=q.material_id WHERE q.project_id=$1 ORDER BY q.number DESC,q.code`,
          [p],
        )
      ).rows;
      const receipts = (
        await db.query(
          "SELECT * FROM invoice_receipt_capacity WHERE project_id=$1 ORDER BY number,batch",
          [p],
        )
      ).rows;
      const invoices = (
        await db.query(
          `SELECT c.id,c.order_id,p.number,c.reference,c.revision,c.issued_on::text,c.currency,c.order_currency,c.tax,c.freight,c.stated_total,c.calculated_total,c.total_difference,c.excess_tax,c.excess_freight,c.line_variance,c.receipt_shortage,
    c.document_id,c.document_revision,d.name document_name,c.author=$2 own,author.name author,reviewer.name reviewer,r.reason,coalesce(r.decision,'submitted') status,
    (SELECT json_agg(json_build_object('code',m.code,'quantity',l.quantity::text,'rate',l.rate::text,'amount',l.amount::text,'order_rate',l.order_rate::text,'unallocated',l.unallocated::text,
    'excess_goods',(SELECT excess::text FROM invoice_goods_overage WHERE invoice_id=c.id AND material_id=l.material_id),
    'allocations',(SELECT coalesce(json_agg(json_build_object('number',g.number,'batch',a.batch,'quantity',a.quantity::text) ORDER BY g.number,a.batch),'[]') FROM supplier_invoice_allocations a JOIN goods_receipts g ON g.id=a.receipt_id WHERE a.invoice_id=c.id AND a.material_id=l.material_id)) ORDER BY m.code)
    FROM invoice_line_comparison l JOIN materials m ON m.id=l.material_id WHERE l.invoice_id=c.id) lines
    FROM invoice_comparison c JOIN purchase_orders p ON p.id=c.order_id JOIN documents d ON d.id=c.document_id JOIN "user" author ON author.id=c.author
    LEFT JOIN supplier_invoice_reviews r ON r.invoice_id=c.id LEFT JOIN "user" reviewer ON reviewer.id=r.reviewer WHERE c.project_id=$1 ORDER BY c.recorded_at DESC,c.id`,
          [p, u.id],
        )
      ).rows;
      const reconciliation = (
        await db.query(
          "SELECT * FROM purchase_reconciliation WHERE project_id=$1 ORDER BY number DESC",
          [p],
        )
      ).rows;
      const reconciledLines = (
        await db.query(
          "SELECT * FROM purchase_line_reconciliation WHERE project_id=$1 ORDER BY number DESC,code",
          [p],
        )
      ).rows;
      const duplicateEvidence = (
        await db.query(
          `WITH current_claims AS (
            SELECT DISTINCT ON (supplier_id,upper(trim(reference))) *
            FROM supplier_invoices WHERE project_id=$1
            ORDER BY supplier_id,upper(trim(reference)),revision DESC
          )
          SELECT s.code supplier_code,i.currency,i.stated_total::text amount,d.digest,transaction_timestamp() AS evaluated_at,
            jsonb_agg(jsonb_build_object('id',i.id,'reference',i.reference,'revision',i.revision,
              'order_number',p.number,'status',coalesce(r.decision,'submitted'))
              ORDER BY upper(trim(i.reference)),i.id) claims
          FROM current_claims i
          JOIN suppliers s ON (s.project_id,s.id)=(i.project_id,i.supplier_id)
          JOIN document_revisions d ON (d.project_id,d.document_id,d.revision)=(i.project_id,i.document_id,i.document_revision)
          JOIN purchase_orders p ON (p.project_id,p.id)=(i.project_id,i.order_id)
          LEFT JOIN supplier_invoice_reviews r ON (r.project_id,r.invoice_id)=(i.project_id,i.id)
          WHERE i.stated_total>0 AND r.decision IS DISTINCT FROM 'returned'
          GROUP BY s.code,i.currency,i.stated_total,d.digest HAVING count(*)>1
          ORDER BY s.code,i.currency,i.stated_total DESC,d.digest`,
          [p],
        )
      ).rows;
      return {
        orders,
        receipts,
        invoices,
        reconciliation,
        reconciledLines,
        duplicateEvidence,
      };
    });
  }
  @Post() async capture(
    @Req() req: IncomingMessage,
    @Param("p") p: string,
    @Body() body: unknown,
  ) {
    const u = await identity(req),
      { operation, ...v } = entry.parse(body),
      fingerprint = createHash("sha256")
        .update(JSON.stringify(v))
        .digest("hex");
    return transaction(async (db) => {
      const ac = await projectCapability(db, p, u.id, "procurement");
      await db.query(lock, [p]);
      const old = (
        await db.query(
          "SELECT id,revision,fingerprint FROM supplier_invoices WHERE project_id=$1 AND author=$2 AND operation=$3",
          [p, u.id, operation],
        )
      ).rows[0];
      if (old) {
        if (old.fingerprint !== fingerprint)
          throw new ConflictException(
            "Invoice retry differs from the saved submission.",
          );
        return { id: old.id, revision: old.revision };
      }
      const order = (
        await db.query(
          "SELECT supplier_id FROM purchase_delivery_lines WHERE project_id=$1 AND order_id=$2 LIMIT 1",
          [p, v.order],
        )
      ).rows[0];
      if (!order)
        throw new ConflictException("Select an issued purchase order.");
      const id = randomUUID(),
        revision = v.expectedRevision + 1;
      for (const line of v.lines) {
        await db.query(
          "INSERT INTO supplier_invoice_lines(project_id,invoice_id,material_id,quantity,rate) VALUES($1,$2,$3,$4,$5)",
          [p, id, line.material, line.quantity, line.rate],
        );
        for (const alloc of line.allocations)
          await db.query(
            "INSERT INTO supplier_invoice_allocations(project_id,invoice_id,material_id,receipt_id,batch,quantity) VALUES($1,$2,$3,$4,$5,$6)",
            [p, id, line.material, alloc.receipt, alloc.batch, alloc.quantity],
          );
      }
      await db.query(
        `INSERT INTO supplier_invoices(id,project_id,order_id,supplier_id,reference,revision,issued_on,currency,tax,freight,stated_total,document_id,document_revision,author,operation,fingerprint)
   VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16)`,
        [
          id,
          p,
          v.order,
          order.supplier_id,
          v.reference,
          revision,
          v.issuedOn,
          v.currency,
          v.tax,
          v.freight,
          v.statedTotal,
          v.document,
          v.documentRevision,
          u.id,
          operation,
          fingerprint,
        ],
      );
      await audit(
        db,
        ac.company_id,
        p,
        u.id,
        "supplier.invoice.submitted",
        id,
        revision,
        { order: v.order },
      );
      return { id, revision };
    });
  }
  @Post(":id/review") async decide(
    @Req() req: IncomingMessage,
    @Param("p") p: string,
    @Param("id") raw: string,
    @Body() body: unknown,
  ) {
    const u = await identity(req),
      id = z.uuid().parse(raw),
      v = review.parse(body);
    return transaction(async (db) => {
      const ac = await projectCapability(db, p, u.id, "procurement");
      await db.query(lock, [p]);
      const invoice = (
        await db.query(
          `SELECT c.revision,c.author,c.currency=c.order_currency AND c.total_difference=0 AND c.excess_tax=0 AND c.excess_freight=0 AND NOT c.line_variance AND NOT c.receipt_shortage
          AND NOT EXISTS(SELECT 1 FROM invoice_goods_overage WHERE invoice_id=c.id AND excess>0) eligible,
    r.reviewer,r.decision,r.reason FROM invoice_comparison c LEFT JOIN supplier_invoice_reviews r ON r.invoice_id=c.id WHERE c.project_id=$1 AND c.id=$2`,
          [p, id],
        )
      ).rows[0];
      if (!invoice) throw new NotFoundException("Invoice unavailable.");
      if (invoice.author === u.id)
        throw new ForbiddenException(
          "Another project manager must review the invoice.",
        );
      if (invoice.decision) {
        if (
          invoice.reviewer === u.id &&
          invoice.decision === v.decision &&
          invoice.reason === v.reason
        )
          return v;
        throw new ConflictException("Invoice was already reviewed.");
      }
      if (v.decision === "matched" && !invoice.eligible)
        throw new ConflictException(
          "Invoice has unresolved order, receipt or amount differences.",
        );
      await db.query(
        "INSERT INTO supplier_invoice_reviews(project_id,invoice_id,reviewer,decision,reason) VALUES($1,$2,$3,$4,$5)",
        [p, id, u.id, v.decision, v.reason],
      );
      await audit(
        db,
        ac.company_id,
        p,
        u.id,
        "supplier.invoice." + v.decision,
        id,
        invoice.revision,
      );
      return v;
    });
  }
}
