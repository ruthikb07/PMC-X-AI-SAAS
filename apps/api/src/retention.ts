import {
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
import type { IncomingMessage } from "node:http";
import type { PoolClient } from "pg";
import { z } from "zod";
import { audit, identity, projectCapability, transaction } from "./access.ts";
import { qualityOperation } from "./quality-operation.ts";

const positiveMoney = z
  .string()
  .regex(/^\d{1,30}(\.\d{1,2})?$/)
  .refine((s) => /[1-9]/.test(s), "Amount must be greater than zero.");
const payoutSubmission = z
  .strictObject({
    operation: z.uuid(),
    bill: z.uuid(),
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
    accountNote: z.string().trim().min(1).max(800),
    document: z.uuid(),
    documentRevision: z.int().positive(),
  })
  .refine(
    (v) => !v.dueDate || v.dueDate >= v.paidOn,
    "Scheduled due date must follow or equal payout date.",
  );
const payoutDecision = z
  .strictObject({
    operation: z.uuid(),
    action: z.enum(["clear", "return", "request_void", "void", "decline_void"]),
    settledOn: z.iso.date().nullable().optional(),
    reason: z.string().trim().min(1).max(1600),
    expectedVersion: z.int().min(0).max(2147483646),
  })
  .refine(
    (v) => v.action !== "clear" || Boolean(v.settledOn),
    "Enter the bank settlement date when clearing a retention payout.",
  )
  .refine(
    (v) => v.action === "clear" || !v.settledOn,
    "Settlement date applies only when clearing a retention payout.",
  );

async function lockRetentionPayouts(db: PoolClient, p: string) {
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
  await db.query(
    "SELECT pg_advisory_xact_lock(hashtextextended($1::uuid::text,84))",
    [p],
  );
}

const reason = z.string().trim().min(1).max(1000);
const input = z.strictObject({
  operation: z.uuid(),
  bill: z.uuid(),
  restores: z.uuid().optional(),
  amount: z
    .string()
    .regex(/^\d{1,30}(\.\d{1,2})?$/)
    .refine((s) => /[1-9]/.test(s)),
  document: z.uuid(),
  revision: z.number().int().positive(),
  reason,
});
const decision = z.strictObject({
  decision: z.enum(["approved", "declined"]),
  reason,
});
type Terms = Omit<z.infer<typeof input>, "operation" | "reason">;
const balances = `SELECT b.id bill,b.reference,o.reference work_order,bo.currency,w.retained,
  coalesce(sum(m.released),0)::numeric(32,2) released,(w.retained-coalesce(sum(m.released),0))::numeric(32,2) outstanding
  FROM contractor_bills b JOIN work_orders o ON o.id=b.order_id JOIN boq_versions bo ON (bo.project_id,bo.revision)=(o.project_id,o.boq_revision)
  JOIN effective_contractor_bill_reviews v ON v.bill_id=b.id JOIN contractor_bill_withholdings w ON w.bill_id=b.id
  LEFT JOIN approved_retention_movements m ON m.bill_id=b.id WHERE b.project_id=$1 AND w.retained>0
  GROUP BY b.id,o.reference,bo.currency,w.retained`;
async function eligible(db: PoolClient, p: string, v: Terms) {
  // Issuance locks the document row before adding a revision.
  const doc = await db.query(
    "SELECT id FROM documents WHERE project_id=$1 AND id=$2 AND audience='project' FOR UPDATE",
    [p, v.document],
  );
  if (!doc.rowCount)
    throw new NotFoundException("Evidence document unavailable.");
  const revision = await db.query(
    "SELECT max(revision) latest FROM document_revisions WHERE project_id=$1 AND document_id=$2",
    [p, v.document],
  );
  if (revision.rows[0].latest !== v.revision)
    throw new ConflictException(
      "Select the current issued revision of the evidence.",
    );
  if (v.restores) {
    const available = await db.query(
      `SELECT r.id FROM approved_retention_movements r LEFT JOIN approved_retention_movements s ON s.restores=r.id
      WHERE r.project_id=$1 AND r.bill_id=$2 AND r.id=$3 AND r.restores IS NULL
      GROUP BY r.id,r.amount HAVING r.amount-coalesce(sum(s.amount),0)>=$4::numeric`,
      [p, v.bill, v.restores, v.amount],
    );
    if (!available.rowCount)
      throw new ConflictException(
        "The original approved release has insufficient value to restore.",
      );
    return;
  }
  const allowed = await db.query(
    `SELECT 1 FROM (` +
      balances +
      `) x WHERE bill=$2 AND outstanding>=$3::numeric
    AND NOT EXISTS(SELECT 1 FROM contractor_bill_reversals r LEFT JOIN contractor_reversal_reviews v ON v.reversal_id=r.id WHERE r.bill_id=$2 AND v.reversal_id IS NULL)
    AND NOT EXISTS(SELECT 1 FROM contractor_bill_allocations a JOIN measurements m ON m.id=a.measurement_id JOIN replacements r ON r.previous_id=m.report_id WHERE a.bill_id=$2)`,
    [p, v.bill, v.amount],
  );
  if (!allowed.rowCount)
    throw new ConflictException(
      "Release requires current accepted evidence and sufficient outstanding retention on a bill without a pending reversal.",
    );
}
@Controller("v1/projects/:p/retention")
export class RetentionController {
  @Get() async list(@Req() req: IncomingMessage, @Param("p") p: string) {
    const user = await identity(req);
    return transaction(async (db) => {
      await db.query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ");
      await projectCapability(db, p, user.id, "commercial");
      const bills = (
        await db.query(
          "SELECT x.*,sum(outstanding) OVER(PARTITION BY work_order,currency)::numeric(32,2) order_outstanding FROM (" +
            balances +
            ") x ORDER BY work_order,reference",
          [p],
        )
      ).rows;
      const documents = (
        await db.query(
          "SELECT d.id,d.name,max(r.revision) revision FROM documents d JOIN document_revisions r ON r.document_id=d.id WHERE d.project_id=$1 AND d.audience='project' GROUP BY d.id ORDER BY d.name",
          [p],
        )
      ).rows;
      const allDocuments = (
        await db.query(
          "SELECT d.id,d.name,max(r.revision) revision FROM documents d JOIN document_revisions r ON r.document_id=d.id WHERE d.project_id=$1 GROUP BY d.id ORDER BY d.name",
          [p],
        )
      ).rows;
      const entries = (
        await db.query(
          `SELECT r.id,r.bill_id,r.restores,r.amount,r.reason,r.document_id,r.revision,d.name document,b.reference,r.created_at,o.reference work_order,bo.currency,
        r.requester=$2 own,u.name requester,coalesce(v.decision,'pending') status,a.name reviewer,v.reason review_reason,v.reviewed_at,
        CASE WHEN v.decision='approved' AND r.restores IS NULL THEN (r.amount-coalesce((SELECT sum(s.amount) FROM approved_retention_movements s WHERE s.restores=r.id),0))::numeric(32,2) END restorable
        FROM retention_requests r JOIN documents d ON d.id=r.document_id JOIN contractor_bills b ON b.id=r.bill_id JOIN "user" u ON u.id=r.requester
        JOIN work_orders o ON o.id=b.order_id JOIN boq_versions bo ON (bo.project_id,bo.revision)=(o.project_id,o.boq_revision)
        LEFT JOIN retention_reviews v ON v.request_id=r.id LEFT JOIN "user" a ON a.id=v.reviewer WHERE r.project_id=$1 ORDER BY r.created_at DESC,r.id`,
          [p, user.id],
        )
      ).rows;
      const payoutBalances = (
        await db.query(
          `SELECT bill_id AS "billId", bill_reference AS "billReference", order_id AS "orderId",
            work_order AS "workOrder", currency, retained::text, approved_released::text AS "approvedReleased",
            remaining_held::text AS "remainingHeld", pending_payout::text AS "pendingPayout",
            cleared_payout::text AS "clearedPayout", active_payout::text AS "activePayout",
            payable_released_balance::text AS "payableReleasedBalance",
            unsettled_released_balance::text AS "unsettledReleasedBalance"
          FROM contractor_retention_balances
          WHERE project_id=$1 ORDER BY work_order, bill_reference`,
          [p],
        )
      ).rows;
      const deductionRegister = (
        await db.query(
          `SELECT order_id AS "orderId", order_reference AS "orderReference", contract_id AS "contractId",
            contractor, currency, accepted_gross::text AS "acceptedGross",
            total_retention_withheld::text AS "totalRetentionWithheld",
            total_retention_released::text AS "totalRetentionReleased",
            total_retention_paid::text AS "totalRetentionPaid",
            bill_agreed_deductions::text AS "billAgreedDeductions",
            certified_contract_deduction::text AS "certifiedContractDeduction",
            certified_advance_recovery::text AS "certifiedAdvanceRecovery",
            certified_tds::text AS "certifiedTds",
            certified_gst_tds::text AS "certifiedGstTds",
            certified_labour_cess::text AS "certifiedLabourCess",
            certified_withheld_holds::text AS "certifiedWithheldHolds"
          FROM project_deduction_register WHERE project_id=$1 ORDER BY order_reference`,
          [p],
        )
      ).rows;
      const payouts = (
        await db.query(
          `SELECT rp.id, rp.bill_id AS "billId", rb.bill_reference AS "billReference", rb.work_order AS "workOrder",
            rp.tranche_number AS "trancheNumber", rp.paid_on::text AS "paidOn", rp.due_date::text AS "dueDate",
            rp.payment_mode AS "paymentMode", rp.instrument_reference AS "instrumentReference",
            rp.currency, rp.amount::text, rp.account_note AS "accountNote",
            rp.document_id AS document, rp.document_revision AS "documentRevision", d.name AS "documentName",
            rp.actor, u.name AS preparer, rp.recorded_at::text AS "recordedAt",
            rp.version, rp.last_actor AS "lastActor", rp.status,
            rp.settled_on::text AS "settledOn", clr.name AS "clearedByName",
            coalesce((
              SELECT jsonb_agg(jsonb_build_object(
                'version', e.version, 'action', e.action, 'reason', e.reason,
                'actor', e.actor, 'name', eu.name, 'at', e.recorded_at
              ) ORDER BY e.version)
              FROM retention_payout_events e JOIN "user" eu ON eu.id=e.actor
              WHERE (e.project_id,e.payout_id)=(rp.project_id,rp.id)
            ),'[]'::jsonb) AS events
          FROM retention_payout_register rp
          JOIN contractor_retention_balances rb ON (rb.project_id,rb.bill_id)=(rp.project_id,rp.bill_id)
          JOIN documents d ON (d.project_id,d.id)=(rp.project_id,rp.document_id)
          JOIN "user" u ON u.id=rp.actor
          LEFT JOIN "user" clr ON clr.id=rp.cleared_by
          WHERE rp.project_id=$1
          ORDER BY rp.recorded_at DESC, rp.tranche_number DESC, rp.id`,
          [p],
        )
      ).rows;
      return {
        viewer: user.id,
        bills,
        documents,
        allDocuments,
        entries,
        payoutBalances,
        deductionRegister,
        payouts,
      };
    });
  }
  @Post() async request(
    @Req() req: IncomingMessage,
    @Param("p") p: string,
    @Body() body: unknown,
  ) {
    const user = await identity(req),
      v = input.parse(body);
    return transaction(async (db) => {
      const ac = await projectCapability(db, p, user.id, "commercial");
      await db.query(
        "SELECT pg_advisory_xact_lock(hashtextextended($1::uuid::text,5))",
        [p],
      );
      const old = (
        await db.query(
          `SELECT id,(bill_id=$4 AND restores IS NOT DISTINCT FROM $5::uuid AND amount=$6 AND document_id=$7 AND revision=$8 AND reason=$9) same
        FROM retention_requests WHERE project_id=$1 AND requester=$2 AND operation=$3`,
          [
            p,
            user.id,
            v.operation,
            v.bill,
            v.restores ?? null,
            v.amount,
            v.document,
            v.revision,
            v.reason,
          ],
        )
      ).rows[0];
      if (old) {
        if (!old.same)
          throw new ConflictException(
            "This operation recorded different retention terms.",
          );
        return { id: old.id };
      }
      await eligible(db, p, v);
      const { id } = (
        await db.query(
          `INSERT INTO retention_requests(project_id,bill_id,restores,amount,document_id,revision,reason,requester,operation)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id`,
          [
            p,
            v.bill,
            v.restores ?? null,
            v.amount,
            v.document,
            v.revision,
            v.reason,
            user.id,
            v.operation,
          ],
        )
      ).rows[0];
      await audit(db, ac.company_id, p, user.id, "retention.requested", id, 1, {
        bill: v.bill,
        ...(v.restores && { restores: v.restores }),
      });
      return { id };
    });
  }
  @Post(":id/review") async review(
    @Req() req: IncomingMessage,
    @Param("p") p: string,
    @Param("id") raw: string,
    @Body() body: unknown,
  ) {
    const user = await identity(req),
      v = decision.parse(body),
      id = z.uuid().parse(raw);
    return transaction(async (db) => {
      const ac = await projectCapability(db, p, user.id, "commercial");
      await db.query(
        "SELECT pg_advisory_xact_lock(hashtextextended($1::uuid::text,5))",
        [p],
      );
      const row = (
        await db.query(
          "SELECT requester,bill_id bill,restores,amount,document_id document,revision FROM retention_requests WHERE project_id=$1 AND id=$2",
          [p, id],
        )
      ).rows[0];
      if (!row) throw new NotFoundException("Retention request unavailable.");
      if (row.requester === user.id)
        throw new ForbiddenException(
          "A different project manager must review this request.",
        );
      const previous = (
        await db.query(
          "SELECT reviewer,decision,reason FROM retention_reviews WHERE request_id=$1",
          [id],
        )
      ).rows[0];
      if (previous) {
        if (
          previous.reviewer !== user.id ||
          previous.decision !== v.decision ||
          previous.reason !== v.reason
        )
          throw new ConflictException("Another decision is already recorded.");
      } else {
        if (v.decision === "approved") await eligible(db, p, row);
        await db.query(
          "INSERT INTO retention_reviews(project_id,request_id,requester,reviewer,decision,reason) VALUES($1,$2,$3,$4,$5,$6)",
          [p, id, row.requester, user.id, v.decision, v.reason],
        );
        await audit(
          db,
          ac.company_id,
          p,
          user.id,
          "retention." + v.decision,
          id,
          1,
          { bill: row.bill },
        );
      }
      return { id, status: v.decision };
    });
  }

  @Post("payouts")
  async recordPayout(
    @Req() req: IncomingMessage,
    @Param("p") p: string,
    @Body() raw: unknown,
  ) {
    const user = await identity(req);
    const v = payoutSubmission.parse(raw);
    return transaction(async (db) => {
      const ac = await projectCapability(db, p, user.id, "commercial");
      await lockRetentionPayouts(db, p);
      const op = await qualityOperation(
        db,
        "retention_payouts",
        p,
        user.id,
        v.operation,
        v,
      );
      if (op.existing) return op.existing;

      const bal = (
        await db.query(
          "SELECT currency, payable_released_balance FROM contractor_retention_balances WHERE project_id=$1 AND bill_id=$2",
          [p, v.bill],
        )
      ).rows[0];
      if (!bal) {
        throw new ConflictException(
          "Select a bill with approved retention release balance.",
        );
      }
      const nextTranche = (
        await db.query(
          "SELECT coalesce(max(tranche_number),0) + 1 AS next FROM retention_payouts WHERE project_id=$1 AND bill_id=$2",
          [p, v.bill],
        )
      ).rows[0].next;

      const {
        rows: [saved],
      } = await db.query(
        `INSERT INTO retention_payouts(
          project_id, bill_id, tranche_number, paid_on, due_date,
          payment_mode, instrument_reference, currency, amount, account_note,
          document_id, document_revision, actor, operation, fingerprint
        ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)
        RETURNING id`,
        [
          p,
          v.bill,
          nextTranche,
          v.paidOn,
          v.dueDate ?? null,
          v.paymentMode,
          v.instrumentReference,
          bal.currency,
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
        "retention.payout.recorded",
        saved.id,
        1,
        { bill: v.bill, reference: v.instrumentReference, amount: v.amount },
      );
      return saved;
    });
  }

  @Post("payouts/:id/events")
  async decidePayout(
    @Req() req: IncomingMessage,
    @Param("p") p: string,
    @Param("id") rawId: string,
    @Body() raw: unknown,
  ) {
    const user = await identity(req);
    const id = z.uuid().parse(rawId);
    const v = payoutDecision.parse(raw);
    return transaction(async (db) => {
      const ac = await projectCapability(db, p, user.id, "commercial");
      await lockRetentionPayouts(db, p);
      const op = await qualityOperation(
        db,
        "retention_payout_events",
        p,
        user.id,
        v.operation,
        [id, v.expectedVersion, v.action, v.settledOn ?? null, v.reason],
      );
      if (op.existing) return op.existing;

      const pay = (
        await db.query(
          "SELECT id, bill_id, version, status, actor, last_actor FROM retention_payout_register WHERE project_id=$1 AND id=$2",
          [p, id],
        )
      ).rows[0];
      if (!pay) throw new NotFoundException("Retention payout unavailable.");
      if (pay.version !== v.expectedVersion) {
        throw new ConflictException(
          "Refresh retention payouts before deciding.",
        );
      }
      if (
        (v.action === "clear" || v.action === "return") &&
        pay.actor === user.id
      ) {
        throw new ForbiddenException(
          "A different project manager must clear or return this retention payout.",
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
        `INSERT INTO retention_payout_events(project_id, payout_id, version, action, settled_on, reason, actor, operation, fingerprint)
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
        "retention.payout." + v.action,
        id,
        nextVersion,
        { bill: pay.bill_id },
      );
      return { id: saved.id, version: nextVersion };
    });
  }
}
