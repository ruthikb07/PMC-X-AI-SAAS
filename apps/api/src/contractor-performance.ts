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
import { audit, identity, projectAccess, transaction } from "./access.ts";
import { qualityOperation } from "./quality-operation.ts";

const commentText = z.string().trim().min(1).max(1600);
const version = z.int().min(0).max(2147483646);

const reviewSubmission = z
  .strictObject({
    operation: z.uuid(),
    contractor: z.uuid(),
    contractorRevision: z.int().positive(),
    periodFrom: z.iso.date(),
    periodTo: z.iso.date(),
    summary: commentText,
    document: z.uuid(),
    documentRevision: z.int().positive(),
  })
  .refine(
    (v) => v.periodTo >= v.periodFrom,
    "Period end date must follow or equal period start date.",
  );

const reviewEvent = z.strictObject({
  operation: z.uuid(),
  expectedVersion: version,
  action: z.enum(["approve", "return"]),
  reason: commentText,
});

async function lockPerformance(db: PoolClient, p: string) {
  await db.query(
    "SELECT pg_advisory_xact_lock(hashtextextended($1::uuid::text,7))",
    [p],
  );
  await db.query(
    "SELECT pg_advisory_xact_lock(hashtextextended($1::uuid::text,85))",
    [p],
  );
}

@Controller("v1/projects/:p/contractor-performance")
export class ContractorPerformanceController {
  @Get()
  @Header("Cache-Control", "private, no-store")
  async register(@Req() req: IncomingMessage, @Param("p") p: string) {
    const user = await identity(req);
    return transaction(async (db) => {
      await db.query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ");
      await projectAccess(db, p, user.id, true);

      const documents = (
        await db.query(
          `SELECT d.id, d.name, max(r.revision) AS revision
          FROM documents d JOIN document_revisions r ON (r.project_id,r.document_id)=(d.project_id,d.id)
          WHERE d.project_id=$1 GROUP BY d.id ORDER BY d.name, d.id`,
          [p],
        )
      ).rows;

      const contractors = (
        await db.query(
          `SELECT contractor_id AS "contractorId", code, revision, name, trade, active,
            issued_orders_count AS "issuedOrdersCount",
            original_order_value::text AS "originalOrderValue",
            effective_order_value::text AS "effectiveOrderValue",
            approved_variations_count AS "approvedVariationsCount",
            returned_variations_count AS "returnedVariationsCount",
            net_variation_delta::text AS "netVariationDelta",
            accepted_bills_count AS "acceptedBillsCount",
            returned_bills_count AS "returnedBillsCount",
            reversed_bills_count AS "reversedBillsCount",
            effective_billed_gross::text AS "effectiveBilledGross",
            certified_ipcs_count AS "certifiedIpcsCount",
            certified_net_payable::text AS "certifiedNetPayable",
            cleared_paid::text AS "clearedPaid",
            tasks_total AS "tasksTotal",
            tasks_overdue AS "tasksOverdue",
            planned_qty::text AS "plannedQty",
            approved_qty::text AS "approvedQty",
            inspections_total AS "inspectionsTotal",
            inspections_recorded AS "inspectionsRecorded",
            inspections_returned AS "inspectionsReturned",
            defects_total AS "defectsTotal",
            ncr_total AS "ncrTotal",
            ncr_open AS "ncrOpen",
            safety_observations_count AS "safetyObservationsCount",
            safety_incidents_count AS "safetyIncidentsCount",
            schedule_score::text AS "scheduleScore",
            quality_score::text AS "qualityScore",
            commercial_score::text AS "commercialScore",
            composite_score::text AS "compositeScore"
          FROM contractor_performance_metrics
          WHERE project_id=$1
          ORDER BY name, code`,
          [p],
        )
      ).rows;

      const reviews = (
        await db.query(
          `SELECT r.id, r.contractor_id AS "contractorId", cr.name AS "contractorName",
            r.contractor_revision AS "contractorRevision",
            r.period_from::text AS "periodFrom", r.period_to::text AS "periodTo",
            r.schedule_score::text AS "scheduleScore",
            r.quality_score::text AS "qualityScore",
            r.commercial_score::text AS "commercialScore",
            r.composite_score::text AS "compositeScore",
            r.metrics_snapshot AS "metricsSnapshot",
            r.summary, r.document_id AS document, r.document_revision AS "documentRevision",
            d.name AS "documentName", r.actor, u.name AS preparer,
            r.submitted_at::text AS "submittedAt", r.version, r.last_actor AS "lastActor",
            r.status, r.review_reason AS "reviewReason", r.reviewed_at::text AS "reviewedAt",
            rev.name AS reviewer
          FROM contractor_performance_review_register r
          JOIN contractor_revisions cr ON (cr.project_id,cr.contractor_id,cr.revision)=(r.project_id,r.contractor_id,r.contractor_revision)
          JOIN documents d ON (d.project_id,d.id)=(r.project_id,r.document_id)
          JOIN "user" u ON u.id=r.actor
          LEFT JOIN "user" rev ON rev.id=r.last_actor
          WHERE r.project_id=$1
          ORDER BY r.submitted_at DESC, r.id`,
          [p],
        )
      ).rows;

      return {
        viewer: user.id,
        formula:
          "Composite = 40% Schedule on-time ratio + 35% Quality & safety inspection/NCR/incident score + 25% Commercial first-pass RA bill acceptance score (all derived from persisted project tables).",
        documents,
        contractors,
        reviews,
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
    const v = reviewSubmission.parse(raw);
    return transaction(async (db) => {
      const ac = await projectAccess(db, p, user.id, true);
      await lockPerformance(db, p);
      const op = await qualityOperation(
        db,
        "contractor_performance_reviews",
        p,
        user.id,
        v.operation,
        v,
      );
      if (op.existing) return op.existing;

      const metrics = (
        await db.query(
          "SELECT revision, schedule_score, quality_score, commercial_score, composite_score, to_jsonb(contractor_performance_metrics) AS snap FROM contractor_performance_metrics WHERE project_id=$1 AND contractor_id=$2",
          [p, v.contractor],
        )
      ).rows[0];
      if (!metrics || metrics.revision !== v.contractorRevision) {
        throw new ConflictException(
          "Select the current project contractor profile.",
        );
      }

      const {
        rows: [saved],
      } = await db.query(
        `INSERT INTO contractor_performance_reviews(
          project_id, contractor_id, contractor_revision, period_from, period_to,
          schedule_score, quality_score, commercial_score, composite_score, metrics_snapshot,
          summary, document_id, document_revision, actor, operation, fingerprint
        ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16)
        RETURNING id`,
        [
          p,
          v.contractor,
          v.contractorRevision,
          v.periodFrom,
          v.periodTo,
          metrics.schedule_score,
          metrics.quality_score,
          metrics.commercial_score,
          metrics.composite_score,
          JSON.stringify(metrics.snap),
          v.summary,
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
        "contractor.performance.submitted",
        saved.id,
        1,
        {
          contractor: v.contractor,
          compositeScore: String(metrics.composite_score),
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
    const v = reviewEvent.parse(raw);
    return transaction(async (db) => {
      const ac = await projectAccess(db, p, user.id, true);
      await lockPerformance(db, p);
      const op = await qualityOperation(
        db,
        "contractor_performance_review_events",
        p,
        user.id,
        v.operation,
        [id, v.expectedVersion, v.action, v.reason],
      );
      if (op.existing) return op.existing;

      const rev = (
        await db.query(
          "SELECT id, contractor_id, version, status, actor FROM contractor_performance_review_register WHERE project_id=$1 AND id=$2",
          [p, id],
        )
      ).rows[0];
      if (!rev) {
        throw new NotFoundException(
          "Contractor performance review unavailable.",
        );
      }
      if (rev.status !== "submitted" || rev.version !== v.expectedVersion) {
        throw new ConflictException(
          "This contractor performance review has already been decided.",
        );
      }
      if (rev.actor === user.id) {
        throw new ForbiddenException(
          "A different project manager must approve or return this contractor review.",
        );
      }

      const nextVersion = rev.version + 1;
      const {
        rows: [saved],
      } = await db.query(
        `INSERT INTO contractor_performance_review_events(project_id, review_id, version, action, reason, actor, operation, fingerprint)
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
        "contractor.performance." + v.action,
        id,
        nextVersion,
        { contractor: rev.contractor_id },
      );
      return { id: saved.id, version: nextVersion };
    });
  }
}
