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

const money = z.string().regex(/^\d{1,30}(\.\d{1,2})?$/);
const signedMoney = z.string().regex(/^[+-]?\d{1,30}(\.\d{1,2})?$/);
const reasonText = z.string().trim().min(1).max(1600);
const version = z.int().min(0).max(2147483646);

const submission = z.strictObject({
  operation: z.uuid(),
  order: z.uuid(),
  reference: z.string().trim().min(1).max(64).toUpperCase(),
  closeoutOn: z.iso.date(),
  finalRetentionRelease: money.default("0"),
  liquidatedDamages: money.default("0"),
  otherAdjustments: signedMoney.default("0"),
  document: z.uuid(),
  documentRevision: z.int().positive(),
  note: reasonText,
});

const eventInput = z.strictObject({
  operation: z.uuid(),
  expectedVersion: version,
  action: z.enum(["certify", "return", "request_void", "void", "decline_void"]),
  reason: reasonText,
});

async function lockFinalAccounts(db: PoolClient, p: string) {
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

@Controller("v1/projects/:p/final-accounts")
export class ContractorFinalAccountsController {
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

      const eligibleOrders = (
        await db.query(
          `SELECT o.id AS "orderId", o.reference AS "orderReference",
            cr.name AS contractor, bo.currency,
            (SELECT coalesce(sum(amount),0)::numeric(32,2)::text FROM effective_work_order_lines WHERE project_id=o.project_id AND order_id=o.id) AS "effectiveOrderValue",
            (SELECT coalesce(sum(b.current_gross),0)::numeric(32,2)::text
              FROM contractor_bills b JOIN effective_contractor_bill_reviews ev ON (ev.project_id,ev.bill_id)=(b.project_id,b.id)
              WHERE b.project_id=o.project_id AND b.order_id=o.id) AS "acceptedBillsGross",
            (SELECT coalesce(sum(net_payable),0)::numeric(32,2)::text
              FROM payment_certificate_register WHERE project_id=o.project_id AND order_id=o.id AND status IN ('certified','void_requested')) AS "certifiedIpcNet",
            (SELECT coalesce(sum(cleared_paid),0)::numeric(32,2)::text
              FROM certified_payment_balances WHERE project_id=o.project_id AND order_id=o.id) AS "clearedIpcPaid",
            (SELECT coalesce(sum(retained),0)::numeric(32,2)::text
              FROM contractor_retention_balances WHERE project_id=o.project_id AND order_id=o.id) AS "retentionHeld",
            (SELECT coalesce(sum(approved_released),0)::numeric(32,2)::text
              FROM contractor_retention_balances WHERE project_id=o.project_id AND order_id=o.id) AS "retentionReleased",
            (SELECT count(*)::int FROM contractor_bills b LEFT JOIN contractor_bill_reviews r ON (r.project_id,r.bill_id)=(b.project_id,b.id)
              WHERE b.project_id=o.project_id AND b.order_id=o.id AND r.bill_id IS NULL) AS "pendingBills",
            (SELECT count(*)::int FROM contractor_variations v LEFT JOIN contractor_variation_reviews r ON (r.project_id,r.variation_id)=(v.project_id,v.id)
              WHERE v.project_id=o.project_id AND v.order_id=o.id AND r.variation_id IS NULL) AS "pendingVariations",
            (SELECT count(*)::int FROM payment_certificate_register pc WHERE pc.project_id=o.project_id AND pc.order_id=o.id AND pc.status='submitted') AS "pendingCertificates",
            EXISTS (
              SELECT 1 FROM contractor_final_account_register f
              WHERE f.project_id=o.project_id AND f.order_id=o.id AND f.status NOT IN ('returned','voided')
            ) AS "hasActiveFinalAccount"
          FROM work_orders o
          JOIN work_order_decisions wd ON (wd.project_id,wd.order_id)=(o.project_id,o.id) AND wd.decision='issued'
          JOIN contractor_revisions cr ON (cr.project_id,cr.contractor_id,cr.revision)=(o.project_id,o.contractor_id,o.contractor_revision)
          JOIN boq_versions bo ON (bo.project_id,bo.revision)=(o.project_id,o.boq_revision)
          WHERE o.project_id=$1
          ORDER BY o.reference`,
          [p],
        )
      ).rows;

      const accounts = (
        await db.query(
          `SELECT f.id, f.order_id AS "orderId", o.reference AS "orderReference",
            cr.name AS contractor, f.reference, f.closeout_on::text AS "closeoutOn",
            f.currency, f.effective_order_value::text AS "effectiveOrderValue",
            f.accepted_bills_gross::text AS "acceptedBillsGross",
            f.certified_ipc_net::text AS "certifiedIpcNet",
            f.cleared_ipc_paid::text AS "clearedIpcPaid",
            f.retention_held::text AS "retentionHeld",
            f.retention_released::text AS "retentionReleased",
            f.final_retention_release::text AS "finalRetentionRelease",
            f.liquidated_damages::text AS "liquidatedDamages",
            f.other_adjustments::text AS "otherAdjustments",
            f.final_net_payable::text AS "finalNetPayable",
            f.document_id AS document, f.document_revision AS "documentRevision",
            d.name AS "documentName", f.note, f.actor, u.name AS preparer,
            f.submitted_at::text AS "submittedAt", f.version, f.last_actor AS "lastActor",
            f.status, cert.name AS "certifierName", f.certified_at::text AS "certifiedAt",
            coalesce((
              SELECT jsonb_agg(jsonb_build_object(
                'version', e.version, 'action', e.action, 'reason', e.reason,
                'actor', e.actor, 'name', eu.name, 'at', e.recorded_at
              ) ORDER BY e.version)
              FROM contractor_final_account_events e JOIN "user" eu ON eu.id=e.actor
              WHERE (e.project_id,e.account_id)=(f.project_id,f.id)
            ),'[]'::jsonb) AS events
          FROM contractor_final_account_register f
          JOIN work_orders o ON (o.project_id,o.id)=(f.project_id,f.order_id)
          JOIN contractor_revisions cr ON (cr.project_id,cr.contractor_id,cr.revision)=(o.project_id,o.contractor_id,o.contractor_revision)
          JOIN documents d ON (d.project_id,d.id)=(f.project_id,f.document_id)
          JOIN "user" u ON u.id=f.actor
          LEFT JOIN "user" cert ON cert.id=f.certified_by
          WHERE f.project_id=$1
          ORDER BY f.submitted_at DESC, f.id`,
          [p],
        )
      ).rows;

      return { viewer: user.id, documents, eligibleOrders, accounts };
    });
  }

  @Post()
  async submit(
    @Req() req: IncomingMessage,
    @Param("p") p: string,
    @Body() raw: unknown,
  ) {
    const user = await identity(req);
    const v = submission.parse(raw);
    return transaction(async (db) => {
      const ac = await projectCapability(db, p, user.id, "commercial");
      await lockFinalAccounts(db, p);
      const op = await qualityOperation(
        db,
        "contractor_final_accounts",
        p,
        user.id,
        v.operation,
        v,
      );
      if (op.existing) return op.existing;

      const dup = await db.query(
        "SELECT 1 FROM contractor_final_accounts WHERE project_id=$1 AND upper(trim(reference))=upper(trim($2))",
        [p, v.reference],
      );
      if (dup.rowCount) {
        throw new ConflictException(
          "This final account reference is already recorded.",
        );
      }

      const calc = (
        await db.query(
          `SELECT bo.currency,
            coalesce((SELECT sum(amount) FROM effective_work_order_lines WHERE project_id=o.project_id AND order_id=o.id),0)::numeric(32,2) AS effective_order_value,
            coalesce((SELECT sum(b.current_gross) FROM contractor_bills b JOIN effective_contractor_bill_reviews ev ON (ev.project_id,ev.bill_id)=(b.project_id,b.id)
              WHERE b.project_id=o.project_id AND b.order_id=o.id),0)::numeric(32,2) AS accepted_bills_gross,
            coalesce((SELECT sum(net_payable) FROM payment_certificate_register WHERE project_id=o.project_id AND order_id=o.id AND status IN ('certified','void_requested')),0)::numeric(32,2) AS certified_ipc_net,
            coalesce((SELECT sum(cleared_paid) FROM certified_payment_balances WHERE project_id=o.project_id AND order_id=o.id),0)::numeric(32,2) AS cleared_ipc_paid,
            coalesce((SELECT sum(retained) FROM contractor_retention_balances WHERE project_id=o.project_id AND order_id=o.id),0)::numeric(32,2) AS retention_held,
            coalesce((SELECT sum(approved_released) FROM contractor_retention_balances WHERE project_id=o.project_id AND order_id=o.id),0)::numeric(32,2) AS retention_released
          FROM work_orders o
          JOIN work_order_decisions wd ON (wd.project_id,wd.order_id)=(o.project_id,o.id) AND wd.decision='issued'
          JOIN boq_versions bo ON (bo.project_id,bo.revision)=(o.project_id,o.boq_revision)
          WHERE o.project_id=$1 AND o.id=$2`,
          [p, v.order],
        )
      ).rows[0];
      if (!calc) {
        throw new ConflictException(
          "Select an issued work order for final account settlement.",
        );
      }

      const {
        rows: [totals],
      } = await db.query(
        `SELECT ($1::numeric - $2::numeric + $3::numeric + $4::numeric - $5::numeric)::numeric(32,2)::text AS net`,
        [
          calc.certified_ipc_net,
          calc.cleared_ipc_paid,
          v.finalRetentionRelease,
          v.otherAdjustments,
          v.liquidatedDamages,
        ],
      );

      const {
        rows: [saved],
      } = await db.query(
        `INSERT INTO contractor_final_accounts(
          project_id, order_id, reference, closeout_on, currency,
          effective_order_value, accepted_bills_gross, certified_ipc_net, cleared_ipc_paid,
          retention_held, retention_released, final_retention_release,
          liquidated_damages, other_adjustments, final_net_payable,
          document_id, document_revision, note, actor, operation, fingerprint
        ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21)
        RETURNING id`,
        [
          p,
          v.order,
          v.reference,
          v.closeoutOn,
          calc.currency,
          calc.effective_order_value,
          calc.accepted_bills_gross,
          calc.certified_ipc_net,
          calc.cleared_ipc_paid,
          calc.retention_held,
          calc.retention_released,
          v.finalRetentionRelease,
          v.liquidatedDamages,
          v.otherAdjustments,
          totals.net,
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
        "final-account.submitted",
        saved.id,
        1,
        { order: v.order, reference: v.reference },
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
    const v = eventInput.parse(raw);
    return transaction(async (db) => {
      const ac = await projectCapability(db, p, user.id, "commercial");
      await lockFinalAccounts(db, p);
      const op = await qualityOperation(
        db,
        "contractor_final_account_events",
        p,
        user.id,
        v.operation,
        [id, v.expectedVersion, v.action, v.reason],
      );
      if (op.existing) return op.existing;

      const acc = (
        await db.query(
          "SELECT id, reference, version, status, actor, last_actor FROM contractor_final_account_register WHERE project_id=$1 AND id=$2",
          [p, id],
        )
      ).rows[0];
      if (!acc) {
        throw new NotFoundException("Contractor final account unavailable.");
      }
      if (acc.version !== v.expectedVersion) {
        throw new ConflictException(
          "Refresh the final account register before deciding.",
        );
      }
      if (
        (v.action === "certify" || v.action === "return") &&
        acc.actor === user.id
      ) {
        throw new ForbiddenException(
          "A different project manager must certify or return this final account.",
        );
      }
      if (
        (v.action === "void" || v.action === "decline_void") &&
        acc.last_actor === user.id
      ) {
        throw new ForbiddenException(
          "A different project manager must decide this void request.",
        );
      }

      const nextVersion = acc.version + 1;
      const {
        rows: [saved],
      } = await db.query(
        `INSERT INTO contractor_final_account_events(project_id, account_id, version, action, reason, actor, operation, fingerprint)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id`,
        [
          p,
          id,
          nextVersion,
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
        "final-account." + v.action,
        id,
        nextVersion,
        { reference: acc.reference },
      );
      return { id: saved.id, version: nextVersion };
    });
  }
}
