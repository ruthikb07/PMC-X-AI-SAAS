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
import { qualityOperation } from "./quality-operation.ts";

const positiveMoney = z
  .string()
  .regex(/^\d{1,30}(\.\d{1,2})?$/)
  .refine((s) => /[1-9]/.test(s), "Amount must be greater than zero.");
const noteText = z.string().trim().min(1).max(800);
const commentText = z.string().trim().min(1).max(1600);
const version = z.int().min(0).max(2147483646);

const submission = z
  .strictObject({
    operation: z.uuid(),
    invoice: z.uuid(),
    paidOn: z.iso.date(),
    dueDate: z.iso.date().nullable().optional(),
    paymentMode: z.enum([
      "NEFT",
      "RTGS",
      "IMPS",
      "UPI",
      "CHEQUE",
      "DD",
      "BANK_TRANSFER",
    ]),
    instrumentReference: z.string().trim().min(1).max(120),
    amount: positiveMoney,
    accountNote: noteText,
    document: z.uuid(),
    documentRevision: z.int().positive(),
  })
  .refine(
    (v) => !v.dueDate || v.dueDate >= v.paidOn,
    "Scheduled due date must follow or equal the payment date.",
  );

const decision = z
  .strictObject({
    operation: z.uuid(),
    action: z.enum(["clear", "return", "request_void", "void", "decline_void"]),
    settledOn: z.iso.date().nullable().optional(),
    reason: commentText,
    expectedVersion: version,
  })
  .refine(
    (v) => v.action !== "clear" || Boolean(v.settledOn),
    "Enter the bank settlement date when clearing a supplier payment.",
  )
  .refine(
    (v) => v.action === "clear" || !v.settledOn,
    "Settlement date applies only when clearing a supplier payment.",
  );

async function lockSupplierPayments(db: PoolClient, p: string) {
  await db.query(
    "SELECT pg_advisory_xact_lock(hashtextextended($1::uuid::text,27))",
    [p],
  );
  await db.query(
    "SELECT pg_advisory_xact_lock(hashtextextended($1::uuid::text,83))",
    [p],
  );
}

@Controller("v1/projects/:p/supplier-payments")
export class SupplierPaymentsController {
  @Get()
  @Header("Cache-Control", "private, no-store")
  async register(@Req() req: IncomingMessage, @Param("p") p: string) {
    const user = await identity(req);
    return transaction(async (db) => {
      await db.query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ");
      await projectCapability(db, p, user.id, "commercial");

      const documents = (
        await db.query(
          `SELECT d.id, d.name, max(r.revision) AS revision
          FROM documents d JOIN document_revisions r ON (r.project_id,r.document_id)=(d.project_id,d.id)
          WHERE d.project_id=$1 GROUP BY d.id ORDER BY d.name, d.id`,
          [p],
        )
      ).rows;

      const balances = (
        await db.query(
          `SELECT invoice_id AS "invoiceId", order_id AS "orderId", order_number AS "orderNumber",
            supplier, invoice_reference AS "invoiceReference", revision, issued_on::text AS "issuedOn",
            currency, tax::text, freight::text, stated_total::text AS "statedTotal",
            pending_payment::text AS "pendingPayment", cleared_paid::text AS "clearedPaid",
            active_paid::text AS "activePaid", outstanding_payable::text AS "outstandingPayable",
            settled_outstanding::text AS "settledOutstanding"
          FROM supplier_invoice_balances
          WHERE project_id=$1
          ORDER BY issued_on DESC, order_number DESC, invoice_reference`,
          [p],
        )
      ).rows;

      const payments = (
        await db.query(
          `SELECT sp.id, sp.invoice_id AS "invoiceId", sb.invoice_reference AS "invoiceReference",
            sb.order_number AS "orderNumber", sb.supplier,
            sp.tranche_number AS "trancheNumber", sp.paid_on::text AS "paidOn",
            sp.due_date::text AS "dueDate", sp.payment_mode AS "paymentMode",
            sp.instrument_reference AS "instrumentReference", sp.currency, sp.amount::text,
            sp.account_note AS "accountNote", sp.document_id AS document,
            sp.document_revision AS "documentRevision", d.name AS "documentName",
            sp.actor, u.name AS preparer, sp.recorded_at::text AS "recordedAt",
            sp.version, sp.last_actor AS "lastActor", sp.status,
            sp.settled_on::text AS "settledOn", clr.name AS "clearedByName",
            coalesce((
              SELECT jsonb_agg(jsonb_build_object(
                'version', e.version, 'action', e.action, 'reason', e.reason,
                'actor', e.actor, 'name', eu.name, 'at', e.recorded_at
              ) ORDER BY e.version)
              FROM supplier_payment_events e JOIN "user" eu ON eu.id=e.actor
              WHERE (e.project_id,e.payment_id)=(sp.project_id,sp.id)
            ),'[]'::jsonb) AS events
          FROM supplier_payment_register sp
          JOIN supplier_invoice_balances sb ON (sb.project_id,sb.invoice_id)=(sp.project_id,sp.invoice_id)
          JOIN documents d ON (d.project_id,d.id)=(sp.project_id,sp.document_id)
          JOIN "user" u ON u.id=sp.actor
          LEFT JOIN "user" clr ON clr.id=sp.cleared_by
          WHERE sp.project_id=$1
          ORDER BY sp.recorded_at DESC, sp.tranche_number DESC, sp.id`,
          [p],
        )
      ).rows;

      const summary = (
        await db.query(
          `SELECT currency,
            count(*)::int AS "invoiceCount",
            coalesce(sum(stated_total),0)::numeric(32,2)::text AS "totalMatched",
            coalesce(sum(cleared_paid),0)::numeric(32,2)::text AS "clearedPaid",
            coalesce(sum(pending_payment),0)::numeric(32,2)::text AS "pendingPayment",
            coalesce(sum(outstanding_payable),0)::numeric(32,2)::text AS "outstandingPayable"
          FROM supplier_invoice_balances WHERE project_id=$1
          GROUP BY currency ORDER BY currency`,
          [p],
        )
      ).rows;

      return { viewer: user.id, documents, balances, payments, summary };
    });
  }

  @Post()
  async record(
    @Req() req: IncomingMessage,
    @Param("p") p: string,
    @Body() raw: unknown,
  ) {
    const user = await identity(req);
    const v = submission.parse(raw);
    return transaction(async (db) => {
      const ac = await projectCapability(db, p, user.id, "commercial");
      await lockSupplierPayments(db, p);
      const op = await qualityOperation(
        db,
        "supplier_payments",
        p,
        user.id,
        v.operation,
        v,
      );
      if (op.existing) return op.existing;

      const inv = (
        await db.query(
          `SELECT invoice_id, currency, stated_total, active_paid, outstanding_payable
          FROM supplier_invoice_balances WHERE project_id=$1 AND invoice_id=$2`,
          [p, v.invoice],
        )
      ).rows[0];
      if (!inv) {
        throw new ConflictException(
          "Select a matched supplier invoice with positive balance.",
        );
      }
      const nextTranche = (
        await db.query(
          "SELECT coalesce(max(tranche_number),0) + 1 AS next FROM supplier_payments WHERE project_id=$1 AND invoice_id=$2",
          [p, v.invoice],
        )
      ).rows[0].next;

      const {
        rows: [saved],
      } = await db.query(
        `INSERT INTO supplier_payments(
          project_id, invoice_id, tranche_number, paid_on, due_date,
          payment_mode, instrument_reference, currency, amount, account_note,
          document_id, document_revision, actor, operation, fingerprint
        ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)
        RETURNING id`,
        [
          p,
          v.invoice,
          nextTranche,
          v.paidOn,
          v.dueDate ?? null,
          v.paymentMode,
          v.instrumentReference,
          inv.currency,
          v.amount,
          v.accountNote,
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
        "supplier.payment.recorded",
        saved.id,
        1,
        {
          invoice: v.invoice,
          reference: v.instrumentReference,
          amount: v.amount,
        },
      );
      return saved;
    });
  }

  @Post(":id/events")
  async decide(
    @Req() req: IncomingMessage,
    @Param("p") p: string,
    @Param("id") rawId: string,
    @Body() raw: unknown,
  ) {
    const user = await identity(req);
    const id = z.uuid().parse(rawId);
    const v = decision.parse(raw);
    return transaction(async (db) => {
      const ac = await projectCapability(db, p, user.id, "commercial");
      await lockSupplierPayments(db, p);
      const op = await qualityOperation(
        db,
        "supplier_payment_events",
        p,
        user.id,
        v.operation,
        [id, v.expectedVersion, v.action, v.settledOn ?? null, v.reason],
      );
      if (op.existing) return op.existing;

      const pay = (
        await db.query(
          "SELECT id, invoice_id, tranche_number, version, status, actor, last_actor FROM supplier_payment_register WHERE project_id=$1 AND id=$2",
          [p, id],
        )
      ).rows[0];
      if (!pay) throw new NotFoundException("Supplier payment unavailable.");
      if (pay.version !== v.expectedVersion) {
        throw new ConflictException(
          "Refresh the supplier payment register before deciding.",
        );
      }
      if (
        (v.action === "clear" || v.action === "return") &&
        pay.actor === user.id
      ) {
        throw new ForbiddenException(
          "A different project manager must clear or return this supplier payment.",
        );
      }
      if (
        (v.action === "void" || v.action === "decline_void") &&
        pay.last_actor === user.id
      ) {
        throw new ForbiddenException(
          "A different project manager must decide this void request.",
        );
      }

      const nextVersion = pay.version + 1;
      const {
        rows: [saved],
      } = await db.query(
        `INSERT INTO supplier_payment_events(project_id, payment_id, version, action, settled_on, reason, actor, operation, fingerprint)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id`,
        [
          p,
          id,
          nextVersion,
          v.action,
          v.settledOn ?? null,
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
        "supplier.payment." + v.action,
        id,
        nextVersion,
        { invoice: pay.invoice_id },
      );
      return { id: saved.id, version: nextVersion };
    });
  }
}
