import { Body, Controller, Get, Param, Post, Req } from "@nestjs/common";
import type { IncomingMessage } from "node:http";
import { z } from "zod";
import { audit, identity, projectCapability, transaction } from "./access.ts";
import { qualityOperation } from "./quality-operation.ts";
import { boqItem } from "./boq-import.ts";
import { budgetCommitments } from "./budget-commitments.ts";
import { budgetVariance } from "./budget-variance.ts";
const currency = z.enum(["INR", "AED", "USD", "GBP", "EUR"]);
const money = z.string().regex(/^[0-9]{1,24}(\.[0-9]{1,2})?$/);
const version = z.int().min(0).max(2147483646);
const reason = z.string().trim().min(1).max(800);
const limit = z.strictObject({
  operation: z.uuid(),
  reviewer: z.string().min(1).max(128),
  currency,
  ceiling: z.string().regex(/^[0-9]{1,30}(\.[0-9]{1,2})?$/),
  expectedRevision: version,
  reason,
});
const proposal = z.strictObject({
  operation: z.uuid(),
  currency,
  expectedRevision: version,
  basis: z.string().trim().min(1).max(1600),
  lines: z
    .array(
      z.strictObject({
        code: boqItem.shape.code,
        revision: z.int().positive(),
        amount: money,
      }),
    )
    .min(1)
    .max(500),
});
const review = z.strictObject({
  operation: z.uuid(),
  decision: z.enum(["approved", "returned"]),
  reason,
});

@Controller("v1/projects/:p/budgets")
export class ProjectBudgetsController {
  @Get() async register(@Req() req: IncomingMessage, @Param("p") p: string) {
    const user = await identity(req);
    return transaction(async (db) => {
      await db.query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ");
      const access = await projectCapability(db, p, user.id, "commercial");
      const proposals = (
        await db.query(
          `SELECT b.id,b.revision,b.currency,b.basis,b.total::text,b.actor,b.recorded_at,u.name AS preparer,
     (SELECT jsonb_agg(jsonb_build_object('code',c.code,'revision',c.revision,'name',c.name,'amount',((line->>'amount')::numeric(32,2))::text) ORDER BY ord)
       FROM jsonb_array_elements(b.lines) WITH ORDINALITY x(line,ord)
       JOIN cost_code_revisions c ON c.project_id=b.project_id AND c.code=line->>'code' AND c.revision=(line->>'revision')::int) AS lines,
     coalesce(r.decision,'submitted') AS status,r.reason,r.recorded_at AS decided_at,reviewer.name AS reviewer,
     a.revision AS limit_revision,a.ceiling::text AS approved_ceiling,prior.revision AS previous_approved_revision,
     (b.total-prior.total)::numeric(32,2)::text AS change_from_approved
     FROM project_budget_proposals b JOIN "user" u ON u.id=b.actor LEFT JOIN project_budget_reviews r ON r.proposal_id=b.id
     LEFT JOIN "user" reviewer ON reviewer.id=r.actor LEFT JOIN budget_review_limits a ON a.id=r.limit_id
     LEFT JOIN LATERAL(SELECT old.revision,old.total FROM project_budget_proposals old JOIN project_budget_reviews decision
       ON decision.proposal_id=old.id AND decision.decision='approved' WHERE old.project_id=b.project_id AND old.revision<b.revision
       AND old.currency=b.currency ORDER BY old.revision DESC LIMIT 1) prior ON true
     WHERE b.project_id=$1 ORDER BY b.revision DESC`,
          [p],
        )
      ).rows;
      const managers = (
        await db.query(
          "SELECT u.id,u.name FROM members m JOIN \"user\" u ON u.id=m.user_id WHERE m.project_id=$1 AND m.role IN ('manager','commercial_manager') AND m.revoked_at IS NULL ORDER BY u.name,u.id",
          [p],
        )
      ).rows;
      const codes = (
        await db.query(
          `SELECT code,name,revision FROM (SELECT DISTINCT ON(code) * FROM cost_code_revisions WHERE project_id=$1 ORDER BY code,revision DESC) c WHERE active ORDER BY code`,
          [p],
        )
      ).rows;
      const limits = (
        await db.query(
          `SELECT a.reviewer,a.currency,a.revision,a.ceiling::text,a.reason,a.recorded_at,u.name AS reviewer_name,author.name AS author
      FROM budget_review_limits a JOIN "user" u ON u.id=a.reviewer JOIN "user" author ON author.id=a.actor
      WHERE a.project_id=$1 ORDER BY a.reviewer,a.currency,a.revision DESC`,
          [p],
        )
      ).rows;
      return {
        viewer: user.id,
        owner: access.owner_id === user.id,
        commitments: await budgetCommitments(db, p),
        variance: await budgetVariance(db, p),
        proposals,
        managers,
        codes,
        limits,
      };
    });
  }
  @Post("limits") async authority(
    @Req() req: IncomingMessage,
    @Param("p") p: string,
    @Body() raw: unknown,
  ) {
    const u = await identity(req),
      v = limit.parse(raw);
    return transaction(async (db) => {
      const ac = await projectCapability(db, p, u.id, "commercial");
      const op = await qualityOperation(
        db,
        "budget_review_limits",
        p,
        u.id,
        v.operation,
        v,
      );
      if (op.existing) return op.existing;
      const row = (
        await db.query(
          `INSERT INTO budget_review_limits(project_id,reviewer,currency,revision,ceiling,reason,actor,operation,fingerprint)
    VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id`,
          [
            p,
            v.reviewer,
            v.currency,
            v.expectedRevision + 1,
            v.ceiling,
            v.reason,
            u.id,
            v.operation,
            op.fingerprint,
          ],
        )
      ).rows[0];
      await audit(
        db,
        ac.company_id,
        p,
        u.id,
        "budget.authority.revised",
        row.id,
        v.expectedRevision + 1,
      );
      return row;
    });
  }
  @Post() async submit(
    @Req() req: IncomingMessage,
    @Param("p") p: string,
    @Body() raw: unknown,
  ) {
    const u = await identity(req),
      v = proposal.parse(raw);
    return transaction(async (db) => {
      const ac = await projectCapability(db, p, u.id, "commercial");
      const op = await qualityOperation(
        db,
        "project_budget_proposals",
        p,
        u.id,
        v.operation,
        v,
      );
      if (op.existing) return op.existing;
      const row = (
        await db.query(
          `INSERT INTO project_budget_proposals(project_id,revision,currency,basis,lines,actor,operation,fingerprint)
    VALUES($1,$2,$3,$4,$5::jsonb,$6,$7,$8) RETURNING id`,
          [
            p,
            v.expectedRevision + 1,
            v.currency,
            v.basis,
            JSON.stringify(v.lines),
            u.id,
            v.operation,
            op.fingerprint,
          ],
        )
      ).rows[0];
      await audit(
        db,
        ac.company_id,
        p,
        u.id,
        "budget.submitted",
        row.id,
        v.expectedRevision + 1,
      );
      return row;
    });
  }
  @Post(":id/review") async decide(
    @Req() req: IncomingMessage,
    @Param("p") p: string,
    @Param("id") id: string,
    @Body() raw: unknown,
  ) {
    const u = await identity(req),
      v = review.parse(raw);
    z.uuid().parse(id);
    return transaction(async (db) => {
      const ac = await projectCapability(db, p, u.id, "commercial");
      const op = await qualityOperation(
        db,
        "project_budget_reviews",
        p,
        u.id,
        v.operation,
        [id, v],
      );
      if (op.existing) return op.existing;
      const row = (
        await db.query(
          `INSERT INTO project_budget_reviews(project_id,proposal_id,decision,reason,actor,operation,fingerprint)
    VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING id`,
          [p, id, v.decision, v.reason, u.id, v.operation, op.fingerprint],
        )
      ).rows[0];
      await audit(db, ac.company_id, p, u.id, "budget." + v.decision, id);
      return row;
    });
  }
}
