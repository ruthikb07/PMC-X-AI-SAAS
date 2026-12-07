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
import { audit, identity, projectAccess, transaction } from "./access.ts";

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
      await projectAccess(db, p, user.id, true);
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
      return { bills, documents, entries };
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
      const ac = await projectAccess(db, p, user.id, true);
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
      const ac = await projectAccess(db, p, user.id, true);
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
}
