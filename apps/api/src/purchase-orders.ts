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
import { createHash } from "node:crypto";
import type { IncomingMessage } from "node:http";
import type { PoolClient } from "pg";
import { z } from "zod";
import { audit, identity, projectAccess, transaction } from "./access.ts";
const currency = z.enum(["AED", "EUR", "GBP", "INR", "USD"]);
const reason = z.string().trim().min(1).max(1500);
const limit = z.strictObject({
  operation: z.uuid(),
  expectedRevision: z.number().int().min(0).max(2147483646),
  currency,
  ceiling: z.string().regex(/^\d{1,22}(\.\d{1,2})?$/),
  reason,
});
const draft = z.strictObject({
  operation: z.uuid(),
  offer: z.uuid(),
  deliveryOn: z.iso.date(),
  destination: z.string().trim().min(1).max(1000),
  basis: reason,
});
const review = z.strictObject({
  decision: z.enum(["issued", "returned"]),
  reason,
});
const fingerprint = (v: unknown) =>
  createHash("sha256").update(JSON.stringify(v)).digest("hex");
const lock =
  "SELECT pg_advisory_xact_lock(hashtextextended($1::uuid::text,19))";
async function lockOffer(db: PoolClient, p: string, offer: string) {
  for (const seed of [14, 16, 18, 19])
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
const summaries = `SELECT o.id,o.number,o.delivery_on::text,o.destination,o.basis,o.author=$2 own,u.name author,o.submitted_at,
  coalesce(d.decision,'submitted') status,d.reason,d.reviewed_at,r.name reviewer,a.revision limit_revision,a.ceiling::text approval_ceiling,
  t.document_id,t.document_revision,t.required_by::text,t.offer,t.rfq_number,t.demand_number,t.supplier,t.supplier_code,t.contact_email,t.reference,t.revision,t.currency,t.valid_until::text,t.terms,t.package,
  t.goods::text,t.freight::text,t.tax::text,t.total::text,t.lines FROM purchase_orders o JOIN purchase_offer_terms t ON t.offer=o.offer_id
  JOIN "user" u ON u.id=o.author LEFT JOIN purchase_order_decisions d ON d.order_id=o.id LEFT JOIN "user" r ON r.id=d.reviewer
  LEFT JOIN purchase_approval_limits a ON a.id=d.limit_id WHERE o.project_id=$1 ORDER BY o.number DESC`;
@Controller("v1/projects/:p/purchase-orders")
export class PurchaseOrdersController {
  @Get() async register(@Req() req: IncomingMessage, @Param("p") p: string) {
    const user = await identity(req);
    return transaction(async (db) => {
      await db.query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ");
      const ac = await projectAccess(db, p, user.id, true);
      const offers = (
        await db.query(
          "SELECT offer,rfq_number,demand_number,package,supplier,supplier_code,reference,revision,currency,total::text,required_by::text,document_id,document_revision,valid_until::text,lines,terms FROM eligible_purchase_offers WHERE project_id=$1 ORDER BY rfq_number,supplier_code",
          [p],
        )
      ).rows;
      const limits = (
        await db.query(
          'SELECT l.currency,l.revision,l.ceiling::text,l.reason,l.recorded_at,u.name author FROM purchase_approval_limits l JOIN "user" u ON u.id=l.actor WHERE l.project_id=$1 ORDER BY l.currency,l.revision DESC',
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
      const ac = await projectAccess(db, p, user.id, true);
      if (ac.owner_id !== user.id)
        throw new ForbiddenException(
          "Company owner required to set purchasing authority.",
        );
      await db.query(lock, [p]);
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
  @Post() async submit(
    @Req() req: IncomingMessage,
    @Param("p") p: string,
    @Body() body: unknown,
  ) {
    const user = await identity(req),
      { operation, ...v } = draft.parse(body),
      digest = fingerprint(v);
    return transaction(async (db) => {
      const ac = await projectAccess(db, p, user.id, true);
      await lockOffer(db, p, v.offer);
      const replay = (
        await db.query(
          "SELECT id,number,fingerprint FROM purchase_orders WHERE project_id=$1 AND author=$2 AND operation=$3",
          [p, user.id, operation],
        )
      ).rows[0];
      if (replay) {
        if (replay.fingerprint !== digest)
          throw new ConflictException(
            "Draft retry differs from the original order.",
          );
        return { id: replay.id, number: replay.number };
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
      const saved = (
        await db.query(
          `INSERT INTO purchase_orders(project_id,number,offer_id,delivery_on,destination,basis,author,operation,fingerprint)
        SELECT $1,coalesce(max(number),0)+1,$2,$3,$4,$5,$6,$7,$8 FROM purchase_orders WHERE project_id=$1 RETURNING id,number`,
          [
            p,
            v.offer,
            v.deliveryOn,
            v.destination,
            v.basis,
            user.id,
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
        "purchase.submitted",
        saved.id,
        1,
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
      const ac = await projectAccess(db, p, user.id, true);
      const order = (
        await db.query(
          "SELECT author,offer_id FROM purchase_orders WHERE project_id=$1 AND id=$2",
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
      let limitId = null;
      if (v.decision === "issued") {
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
            "SELECT id,ceiling>0 AND ceiling>=$3::numeric permitted FROM purchase_approval_limits WHERE project_id=$1 AND currency=$2 ORDER BY revision DESC LIMIT 1",
            [p, valid.currency, valid.total],
          )
        ).rows[0];
        if (!authority?.permitted)
          throw new ForbiddenException(
            "The current project approval ceiling does not cover this order in its currency.",
          );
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
        1,
      );
      return { id, status: v.decision };
    });
  }
}
