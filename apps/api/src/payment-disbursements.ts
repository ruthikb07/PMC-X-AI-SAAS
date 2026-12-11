import {
  BadRequestException,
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
    certificate: z.uuid(),
    disbursedOn: z.iso.date(),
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
    (v) => !v.dueDate || v.dueDate >= v.disbursedOn,
    "Scheduled due date must be on or after the disbursement date.",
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
    "Enter the bank settlement date when clearing a disbursement.",
  )
  .refine(
    (v) => v.action === "clear" || !v.settledOn,
    "Settlement date applies only when clearing a disbursement.",
  );

async function lockDisbursements(db: PoolClient, p: string) {
  // Maintain strict lock order 5 -> 76 -> 77 to avoid deadlocks with billing and certification.
  await db.query(
    "SELECT pg_advisory_xact_lock(hashtextextended($1::uuid::text,5))",
    [p],
  );
  await db.query(
    "SELECT pg_advisory_xact_lock(hashtextextended($1::uuid::text,76))",
    [p],
  );
  await db.query(
    "SELECT pg_advisory_xact_lock(hashtextextended($1::uuid::text,77))",
    [p],
  );
}

@Controller("v1/projects/:p/payment-disbursements")
export class PaymentDisbursementsController {
  @Get()
  @Header("Cache-Control", "private, no-store")
  async register(@Req() req: IncomingMessage, @Param("p") p: string) {
    const user = await identity(req);
    return transaction(async (db) => {
      await db.query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ");
      await projectCapability(db, p, user.id, "commercial");
      const documents = (
        await db.query(
          `SELECT d.id,d.name,max(r.revision) AS revision
          FROM documents d JOIN document_revisions r ON (r.project_id,r.document_id)=(d.project_id,d.id)
          WHERE d.project_id=$1 GROUP BY d.id ORDER BY d.name,d.id`,
          [p],
        )
      ).rows;
      const certificateBalances = (
        await db.query(
          `SELECT certificate_id AS "certificateId", order_id AS "orderId", order_reference AS "orderReference",
            contractor, bill_id AS "billId", bill_reference AS "billReference",
            certificate_number AS "certificateNumber", certificate_reference AS "certificateReference",
            period_from::text AS "periodFrom", period_to::text AS "periodTo",
            currency, gross_certified::text AS "grossCertified", tax_amount::text AS "taxAmount",
            gross_including_tax::text AS "grossIncludingTax", total_recoveries::text AS "totalRecoveries",
            withheld_amount::text AS "withheldAmount", certified_payable::text AS "certifiedPayable",
            certificate_status AS "certificateStatus",
            pending_disbursement::text AS "pendingDisbursement", cleared_paid::text AS "clearedPaid",
            active_disbursed::text AS "activeDisbursed", outstanding_payable::text AS "outstandingPayable",
            settled_outstanding::text AS "settledOutstanding", past_due_in_flight::text AS "pastDueInFlight"
          FROM certified_payment_balances
          WHERE project_id=$1
          ORDER BY certified_at DESC, certificate_number DESC, certificate_id`,
          [p],
        )
      ).rows;
      const disbursements = (
        await db.query(
          `SELECT d.id, d.certificate_id AS "certificateId", c.reference AS "certificateReference",
            c.certificate_number AS "certificateNumber", o.reference AS "orderReference",
            cr.name AS contractor, b.reference AS "billReference",
            d.tranche_number AS "trancheNumber", d.disbursed_on::text AS "disbursedOn",
            d.due_date::text AS "dueDate", d.payment_mode AS "paymentMode",
            d.instrument_reference AS "instrumentReference", d.currency, d.amount::text,
            d.account_note AS "accountNote", d.document_id AS document,
            d.document_revision AS "documentRevision", doc.name AS "documentName",
            d.actor, author.name AS preparer, d.recorded_at AS "recordedAt",
            d.version, d.last_actor AS "lastActor", d.status,
            d.settled_on::text AS "settledOn", clearer.name AS "clearedByName",
            d.cleared_at AS "clearedAt",
            (d.status = 'recorded' AND d.due_date IS NOT NULL AND d.due_date < (now() AT TIME ZONE 'UTC')::date) AS overdue,
            coalesce((SELECT jsonb_agg(jsonb_build_object(
              'version',e.version,'action',e.action,'settledOn',e.settled_on::text,
              'reason',e.reason,'actor',e.actor,'name',u.name,'at',e.recorded_at
            ) ORDER BY e.version)
              FROM payment_disbursement_events e JOIN "user" u ON u.id=e.actor
              WHERE (e.project_id,e.disbursement_id)=(d.project_id,d.id)), '[]'::jsonb) AS events
          FROM payment_disbursement_register d
          JOIN payment_certificates c ON (c.project_id,c.id)=(d.project_id,d.certificate_id)
          JOIN work_orders o ON (o.project_id,o.id)=(c.project_id,c.order_id)
          JOIN contractor_revisions cr ON (cr.project_id,cr.contractor_id,cr.revision)=(o.project_id,o.contractor_id,o.contractor_revision)
          JOIN contractor_bills b ON (b.project_id,b.id)=(c.project_id,c.bill_id)
          JOIN documents doc ON (doc.project_id,doc.id)=(d.project_id,d.document_id)
          JOIN "user" author ON author.id=d.actor
          LEFT JOIN "user" clearer ON clearer.id=d.cleared_by
          WHERE d.project_id=$1
          ORDER BY d.recorded_at DESC, d.tranche_number DESC, d.id`,
          [p],
        )
      ).rows;
      const byCurrency = (
        await db.query(
          `WITH uncert AS (
            SELECT currency, count(*)::int AS uncertified_bills,
              coalesce(sum(current_gross),0)::numeric(32,2) AS uncertified_gross
            FROM eligible_certification_bills WHERE project_id=$1 GROUP BY currency
          ), cert AS (
            SELECT currency, count(*)::int AS certified_count,
              coalesce(sum(certified_payable),0)::numeric(32,2) AS certified_payable,
              coalesce(sum(pending_disbursement),0)::numeric(32,2) AS pending_disbursement,
              coalesce(sum(cleared_paid),0)::numeric(32,2) AS cleared_paid,
              coalesce(sum(outstanding_payable),0)::numeric(32,2) AS outstanding_payable,
              coalesce(sum(past_due_in_flight),0)::numeric(32,2) AS past_due_in_flight
            FROM certified_payment_balances WHERE project_id=$1 GROUP BY currency
          )
          SELECT coalesce(u.currency,c.currency) AS currency,
            coalesce(u.uncertified_bills,0) AS "uncertifiedBills",
            coalesce(u.uncertified_gross,0)::text AS "uncertifiedGross",
            coalesce(c.certified_count,0) AS "certifiedCount",
            coalesce(c.certified_payable,0)::text AS "certifiedPayable",
            coalesce(c.pending_disbursement,0)::text AS "pendingDisbursement",
            coalesce(c.cleared_paid,0)::text AS "clearedPaid",
            coalesce(c.outstanding_payable,0)::text AS "outstandingPayable",
            coalesce(c.past_due_in_flight,0)::text AS "pastDueInFlight"
          FROM uncert u FULL OUTER JOIN cert c ON c.currency=u.currency
          ORDER BY currency`,
          [p],
        )
      ).rows;
      return {
        viewer: user.id,
        documents,
        certificateBalances,
        disbursements,
        reconciliation: { byCurrency },
      };
    });
  }

  @Post()
  async record(
    @Req() req: IncomingMessage,
    @Param("p") p: string,
    @Body() raw: unknown,
  ) {
    const user = await identity(req),
      v = submission.parse(raw);
    return transaction(async (db) => {
      const ac = await projectCapability(db, p, user.id, "commercial");
      const op = await qualityOperation(
        db,
        "payment_disbursements",
        p,
        user.id,
        v.operation,
        v,
      );
      if (op.existing) return op.existing;
      await lockDisbursements(db, p);

      const {
        rows: [dateCheck],
      } = await db.query(
        "SELECT ($1::date <= ((now() AT TIME ZONE 'UTC') + interval '14 hours')::date) AS ok",
        [v.disbursedOn],
      );
      if (!dateCheck.ok) {
        throw new BadRequestException(
          "Disbursement date cannot be in the future.",
        );
      }

      const docLock = await db.query(
        "SELECT id FROM documents WHERE project_id=$1 AND id=$2 FOR UPDATE",
        [p, v.document],
      );
      if (!docLock.rowCount) {
        throw new NotFoundException("Payment advice document unavailable.");
      }
      const {
        rows: [docRev],
      } = await db.query(
        "SELECT max(revision) AS current FROM document_revisions WHERE project_id=$1 AND document_id=$2",
        [p, v.document],
      );
      if (docRev.current !== v.documentRevision) {
        throw new ConflictException(
          "Select the current issued payment advice document revision.",
        );
      }

      const {
        rows: [balance],
      } = await db.query(
        `SELECT certificate_id, currency, certificate_status, outstanding_payable,
          (outstanding_payable >= $3::numeric(32,2)) AS fits
        FROM certified_payment_balances
        WHERE project_id=$1 AND certificate_id=$2`,
        [p, v.certificate, v.amount],
      );
      if (!balance || balance.certificate_status !== "certified") {
        throw new ConflictException(
          "Select an active certified payment certificate.",
        );
      }
      if (!balance.fits) {
        throw new ConflictException(
          "Disbursement exceeds remaining certified net payable balance.",
        );
      }

      const dup = await db.query(
        `SELECT 1 FROM payment_disbursement_register
        WHERE project_id=$1 AND payment_mode=$2 AND upper(trim(instrument_reference))=upper(trim($3))
          AND status NOT IN ('returned','voided') LIMIT 1`,
        [p, v.paymentMode, v.instrumentReference],
      );
      if (dup.rowCount) {
        throw new ConflictException(
          "An active disbursement with this payment mode and reference already exists.",
        );
      }

      const {
        rows: [seq],
      } = await db.query(
        "SELECT (coalesce(max(tranche_number),0) + 1)::int AS next FROM payment_disbursements WHERE project_id=$1 AND certificate_id=$2",
        [p, v.certificate],
      );

      const {
        rows: [row],
      } = await db.query(
        `INSERT INTO payment_disbursements(
          project_id,certificate_id,tranche_number,disbursed_on,due_date,payment_mode,instrument_reference,
          currency,amount,account_note,document_id,document_revision,actor,operation,fingerprint
        ) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15) RETURNING id`,
        [
          p,
          v.certificate,
          seq.next,
          v.disbursedOn,
          v.dueDate ?? null,
          v.paymentMode,
          v.instrumentReference,
          balance.currency,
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
        "payment-disbursement.recorded",
        row.id,
        1,
        {
          certificate: v.certificate,
          mode: v.paymentMode,
          reference: v.instrumentReference,
          amount: v.amount,
        },
      );
      return row;
    });
  }

  @Post(":id/events")
  async decide(
    @Req() req: IncomingMessage,
    @Param("p") p: string,
    @Param("id") id: string,
    @Body() raw: unknown,
  ) {
    const user = await identity(req),
      v = decision.parse(raw);
    z.uuid().parse(id);
    return transaction(async (db) => {
      const ac = await projectCapability(db, p, user.id, "commercial");
      const op = await qualityOperation(
        db,
        "payment_disbursement_events",
        p,
        user.id,
        v.operation,
        [id, v],
      );
      if (op.existing) return op.existing;
      await lockDisbursements(db, p);

      const {
        rows: [prior],
      } = await db.query(
        "SELECT *, disbursed_on::text AS disbursed_on_text FROM payment_disbursement_register WHERE project_id=$1 AND id=$2",
        [p, id],
      );
      if (!prior) {
        throw new NotFoundException("Payment disbursement unavailable.");
      }
      if (prior.version !== v.expectedVersion) {
        throw new ConflictException(
          "Refresh the payment disbursement before deciding.",
        );
      }

      if (v.action === "clear" || v.action === "return") {
        if (prior.status !== "recorded") {
          throw new ConflictException(
            "This disbursement action is no longer available.",
          );
        }
        if (prior.actor === user.id) {
          throw new ForbiddenException(
            "A different project manager must verify or return this disbursement.",
          );
        }
        if (v.action === "clear") {
          const {
            rows: [dateCheck],
          } = await db.query(
            "SELECT ($1::date >= $2::date AND $1::date <= ((now() AT TIME ZONE 'UTC') + interval '14 hours')::date) AS ok",
            [v.settledOn, prior.disbursed_on_text],
          );
          if (!dateCheck.ok) {
            throw new BadRequestException(
              "Bank settlement date must be on or after the disbursement date and not in the future.",
            );
          }
        }
      } else if (v.action === "request_void") {
        if (prior.status !== "cleared") {
          throw new ConflictException(
            "Only a cleared payment disbursement can be requested for voiding.",
          );
        }
      } else {
        if (prior.status !== "void_requested") {
          throw new ConflictException(
            "This disbursement void action is no longer available.",
          );
        }
        if (prior.last_actor === user.id) {
          throw new ForbiddenException(
            "A different project manager must decide this disbursement void request.",
          );
        }
      }

      const {
        rows: [row],
      } = await db.query(
        `INSERT INTO payment_disbursement_events(project_id,disbursement_id,version,action,settled_on,reason,actor,operation,fingerprint)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id`,
        [
          p,
          id,
          prior.version + 1,
          v.action,
          v.action === "clear" ? v.settledOn : null,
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
        "payment-disbursement." + v.action,
        id,
        prior.version + 1,
        { reference: prior.instrument_reference },
      );
      return row;
    });
  }
}
