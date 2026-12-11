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
import { createHash, randomUUID } from "node:crypto";
import type { IncomingMessage } from "node:http";
import type { PoolClient } from "pg";
import { z } from "zod";
import { audit, identity, projectCapability, transaction } from "./access.ts";
const currency = z.enum(["AED", "EUR", "GBP", "INR", "USD"]);
const reason = z.string().trim().min(1).max(1500);
const moneyRegex = /^\d{1,22}(\.\d{1,2})?$/;
const limit = z.strictObject({
  operation: z.uuid(),
  expectedRevision: z.number().int().min(0).max(2147483646),
  currency,
  ceiling: z.string().regex(moneyRegex),
  reason,
});
const policySchema = z
  .strictObject({
    operation: z.uuid(),
    expectedRevision: z.number().int().min(0).max(2147483646),
    currency,
    singleStepCeiling: z.string().regex(moneyRegex),
    escalatedCeiling: z.string().regex(moneyRegex),
    requireTwoStepAlways: z.boolean().default(false),
    step2OwnerOnly: z.boolean().default(false),
    reason,
  })
  .refine(
    (v) => toCents(v.escalatedCeiling) >= toCents(v.singleStepCeiling),
    "Escalated ceiling must be at least the standard single-step ceiling.",
  );
const draft = z.strictObject({
  operation: z.uuid(),
  replaces: z.uuid().optional(),
  offer: z.uuid(),
  deliveryOn: z.iso.date(),
  destination: z.string().trim().min(1).max(1000),
  basis: reason,
});
const review = z.strictObject({
  decision: z.enum(["step1_approved", "issued", "returned"]),
  reason,
});
function toCents(value: string): bigint {
  const [whole, frac = ""] = value.trim().split(".");
  return BigInt(whole || "0") * 100n + BigInt((frac + "00").slice(0, 2));
}
const fingerprint = (v: unknown) =>
  createHash("sha256").update(JSON.stringify(v)).digest("hex");
const lock =
  "SELECT pg_advisory_xact_lock(hashtextextended($1::uuid::text,19))";
async function lockOffer(db: PoolClient, p: string, offer: string) {
  for (const seed of [14, 16, 18, 19, 85])
    await db.query(
      "SELECT pg_advisory_xact_lock(hashtextextended($1::uuid::text,$2))",
      [p, seed],
    );
  // Document issuance locks this same row before adding a source revision.
  await db.query(
    "SELECT d.id FROM documents d JOIN supplier_offers o ON o.document_id=d.id WHERE o.project_id=$1 AND o.id=$2 FOR SHARE OF d",
    [p, offer],
  );
}
const summaries = `SELECT o.id,o.number,o.revision,o.replaces,
  exists(SELECT 1 FROM purchase_orders rep WHERE rep.replaces=o.id) replaced,
  o.delivery_on::text,o.destination,o.basis,o.author=$2 own,u.name author,o.submitted_at,
  coalesce(d.decision, CASE WHEN s1.id IS NOT NULL THEN 'step1_approved' ELSE 'submitted' END) status,
  d.reason,d.reviewed_at,r.name reviewer,a.revision limit_revision,a.ceiling::text approval_ceiling,
  s1.actor IS NOT NULL step1_done, s1.actor=$2 step1_own, s1u.name step1_reviewer, s1.reason step1_reason, s1.recorded_at step1_at,
  pol.revision policy_revision, pol.single_step_ceiling::text single_step_ceiling, pol.escalated_ceiling::text escalated_ceiling,
  pol.require_two_step_always, pol.step2_owner_only,
  CASE
    WHEN pol.id IS NOT NULL THEN (pol.require_two_step_always OR t.total > pol.single_step_ceiling OR pol.single_step_ceiling <= 0)
    ELSE false
  END requires_two_step,
  t.document_id,t.document_revision,t.required_by::text,t.offer,t.rfq_number,t.demand_number,t.supplier,t.supplier_code,t.contact_email,t.reference,t.revision offer_revision,t.currency,t.valid_until::text,t.terms,t.package,
  t.goods::text,t.freight::text,t.tax::text,t.total::text,t.lines,
  aw.basis award_basis, awu.name award_by
  FROM purchase_orders o JOIN purchase_offer_terms t ON t.offer=o.offer_id
  JOIN "user" u ON u.id=o.author LEFT JOIN purchase_order_decisions d ON d.order_id=o.id LEFT JOIN "user" r ON r.id=d.reviewer
  LEFT JOIN purchase_approval_limits a ON a.id=d.limit_id
  LEFT JOIN purchase_order_approval_events s1 ON s1.order_id=o.id AND s1.event_type='step1_approved'
  LEFT JOIN "user" s1u ON s1u.id=s1.actor
  LEFT JOIN LATERAL (
    SELECT p.* FROM purchase_approval_limits l
    JOIN purchase_policy_limit_links k ON (k.project_id,k.limit_id)=(l.project_id,l.id)
    JOIN purchase_approval_policies p ON (p.project_id,p.id)=(k.project_id,k.policy_id)
    WHERE l.project_id=o.project_id AND l.currency=t.currency
      AND l.id = (SELECT l2.id FROM purchase_approval_limits l2 WHERE l2.project_id=o.project_id AND l2.currency=t.currency ORDER BY l2.revision DESC LIMIT 1)
  ) pol ON true
  LEFT JOIN LATERAL (
    SELECT sw.basis, sw.actor FROM supplier_offer_awards sw
    WHERE sw.project_id=o.project_id AND sw.offer_id=o.offer_id
    ORDER BY sw.revision DESC LIMIT 1
  ) aw ON true
  LEFT JOIN "user" awu ON awu.id=aw.actor
  WHERE o.project_id=$1 ORDER BY o.number DESC, o.revision DESC`;
@Controller("v1/projects/:p/purchase-orders")
export class PurchaseOrdersController {
  @Get() async register(@Req() req: IncomingMessage, @Param("p") p: string) {
    const user = await identity(req);
    return transaction(async (db) => {
      await db.query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ");
      const ac = await projectCapability(db, p, user.id, "procurement");
      const offers = (
        await db.query(
          `SELECT e.offer,e.rfq_number,e.demand_number,e.package,e.supplier,e.supplier_code,e.reference,e.revision,e.currency,e.total::text,e.required_by::text,e.document_id,e.document_revision,e.valid_until::text,e.lines,e.terms,
            aw.basis award_basis, aw.recorded_at award_at, awu.name award_by
          FROM eligible_purchase_offers e
          LEFT JOIN LATERAL (
            SELECT basis, actor, recorded_at FROM supplier_offer_awards
            WHERE project_id=e.project_id AND offer_id=e.offer ORDER BY revision DESC LIMIT 1
          ) aw ON true
          LEFT JOIN "user" awu ON awu.id=aw.actor
          WHERE e.project_id=$1 ORDER BY e.rfq_number,e.supplier_code`,
          [p],
        )
      ).rows;
      const limits = (
        await db.query(
          'SELECT l.currency,l.revision,l.ceiling::text,l.reason,l.recorded_at,u.name author FROM purchase_approval_limits l JOIN "user" u ON u.id=l.actor WHERE l.project_id=$1 ORDER BY l.currency,l.revision DESC',
          [p],
        )
      ).rows;
      const policies = (
        await db.query(
          `SELECT p.id,p.currency,p.revision,p.single_step_ceiling::text,p.escalated_ceiling::text,
            p.require_two_step_always,p.step2_owner_only,p.reason,p.recorded_at,u.name author
          FROM purchase_approval_policies p JOIN "user" u ON u.id=p.actor
          WHERE p.project_id=$1 ORDER BY p.currency,p.revision DESC`,
          [p],
        )
      ).rows;
      const orders = (await db.query(summaries, [p, user.id])).rows;
      const commitments = (
        await db.query(
          "SELECT t.currency,sum(t.total)::text amount FROM purchase_orders o JOIN purchase_order_decisions d ON d.order_id=o.id AND d.decision='issued' JOIN purchase_offer_terms t ON t.offer=o.offer_id WHERE o.project_id=$1 GROUP BY t.currency ORDER BY t.currency",
          [p],
        )
      ).rows;
      return {
        owner: ac.owner_id === user.id,
        offers,
        limits,
        policies,
        orders,
        commitments,
      };
    });
  }
  @Post("limits") async limits(
    @Req() req: IncomingMessage,
    @Param("p") p: string,
    @Body() body: unknown,
  ) {
    const user = await identity(req),
      { operation, ...v } = limit.parse(body),
      digest = fingerprint(v);
    return transaction(async (db) => {
      const ac = await projectCapability(db, p, user.id, "procurement");
      if (ac.owner_id !== user.id)
        throw new ForbiddenException(
          "Company owner required to set purchasing authority.",
        );
      await db.query(lock, [p]);
      await db.query(
        "SELECT pg_advisory_xact_lock(hashtextextended($1::uuid::text,85))",
        [p],
      );
      const prior = (
        await db.query(
          "SELECT id,revision,fingerprint FROM purchase_approval_limits WHERE project_id=$1 AND actor=$2 AND operation=$3",
          [p, user.id, operation],
        )
      ).rows[0];
      if (prior) {
        if (prior.fingerprint !== digest)
          throw new ConflictException(
            "Limit retry differs from the saved change.",
          );
        return { id: prior.id, revision: prior.revision };
      }
      const n = (
        await db.query(
          "SELECT coalesce(max(revision),0) revision FROM purchase_approval_limits WHERE project_id=$1 AND currency=$2",
          [p, v.currency],
        )
      ).rows[0].revision;
      if (n !== v.expectedRevision)
        throw new ConflictException(
          "The currency approval limit changed. Refresh before saving.",
        );
      const saved = (
        await db.query(
          "INSERT INTO purchase_approval_limits(project_id,currency,revision,ceiling,actor,reason,operation,fingerprint) VALUES($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id,revision",
          [
            p,
            v.currency,
            n + 1,
            v.ceiling,
            user.id,
            v.reason,
            operation,
            digest,
          ],
        )
      ).rows[0];
      await audit(
        db,
        ac.company_id,
        p,
        user.id,
        "purchase.limit.recorded",
        saved.id,
        saved.revision,
        { currency: v.currency },
      );
      return saved;
    });
  }
  @Post("policies") async setPolicy(
    @Req() req: IncomingMessage,
    @Param("p") p: string,
    @Body() body: unknown,
  ) {
    const user = await identity(req),
      { operation, ...v } = policySchema.parse(body),
      digest = fingerprint(v);
    return transaction(async (db) => {
      const ac = await projectCapability(db, p, user.id, "procurement");
      if (ac.owner_id !== user.id)
        throw new ForbiddenException(
          "Company owner required to set procurement approval policies.",
        );
      await db.query(lock, [p]);
      await db.query(
        "SELECT pg_advisory_xact_lock(hashtextextended($1::uuid::text,85))",
        [p],
      );
      const prior = (
        await db.query(
          "SELECT id,revision,fingerprint FROM purchase_approval_policies WHERE project_id=$1 AND actor=$2 AND operation=$3",
          [p, user.id, operation],
        )
      ).rows[0];
      if (prior) {
        if (prior.fingerprint !== digest)
          throw new ConflictException(
            "Policy retry differs from the saved change.",
          );
        return { id: prior.id, revision: prior.revision };
      }
      const n = (
        await db.query(
          "SELECT coalesce(max(revision),0) revision FROM purchase_approval_policies WHERE project_id=$1 AND currency=$2",
          [p, v.currency],
        )
      ).rows[0].revision;
      if (n !== v.expectedRevision)
        throw new ConflictException(
          "The currency approval policy changed. Refresh before saving.",
        );
      const saved = (
        await db.query(
          `INSERT INTO purchase_approval_policies(
            project_id,currency,revision,single_step_ceiling,escalated_ceiling,require_two_step_always,step2_owner_only,actor,reason,operation,fingerprint
          ) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING id,revision`,
          [
            p,
            v.currency,
            n + 1,
            v.singleStepCeiling,
            v.escalatedCeiling,
            v.requireTwoStepAlways,
            v.step2OwnerOnly,
            user.id,
            v.reason,
            operation,
            digest,
          ],
        )
      ).rows[0];
      const limitRev = (
        await db.query(
          "SELECT coalesce(max(revision),0) revision FROM purchase_approval_limits WHERE project_id=$1 AND currency=$2",
          [p, v.currency],
        )
      ).rows[0].revision;
      const limitOp = randomUUID();
      const linkedLimit = (
        await db.query(
          "INSERT INTO purchase_approval_limits(project_id,currency,revision,ceiling,actor,reason,operation,fingerprint) VALUES($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id",
          [
            p,
            v.currency,
            limitRev + 1,
            v.escalatedCeiling,
            user.id,
            v.reason,
            limitOp,
            digest,
          ],
        )
      ).rows[0];
      await db.query(
        "INSERT INTO purchase_policy_limit_links(policy_id,project_id,limit_id) VALUES($1,$2,$3)",
        [saved.id, p, linkedLimit.id],
      );
      await audit(
        db,
        ac.company_id,
        p,
        user.id,
        "purchase.policy.recorded",
        saved.id,
        saved.revision,
        { currency: v.currency },
      );
      return saved;
    });
  }
  @Post() async submit(
    @Req() req: IncomingMessage,
    @Param("p") p: string,
    @Body() body: unknown,
  ) {
    const user = await identity(req),
      { operation, ...v } = draft.parse(body),
      digest = fingerprint(v);
    return transaction(async (db) => {
      const ac = await projectCapability(db, p, user.id, "procurement");
      await lockOffer(db, p, v.offer);
      const replay = (
        await db.query(
          "SELECT id,number,revision,fingerprint FROM purchase_orders WHERE project_id=$1 AND author=$2 AND operation=$3",
          [p, user.id, operation],
        )
      ).rows[0];
      if (replay) {
        if (replay.fingerprint !== digest)
          throw new ConflictException(
            "Draft retry differs from the original order.",
          );
        return {
          id: replay.id,
          number: replay.number,
          revision: replay.revision,
        };
      }
      if (
        !(
          await db.query(
            "SELECT 1 FROM eligible_purchase_offers WHERE project_id=$1 AND offer=$2 AND $3::date >= (now() AT TIME ZONE 'UTC')::date",
            [p, v.offer, v.deliveryOn],
          )
        ).rowCount
      )
        throw new ConflictException(
          "Refresh available offers and confirm a current delivery date.",
        );
      let numberExpr =
        "SELECT coalesce(max(number),0)+1, 1 FROM purchase_orders WHERE project_id=$1";
      let numberParams: unknown[] = [
        p,
        v.offer,
        v.deliveryOn,
        v.destination,
        v.basis,
        user.id,
        operation,
        digest,
        v.replaces ?? null,
      ];
      if (v.replaces) {
        const prior = (
          await db.query(
            `SELECT o.number, o.revision, o.author, d.decision,
              exists(SELECT 1 FROM purchase_orders rep WHERE rep.replaces=o.id) already_replaced
            FROM purchase_orders o
            LEFT JOIN purchase_order_decisions d ON d.order_id=o.id
            WHERE o.project_id=$1 AND o.id=$2`,
            [p, v.replaces],
          )
        ).rows[0];
        if (!prior)
          throw new NotFoundException("Original purchase order unavailable.");
        if (prior.author !== user.id)
          throw new ForbiddenException(
            "Only the original drafter can revise a returned purchase order.",
          );
        if (prior.decision !== "returned")
          throw new ConflictException(
            "Only a returned purchase order can be revised.",
          );
        if (prior.already_replaced)
          throw new ConflictException(
            "This returned purchase order already has a newer revision.",
          );
        numberExpr = `SELECT ${Number(prior.number)}, ${Number(prior.revision) + 1}`;
      }
      const saved = (
        await db.query(
          `INSERT INTO purchase_orders(project_id,number,revision,replaces,offer_id,delivery_on,destination,basis,author,operation,fingerprint)
          SELECT $1, vals.num, vals.rev, $9, $2, $3, $4, $5, $6, $7, $8
          FROM (${numberExpr}) vals(num, rev)
          RETURNING id,number,revision`,
          numberParams,
        )
      ).rows[0];
      await audit(
        db,
        ac.company_id,
        p,
        user.id,
        "purchase.submitted",
        saved.id,
        saved.revision,
        { offer: v.offer },
      );
      return saved;
    });
  }
  @Post(":id/review") async review(
    @Req() req: IncomingMessage,
    @Param("p") p: string,
    @Param("id") raw: string,
    @Body() body: unknown,
  ) {
    const user = await identity(req),
      id = z.uuid().parse(raw),
      v = review.parse(body);
    return transaction(async (db) => {
      const ac = await projectCapability(db, p, user.id, "procurement");
      const order = (
        await db.query(
          "SELECT author,offer_id,revision FROM purchase_orders WHERE project_id=$1 AND id=$2",
          [p, id],
        )
      ).rows[0];
      if (!order) throw new NotFoundException("Purchase order unavailable.");
      if (order.author === user.id)
        throw new ForbiddenException(
          "A different project manager must decide this order.",
        );
      await lockOffer(db, p, order.offer_id);
      const old = (
        await db.query(
          "SELECT reviewer,decision,reason FROM purchase_order_decisions WHERE order_id=$1",
          [id],
        )
      ).rows[0];
      if (old) {
        if (
          old.reviewer !== user.id ||
          old.decision !== v.decision ||
          old.reason !== v.reason
        )
          throw new ConflictException("This order already has a decision.");
        return { id, status: v.decision };
      }
      const step1 = (
        await db.query(
          "SELECT id,actor,reason,policy_id FROM purchase_order_approval_events WHERE project_id=$1 AND order_id=$2 AND event_type='step1_approved'",
          [p, id],
        )
      ).rows[0];
      if (v.decision === "step1_approved") {
        if (step1) {
          if (step1.actor === user.id && step1.reason === v.reason)
            return { id, status: "step1_approved" };
          throw new ConflictException(
            "Step 1 procurement verification is already recorded.",
          );
        }
        const valid = (
          await db.query(
            "SELECT t.currency,t.total FROM eligible_purchase_offers t JOIN purchase_orders o ON o.offer_id=t.offer WHERE t.project_id=$1 AND o.id=$2 AND o.delivery_on>=(now() AT TIME ZONE 'UTC')::date",
            [p, id],
          )
        ).rows[0];
        if (!valid)
          throw new ConflictException(
            "Offer, evidence, material, supplier, delivery date or remaining approved quantities changed. Return this order for a new draft.",
          );
        const authority = (
          await db.query(
            `SELECT l.id,l.ceiling::text,p.id policy_id,p.escalated_ceiling::text
            FROM purchase_approval_limits l
            LEFT JOIN purchase_policy_limit_links k ON (k.project_id,k.limit_id)=(l.project_id,l.id)
            LEFT JOIN purchase_approval_policies p ON (p.project_id,p.id)=(k.project_id,k.policy_id)
            WHERE l.project_id=$1 AND l.currency=$2 ORDER BY l.revision DESC LIMIT 1`,
            [p, valid.currency],
          )
        ).rows[0];
        const maxCeiling = authority?.policy_id
          ? authority.escalated_ceiling
          : authority?.ceiling;
        if (
          !maxCeiling ||
          toCents(maxCeiling) <= 0n ||
          toCents(maxCeiling) < toCents(valid.total)
        )
          throw new ForbiddenException(
            "The current project approval ceiling does not cover this order in its currency.",
          );
        await db.query(
          `INSERT INTO purchase_order_approval_events(project_id,order_id,event_type,policy_id,actor,reason,operation,fingerprint)
          VALUES($1,$2,'step1_approved',$3,$4,$5,$6,$7)`,
          [
            p,
            id,
            authority.policy_id ?? null,
            user.id,
            v.reason,
            randomUUID(),
            fingerprint(v),
          ],
        );
        await audit(
          db,
          ac.company_id,
          p,
          user.id,
          "purchase.step1_approved",
          id,
          order.revision,
        );
        return { id, status: "step1_approved" };
      }
      let limitId = null;
      if (v.decision === "issued") {
        const valid = (
          await db.query(
            "SELECT t.currency,t.total::text FROM eligible_purchase_offers t JOIN purchase_orders o ON o.offer_id=t.offer WHERE t.project_id=$1 AND o.id=$2 AND o.delivery_on>=(now() AT TIME ZONE 'UTC')::date",
            [p, id],
          )
        ).rows[0];
        if (!valid)
          throw new ConflictException(
            "Offer, evidence, material, supplier, delivery date or remaining approved quantities changed. Return this order for a new draft.",
          );
        const authority = (
          await db.query(
            `SELECT l.id,l.ceiling::text,p.id policy_id,p.single_step_ceiling::text,p.escalated_ceiling::text,
              p.require_two_step_always,p.step2_owner_only
            FROM purchase_approval_limits l
            LEFT JOIN purchase_policy_limit_links k ON (k.project_id,k.limit_id)=(l.project_id,l.id)
            LEFT JOIN purchase_approval_policies p ON (p.project_id,p.id)=(k.project_id,k.policy_id)
            WHERE l.project_id=$1 AND l.currency=$2 ORDER BY l.revision DESC LIMIT 1`,
            [p, valid.currency],
          )
        ).rows[0];
        if (!authority || toCents(authority.ceiling) <= 0n)
          throw new ForbiddenException(
            "The current project approval ceiling does not cover this order in its currency.",
          );
        const totalCents = toCents(valid.total);
        if (authority.policy_id) {
          const singleCents = toCents(authority.single_step_ceiling);
          const escalatedCents = toCents(authority.escalated_ceiling);
          if (totalCents > escalatedCents)
            throw new ForbiddenException(
              "The current escalated approval ceiling does not cover this order in its currency.",
            );
          const needTwoStep =
            authority.require_two_step_always ||
            totalCents > singleCents ||
            singleCents <= 0n;
          if (needTwoStep) {
            if (!step1)
              throw new ForbiddenException(
                "Two-step procurement approval requires independent Step 1 verification first.",
              );
            if (step1.actor === user.id)
              throw new ForbiddenException(
                "A different Step 2 approver is required to issue this order.",
              );
            const activeStep1 = (
              await db.query(
                "SELECT 1 FROM members WHERE project_id=$1 AND user_id=$2 AND role IN ('manager','procurement_store') AND revoked_at IS NULL",
                [p, step1.actor],
              )
            ).rowCount;
            if (!activeStep1)
              throw new ConflictException(
                "The Step 1 approver no longer holds active project authority. Return this order and revise or re-approve.",
              );
            if (authority.step2_owner_only && ac.owner_id !== user.id)
              throw new ForbiddenException(
                "Company owner is required for final Step 2 procurement approval.",
              );
          } else if (step1 && step1.actor === user.id) {
            throw new ForbiddenException(
              "A different Step 2 approver is required to issue this order.",
            );
          }
        } else {
          if (toCents(authority.ceiling) < totalCents)
            throw new ForbiddenException(
              "The current project approval ceiling does not cover this order in its currency.",
            );
        }
        limitId = authority.id;
      }
      await db.query(
        "INSERT INTO purchase_order_decisions(project_id,order_id,author,reviewer,decision,reason,limit_id) VALUES($1,$2,$3,$4,$5,$6,$7)",
        [p, id, order.author, user.id, v.decision, v.reason, limitId],
      );
      await audit(
        db,
        ac.company_id,
        p,
        user.id,
        "purchase." + v.decision,
        id,
        order.revision,
      );
      return { id, status: v.decision };
    });
  }
}
