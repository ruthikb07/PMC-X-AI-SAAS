import {
  Body,
  ConflictException,
  Controller,
  ForbiddenException,
  NotFoundException,
  Param,
  Post,
  Req,
} from "@nestjs/common";
import type { IncomingMessage } from "node:http";
import type { PoolClient } from "pg";
import { z } from "zod";
import { audit, identity, projectCapability, transaction } from "./access.ts";

const reason = z.string().trim().min(1).max(1000);
const reversal = z.strictObject({ operation: z.uuid(), reason });
const review = z.strictObject({
  decision: z.enum(["reversed", "declined"]),
  reason,
});

async function latestAccepted(db: PoolClient, p: string, bill: string) {
  const target = (
    await db.query(
      "SELECT id,order_id FROM contractor_bills WHERE project_id=$1 AND id=$2",
      [p, bill],
    )
  ).rows[0];
  if (!target) throw new NotFoundException("Bill unavailable.");
  // Undo from the latest accepted valuation because each bill freezes a
  // cumulative rounded value. Earlier values can then be revalued in order.
  const latest = (
    await db.query(
      `SELECT b.id FROM contractor_bills b JOIN effective_contractor_bill_reviews v ON (v.project_id,v.bill_id)=(b.project_id,b.id)
    WHERE b.project_id=$1 AND b.order_id=$2 ORDER BY b.prior_bill_count DESC LIMIT 1`,
      [p, target.order_id],
    )
  ).rows[0];
  if (latest?.id !== bill)
    throw new ConflictException(
      "Reverse the latest effective accepted valuation on this order first.",
    );
  const released = await db.query(
    "SELECT 1 FROM approved_retention_movements WHERE project_id=$1 AND bill_id=$2 HAVING sum(released)>0",
    [p, bill],
  );
  if (released.rowCount)
    throw new ConflictException(
      "Restore the retention released on this bill before reversing its valuation.",
    );
  const certified = await db.query(
    "SELECT 1 FROM payment_certificate_register WHERE project_id=$1 AND bill_id=$2 AND status NOT IN ('returned','voided') LIMIT 1",
    [p, bill],
  );
  if (certified.rowCount)
    throw new ConflictException(
      "Void or return the active payment certificate on this bill before reversing its valuation.",
    );
}
@Controller("v1/projects/:p/contractor-bills/:bill/reversals")
export class BillReconciliationController {
  @Post() async request(
    @Req() req: IncomingMessage,
    @Param("p") p: string,
    @Param("bill") rawBill: string,
    @Body() body: unknown,
  ) {
    const user = await identity(req),
      bill = z.uuid().parse(rawBill),
      v = reversal.parse(body);
    return transaction(async (db) => {
      const ac = await projectCapability(db, p, user.id, "commercial");
      await db.query(
        "SELECT pg_advisory_xact_lock(hashtextextended($1::uuid::text,5))",
        [p],
      );
      const old = (
        await db.query(
          "SELECT * FROM contractor_bill_reversals WHERE project_id=$1 AND requester=$2 AND operation=$3",
          [p, user.id, v.operation],
        )
      ).rows[0];
      if (old) {
        if (old.bill_id !== bill || old.reason !== v.reason)
          throw new ConflictException(
            "This operation already recorded a different request.",
          );
        return { id: old.id };
      }
      await latestAccepted(db, p, bill);
      const pending = await db.query(
        "SELECT 1 FROM contractor_bill_reversals r LEFT JOIN contractor_reversal_reviews v ON v.reversal_id=r.id WHERE r.project_id=$1 AND r.bill_id=$2 AND v.reversal_id IS NULL",
        [p, bill],
      );
      if (pending.rowCount)
        throw new ConflictException("A reversal request is awaiting review.");
      const { id } = (
        await db.query(
          "INSERT INTO contractor_bill_reversals(project_id,bill_id,requester,reason,operation) VALUES($1,$2,$3,$4,$5) RETURNING id",
          [p, bill, user.id, v.reason, v.operation],
        )
      ).rows[0];
      await audit(
        db,
        ac.company_id,
        p,
        user.id,
        "bill-reversal.requested",
        id,
        1,
        { bill },
      );
      return { id };
    });
  }
  @Post(":id/review") async decide(
    @Req() req: IncomingMessage,
    @Param("p") p: string,
    @Param("bill") rawBill: string,
    @Param("id") rawId: string,
    @Body() body: unknown,
  ) {
    const user = await identity(req),
      bill = z.uuid().parse(rawBill),
      id = z.uuid().parse(rawId),
      v = review.parse(body);
    return transaction(async (db) => {
      const ac = await projectCapability(db, p, user.id, "commercial");
      await db.query(
        "SELECT pg_advisory_xact_lock(hashtextextended($1::uuid::text,5))",
        [p],
      );
      const request = (
        await db.query(
          "SELECT requester FROM contractor_bill_reversals WHERE id=$1 AND project_id=$2 AND bill_id=$3",
          [id, p, bill],
        )
      ).rows[0];
      if (!request)
        throw new NotFoundException("Reversal request unavailable.");
      if (request.requester === user.id)
        throw new ForbiddenException(
          "Another project manager must review this request.",
        );
      const old = (
        await db.query(
          "SELECT reviewer,reason,decision FROM contractor_reversal_reviews WHERE reversal_id=$1",
          [id],
        )
      ).rows[0];
      if (old) {
        if (
          old.decision !== v.decision ||
          old.reason !== v.reason ||
          old.reviewer !== user.id
        )
          throw new ConflictException(
            "A different reversal decision is already recorded.",
          );
        return { id, status: v.decision };
      }
      if (v.decision === "reversed") await latestAccepted(db, p, bill);
      await db.query(
        "INSERT INTO contractor_reversal_reviews(project_id,bill_id,reversal_id,requester,reviewer,decision,reason) VALUES($1,$2,$3,$4,$5,$6,$7)",
        [p, bill, id, request.requester, user.id, v.decision, v.reason],
      );
      await audit(
        db,
        ac.company_id,
        p,
        user.id,
        "bill-reversal." + v.decision,
        id,
        1,
        { bill },
      );
      return { id, status: v.decision };
    });
  }
}
