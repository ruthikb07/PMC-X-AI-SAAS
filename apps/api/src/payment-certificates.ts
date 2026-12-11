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
import { createHash } from "node:crypto";
import type { IncomingMessage } from "node:http";
import type { PoolClient } from "pg";
import { z } from "zod";
import { audit, identity, projectCapability, transaction } from "./access.ts";
import { qualityOperation } from "./quality-operation.ts";

const percent = z.string().regex(/^(100(\.0{1,3})?|\d{1,2}(\.\d{1,3})?)$/);
const money = z.string().regex(/^\d{1,30}(\.\d{1,2})?$/);
const reasonText = z.string().trim().min(1).max(800);
const commentText = z.string().trim().min(1).max(1600);
const version = z.int().min(0).max(2147483646);

const pricing = z
  .strictObject({
    bill: z.uuid(),
    supersedes: z.uuid().nullable().optional(),
    periodFrom: z.iso.date(),
    periodTo: z.iso.date(),
    taxPercent: percent.default("0"),
    advanceRecovery: money.default("0"),
    tdsPercent: percent.default("0"),
    gstTdsPercent: percent.default("0"),
    labourCessPercent: percent.default("0"),
    withheldAmount: money.default("0"),
    withheldReason: z.string().trim().max(800).nullable().optional(),
  })
  .refine(
    (v) => v.periodTo >= v.periodFrom,
    "Cut-off date must be on or after the period start date.",
  )
  .refine(
    (v) =>
      !/[1-9]/.test(v.withheldAmount) ||
      Boolean(v.withheldReason && v.withheldReason.trim().length > 0),
    "Enter a reason when withholding an amount on the certificate.",
  );

const submission = pricing.safeExtend({
  operation: z.uuid(),
  reference: z.string().trim().min(1).max(64).toUpperCase(),
  document: z.uuid(),
  documentRevision: z.int().positive(),
  note: commentText,
  previewToken: z
    .string()
    .regex(/^[0-9a-f]{64}$/)
    .optional(),
});

const authority = z.strictObject({
  operation: z.uuid(),
  reviewer: z.string().trim().min(1).max(128),
  currency: z.enum(["AED", "EUR", "GBP", "INR", "USD"]),
  ceiling: money,
  expectedRevision: version,
  reason: reasonText,
});

const decision = z.strictObject({
  operation: z.uuid(),
  action: z.enum(["certify", "return", "request_void", "void", "decline_void"]),
  reason: commentText,
  expectedVersion: version,
});

async function lockCertification(db: PoolClient, p: string) {
  // Maintain strict lock order 5 -> 76 everywhere to match SQL triggers and bill-reconciliation.ts.
  await db.query(
    "SELECT pg_advisory_xact_lock(hashtextextended($1::uuid::text,5))",
    [p],
  );
  await db.query(
    "SELECT pg_advisory_xact_lock(hashtextextended($1::uuid::text,76))",
    [p],
  );
}

async function computeQuote(
  db: PoolClient,
  p: string,
  v: z.infer<typeof pricing>,
) {
  const {
    rows: [calc],
  } = await db.query(
    `SELECT b.bill_id AS "billId", b.order_id AS "orderId", b.bill_reference AS "billReference",
      b.order_reference AS "orderReference", b.contractor, b.currency,
      ((SELECT coalesce(max(certificate_number),0) FROM payment_certificates WHERE project_id=$1 AND order_id=b.order_id) + 1)::int AS "certificateNumber",
      b.current_gross::text AS "grossCertified",
      $3::numeric(6,3)::text AS "taxPercent",
      round(b.current_gross * $3::numeric / 100, 2)::text AS "taxAmount",
      (b.current_gross + round(b.current_gross * $3::numeric / 100, 2))::text AS "grossIncludingTax",
      b.contract_retention::text AS "contractRetention",
      b.contract_deduction::text AS "contractDeduction",
      $4::numeric(32,2)::text AS "advanceRecovery",
      $5::numeric(6,3)::text AS "tdsPercent",
      round(b.current_gross * $5::numeric / 100, 2)::text AS "tdsAmount",
      $6::numeric(6,3)::text AS "gstTdsPercent",
      round(b.current_gross * $6::numeric / 100, 2)::text AS "gstTdsAmount",
      $7::numeric(6,3)::text AS "labourCessPercent",
      round(b.current_gross * $7::numeric / 100, 2)::text AS "labourCessAmount",
      (
        b.contract_retention + b.contract_deduction + $4::numeric(32,2)
        + round(b.current_gross * $5::numeric / 100, 2)
        + round(b.current_gross * $6::numeric / 100, 2)
        + round(b.current_gross * $7::numeric / 100, 2)
      )::text AS "totalRecoveries",
      $8::numeric(32,2)::text AS "withheldAmount",
      (
        b.current_gross + round(b.current_gross * $3::numeric / 100, 2)
        - (
          b.contract_retention + b.contract_deduction + $4::numeric(32,2)
          + round(b.current_gross * $5::numeric / 100, 2)
          + round(b.current_gross * $6::numeric / 100, 2)
          + round(b.current_gross * $7::numeric / 100, 2)
        )
        - $8::numeric(32,2)
      )::text AS "netPayable",
      ($9::date <= ((now() AT TIME ZONE 'UTC') + interval '14 hours')::date) AS "dateValid"
    FROM eligible_certification_bills b
    WHERE b.project_id=$1 AND b.bill_id=$2`,
    [
      p,
      v.bill,
      v.taxPercent,
      v.advanceRecovery,
      v.tdsPercent,
      v.gstTdsPercent,
      v.labourCessPercent,
      v.withheldAmount,
      v.periodTo,
    ],
  );
  if (!calc) {
    throw new ConflictException(
      "Select an uncertified, current accepted contractor RA bill without pending reversals.",
    );
  }
  if (!calc.dateValid) {
    throw new BadRequestException(
      "Certification cut-off date cannot be in the future.",
    );
  }
  if (calc.netPayable.startsWith("-")) {
    throw new BadRequestException(
      "Total recoveries and withheld hold exceed gross certified including tax.",
    );
  }
  if (v.supersedes) {
    const sup = await db.query(
      `SELECT 1 FROM payment_certificate_register c
      WHERE c.project_id=$1 AND c.id=$2 AND c.bill_id=$3 AND c.status IN ('returned','voided')
        AND NOT EXISTS (SELECT 1 FROM payment_certificates next_c WHERE next_c.project_id=$1 AND next_c.supersedes_id=$2)`,
      [p, v.supersedes, v.bill],
    );
    if (!sup.rowCount) {
      throw new ConflictException(
        "Only an unsuperseded returned or voided certificate on this bill can be superseded.",
      );
    }
  }
  const { dateValid: _dv, ...quote } = calc;
  const previewToken = createHash("sha256")
    .update(
      JSON.stringify([
        p,
        v.bill,
        v.supersedes ?? null,
        v.periodFrom,
        v.periodTo,
        v.withheldReason?.trim() || null,
        quote,
      ]),
    )
    .digest("hex");
  return {
    ...quote,
    supersedesId: v.supersedes ?? null,
    periodFrom: v.periodFrom,
    periodTo: v.periodTo,
    withheldReason: /[1-9]/.test(v.withheldAmount)
      ? v.withheldReason!.trim()
      : null,
    previewToken,
  };
}

@Controller("v1/projects/:p/payment-certificates")
export class PaymentCertificatesController {
  @Get()
  @Header("Cache-Control", "private, no-store")
  async register(@Req() req: IncomingMessage, @Param("p") p: string) {
    const user = await identity(req);
    return transaction(async (db) => {
      await db.query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ");
      const access = await projectCapability(db, p, user.id, "commercial");
      const managers = (
        await db.query(
          `SELECT u.id,u.name FROM members m JOIN "user" u ON u.id=m.user_id
          WHERE m.project_id=$1 AND m.role IN ('manager','commercial_manager') AND m.revoked_at IS NULL ORDER BY u.name,u.id`,
          [p],
        )
      ).rows;
      const limits = (
        await db.query(
          `SELECT l.reviewer,u.name AS "reviewerName",l.currency,l.revision,l.ceiling::text,
            l.reason,l.recorded_at AS "recordedAt"
          FROM payment_certification_limits l JOIN "user" u ON u.id=l.reviewer
          WHERE l.project_id=$1 ORDER BY l.reviewer,l.currency,l.revision DESC`,
          [p],
        )
      ).rows;
      const documents = (
        await db.query(
          `SELECT d.id,d.name,max(r.revision) AS revision
          FROM documents d JOIN document_revisions r ON (r.project_id,r.document_id)=(d.project_id,d.id)
          WHERE d.project_id=$1 GROUP BY d.id ORDER BY d.name,d.id`,
          [p],
        )
      ).rows;
      const eligibleBills = (
        await db.query(
          `SELECT b.bill_id AS "billId", b.order_id AS "orderId", b.bill_reference AS "billReference",
            b.order_reference AS "orderReference", b.contractor, b.currency,
            b.prior_bill_count AS "priorBillCount", b.previous_gross::text AS "previousGross",
            b.current_gross::text AS "currentGross", b.cumulative_gross::text AS "cumulativeGross",
            b.contract_retention::text AS "contractRetention", b.contract_deduction::text AS "contractDeduction",
            ((SELECT coalesce(max(certificate_number),0) FROM payment_certificates WHERE project_id=$1 AND order_id=b.order_id) + 1)::int AS "nextCertificateNumber"
          FROM eligible_certification_bills b
          WHERE b.project_id=$1 ORDER BY b.bill_recorded_at DESC,b.bill_id`,
          [p],
        )
      ).rows;
      const supersedable = (
        await db.query(
          `SELECT c.id, c.bill_id AS "billId", c.reference, c.certificate_number AS "certificateNumber", c.status
          FROM payment_certificate_register c
          WHERE c.project_id=$1 AND c.status IN ('returned','voided')
            AND NOT EXISTS (SELECT 1 FROM payment_certificates n WHERE n.project_id=$1 AND n.supersedes_id=c.id)
          ORDER BY c.certificate_number DESC,c.id`,
          [p],
        )
      ).rows;
      const certificates = (
        await db.query(
          `SELECT c.id, c.order_id AS "orderId", o.reference AS "orderReference", cr.name AS contractor,
            c.bill_id AS "billId", b.reference AS "billReference", c.supersedes_id AS "supersedesId",
            sup.reference AS "supersedesReference", c.certificate_number AS "certificateNumber",
            c.reference, c.period_from::text AS "periodFrom", c.period_to::text AS "periodTo",
            c.currency, c.gross_certified::text AS "grossCertified",
            c.tax_percent::text AS "taxPercent", c.tax_amount::text AS "taxAmount",
            c.gross_including_tax::text AS "grossIncludingTax",
            c.contract_retention::text AS "contractRetention", c.contract_deduction::text AS "contractDeduction",
            c.advance_recovery::text AS "advanceRecovery",
            c.tds_percent::text AS "tdsPercent", c.tds_amount::text AS "tdsAmount",
            c.gst_tds_percent::text AS "gstTdsPercent", c.gst_tds_amount::text AS "gstTdsAmount",
            c.labour_cess_percent::text AS "labourCessPercent", c.labour_cess_amount::text AS "labourCessAmount",
            c.total_recoveries::text AS "totalRecoveries",
            c.withheld_amount::text AS "withheldAmount", c.withheld_reason AS "withheldReason",
            c.net_payable::text AS "netPayable",
            c.document_id AS document, c.document_revision AS "documentRevision", d.name AS "documentName",
            c.note, c.actor, author.name AS preparer, c.submitted_at AS "submittedAt",
            c.version, c.last_actor AS "lastActor", c.status,
            c.certified_by AS "certifiedBy", certifier.name AS "certifierName", c.certified_at AS "certifiedAt",
            lim.ceiling::text AS "certifiedCeiling", lim.revision AS "limitRevision",
            coalesce((SELECT jsonb_agg(jsonb_build_object(
              'version',e.version,'action',e.action,'reason',e.reason,'actor',e.actor,'name',u.name,'at',e.recorded_at
            ) ORDER BY e.version)
              FROM payment_certificate_events e JOIN "user" u ON u.id=e.actor
              WHERE (e.project_id,e.certificate_id)=(c.project_id,c.id)), '[]'::jsonb) AS events
          FROM payment_certificate_register c
          JOIN work_orders o ON (o.project_id,o.id)=(c.project_id,c.order_id)
          JOIN contractor_revisions cr ON (cr.project_id,cr.contractor_id,cr.revision)=(o.project_id,o.contractor_id,o.contractor_revision)
          JOIN contractor_bills b ON (b.project_id,b.id)=(c.project_id,c.bill_id)
          JOIN documents d ON (d.project_id,d.id)=(c.project_id,c.document_id)
          JOIN "user" author ON author.id=c.actor
          LEFT JOIN payment_certificates sup ON (sup.project_id,sup.id)=(c.project_id,c.supersedes_id)
          LEFT JOIN "user" certifier ON certifier.id=c.certified_by
          LEFT JOIN payment_certification_limits lim ON (lim.project_id,lim.id)=(c.project_id,c.certified_limit_id)
          WHERE c.project_id=$1
          ORDER BY c.submitted_at DESC, c.certificate_number DESC, c.id`,
          [p],
        )
      ).rows;
      const uncertifiedByCurrency = (
        await db.query(
          `SELECT currency, count(*)::int AS "billCount",
            sum(current_gross)::text AS gross,
            sum(contract_retention)::text AS retention,
            sum(contract_deduction)::text AS deduction
          FROM eligible_certification_bills WHERE project_id=$1
          GROUP BY currency ORDER BY currency`,
          [p],
        )
      ).rows;
      const certifiedByCurrency = (
        await db.query(
          `SELECT currency, count(*)::int AS "certificateCount",
            sum(gross_certified)::text AS "grossCertified",
            sum(tax_amount)::text AS "taxAmount",
            sum(gross_including_tax)::text AS "grossIncludingTax",
            sum(total_recoveries)::text AS "totalRecoveries",
            sum(withheld_amount)::text AS "withheldAmount",
            sum(net_payable)::text AS "netPayable"
          FROM payment_certificate_register
          WHERE project_id=$1 AND status IN ('certified','void_requested')
          GROUP BY currency ORDER BY currency`,
          [p],
        )
      ).rows;
      return {
        viewer: user.id,
        owner: access.owner_id === user.id,
        managers,
        limits,
        documents,
        eligibleBills,
        supersedable,
        certificates,
        reconciliation: { uncertifiedByCurrency, certifiedByCurrency },
      };
    });
  }

  @Post("preview")
  async preview(
    @Req() req: IncomingMessage,
    @Param("p") p: string,
    @Body() raw: unknown,
  ) {
    const user = await identity(req),
      v = pricing.parse(raw);
    return transaction(async (db) => {
      await db.query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ");
      await projectCapability(db, p, user.id, "commercial");
      return computeQuote(db, p, v);
    });
  }

  @Post()
  async submit(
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
        "payment_certificates",
        p,
        user.id,
        v.operation,
        v,
      );
      if (op.existing) return op.existing;
      await lockCertification(db, p);
      const docLock = await db.query(
        "SELECT id FROM documents WHERE project_id=$1 AND id=$2 FOR UPDATE",
        [p, v.document],
      );
      if (!docLock.rowCount) {
        throw new NotFoundException("Supporting document unavailable.");
      }
      const {
        rows: [docRev],
      } = await db.query(
        "SELECT max(revision) AS current FROM document_revisions WHERE project_id=$1 AND document_id=$2",
        [p, v.document],
      );
      if (docRev.current !== v.documentRevision) {
        throw new ConflictException(
          "Select the current issued supporting document revision.",
        );
      }
      const calc = await computeQuote(db, p, v);
      if (v.previewToken && v.previewToken !== calc.previewToken) {
        throw new ConflictException(
          "The source bill or certificate figures changed. Preview the certificate again.",
        );
      }
      const {
        rows: [row],
      } = await db.query(
        `INSERT INTO payment_certificates(
          project_id,order_id,bill_id,supersedes_id,certificate_number,reference,period_from,period_to,
          currency,gross_certified,tax_percent,tax_amount,gross_including_tax,
          contract_retention,contract_deduction,advance_recovery,
          tds_percent,tds_amount,gst_tds_percent,gst_tds_amount,labour_cess_percent,labour_cess_amount,
          total_recoveries,withheld_amount,withheld_reason,net_payable,
          document_id,document_revision,note,actor,operation,fingerprint
        ) VALUES(
          $1,$2,$3,$4,$5,$6,$7,$8,
          $9,$10,$11,$12,$13,
          $14,$15,$16,
          $17,$18,$19,$20,$21,$22,
          $23,$24,$25,$26,
          $27,$28,$29,$30,$31,$32
        ) RETURNING id`,
        [
          p,
          calc.orderId,
          calc.billId,
          calc.supersedesId,
          calc.certificateNumber,
          v.reference,
          calc.periodFrom,
          calc.periodTo,
          calc.currency,
          calc.grossCertified,
          calc.taxPercent,
          calc.taxAmount,
          calc.grossIncludingTax,
          calc.contractRetention,
          calc.contractDeduction,
          calc.advanceRecovery,
          calc.tdsPercent,
          calc.tdsAmount,
          calc.gstTdsPercent,
          calc.gstTdsAmount,
          calc.labourCessPercent,
          calc.labourCessAmount,
          calc.totalRecoveries,
          calc.withheldAmount,
          calc.withheldReason,
          calc.netPayable,
          v.document,
          v.documentRevision,
          v.note,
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
        "payment-certificate.submitted",
        row.id,
        1,
        {
          reference: v.reference,
          bill: calc.billId,
          netPayable: calc.netPayable,
        },
      );
      return row;
    });
  }

  @Post("limits")
  async reviseAuthority(
    @Req() req: IncomingMessage,
    @Param("p") p: string,
    @Body() raw: unknown,
  ) {
    const user = await identity(req),
      v = authority.parse(raw);
    return transaction(async (db) => {
      const ac = await projectCapability(db, p, user.id, "commercial");
      if (user.id !== ac.owner_id) {
        throw new ForbiddenException(
          "Only the company owner can delegate payment certification authority.",
        );
      }
      const op = await qualityOperation(
        db,
        "payment_certification_limits",
        p,
        user.id,
        v.operation,
        v,
      );
      if (op.existing) return op.existing;
      await lockCertification(db, p);
      const target = await db.query(
        "SELECT user_id FROM members WHERE project_id=$1 AND user_id=$2 AND role IN ('manager','commercial_manager') AND revoked_at IS NULL FOR SHARE",
        [p, v.reviewer],
      );
      if (!target.rowCount) {
        throw new BadRequestException("Select an active project manager.");
      }
      const {
        rows: [prior],
      } = await db.query(
        "SELECT coalesce(max(revision),0) AS revision FROM payment_certification_limits WHERE project_id=$1 AND reviewer=$2 AND currency=$3",
        [p, v.reviewer, v.currency],
      );
      if (prior.revision !== v.expectedRevision) {
        throw new ConflictException(
          "Refresh the current payment certification authority.",
        );
      }
      const {
        rows: [row],
      } = await db.query(
        `INSERT INTO payment_certification_limits(project_id,reviewer,currency,revision,ceiling,reason,actor,operation,fingerprint)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id`,
        [
          p,
          v.reviewer,
          v.currency,
          v.expectedRevision + 1,
          v.ceiling,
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
        "payment-certificate.authority.revised",
        row.id,
        v.expectedRevision + 1,
        { reviewer: v.reviewer, currency: v.currency, ceiling: v.ceiling },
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
        "payment_certificate_events",
        p,
        user.id,
        v.operation,
        [id, v],
      );
      if (op.existing) return op.existing;
      await lockCertification(db, p);
      const {
        rows: [prior],
      } = await db.query(
        "SELECT * FROM payment_certificate_register WHERE project_id=$1 AND id=$2",
        [p, id],
      );
      if (!prior) {
        throw new NotFoundException("Payment certificate unavailable.");
      }
      if (prior.version !== v.expectedVersion) {
        throw new ConflictException(
          "Refresh the payment certificate before deciding.",
        );
      }
      let limitId: string | null = null;
      if (v.action === "certify" || v.action === "return") {
        if (prior.status !== "submitted") {
          throw new ConflictException(
            "This payment certificate action is no longer available.",
          );
        }
        if (prior.actor === user.id) {
          throw new ForbiddenException(
            "A different project manager must review this payment certificate.",
          );
        }
        if (v.action === "certify") {
          const {
            rows: [docRev],
          } = await db.query(
            "SELECT max(revision) AS current FROM document_revisions WHERE project_id=$1 AND document_id=$2",
            [p, prior.document_id],
          );
          if (docRev.current !== prior.document_revision) {
            throw new ConflictException(
              "Supporting evidence document was superseded; return and resubmit against current revision.",
            );
          }
          const {
            rows: [latest],
          } = await db.query(
            `SELECT id, greatest($4::numeric, $5::numeric) <= ceiling AS sufficient
            FROM payment_certification_limits
            WHERE project_id=$1 AND reviewer=$2 AND currency=$3
            ORDER BY revision DESC LIMIT 1`,
            [
              p,
              user.id,
              prior.currency,
              prior.gross_including_tax,
              prior.net_payable,
            ],
          );
          if (!latest?.sufficient) {
            throw new ForbiddenException(
              "This payment certificate exceeds your current certification authority ceiling.",
            );
          }
          limitId = latest.id;
        }
      } else if (v.action === "request_void") {
        if (prior.status !== "certified") {
          throw new ConflictException(
            "Only a certified payment certificate can be requested for voiding.",
          );
        }
        // Acquire lock 77 after 5 -> 76 before checking active disbursements.
        await db.query(
          "SELECT pg_advisory_xact_lock(hashtextextended($1::uuid::text,77))",
          [p],
        );
        const activeDisbursement = await db.query(
          "SELECT 1 FROM payment_disbursement_register WHERE project_id=$1 AND certificate_id=$2 AND status NOT IN ('returned','voided') LIMIT 1",
          [p, id],
        );
        if (activeDisbursement.rowCount) {
          throw new ConflictException(
            "Return or void all active payment disbursements on this certificate before requesting a void.",
          );
        }
      } else {
        if (prior.status !== "void_requested") {
          throw new ConflictException(
            "This payment certificate void action is no longer available.",
          );
        }
        if (prior.last_actor === user.id) {
          throw new ForbiddenException(
            "A different project manager must decide this void request.",
          );
        }
        if (v.action === "void") {
          await db.query(
            "SELECT pg_advisory_xact_lock(hashtextextended($1::uuid::text,77))",
            [p],
          );
          const activeDisbursement = await db.query(
            "SELECT 1 FROM payment_disbursement_register WHERE project_id=$1 AND certificate_id=$2 AND status NOT IN ('returned','voided') LIMIT 1",
            [p, id],
          );
          if (activeDisbursement.rowCount) {
            throw new ConflictException(
              "Return or void all active payment disbursements on this certificate before voiding it.",
            );
          }
        }
      }
      const {
        rows: [row],
      } = await db.query(
        `INSERT INTO payment_certificate_events(project_id,certificate_id,version,action,reason,limit_id,actor,operation,fingerprint)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id`,
        [
          p,
          id,
          prior.version + 1,
          v.action,
          v.reason,
          limitId,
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
        "payment-certificate." + v.action,
        id,
        prior.version + 1,
        { reference: prior.reference },
      );
      return row;
    });
  }
}
