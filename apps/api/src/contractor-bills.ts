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
import { boqItem } from "./boq-import.ts";

const allocation = z.strictObject({
  measurement: z.uuid(),
  quantity: boqItem.shape.quantity,
});
const claim = z.strictObject({
  order: z.uuid(),
  reference: z.string().trim().toUpperCase().min(1).max(64),
  note: z.string().trim().min(1).max(2000),
  operation: z.uuid(),
  allocations: z
    .array(allocation)
    .min(1)
    .max(500)
    .refine(
      (rows) => new Set(rows.map((r) => r.measurement)).size === rows.length,
      "Use each measurement once per bill.",
    ),
});
const review = z
  .strictObject({
    decision: z.enum(["accepted", "returned"]),
    reason: z.string().trim().max(1000).default(""),
  })
  .refine(
    (r) => r.decision === "accepted" || !!r.reason,
    "Give a reason for returning a bill.",
  );
const lock = (db: PoolClient, p: string) =>
  db.query("SELECT pg_advisory_xact_lock(hashtextextended($1::uuid::text,5))", [
    p,
  ]);
// An accepted allocation consumes both its source measurement (across all
// orders) and its contracted line (across all bills on this order).
const candidates = `WITH accepted AS (
  SELECT a.* FROM contractor_bill_allocations a JOIN effective_contractor_bill_reviews v USING(project_id,bill_id)
  WHERE a.project_id=$1 AND v.decision='accepted'
), source_totals AS (
  SELECT measurement_id,sum(quantity) booked FROM accepted GROUP BY measurement_id
), order_totals AS (
  SELECT order_id,code,sum(quantity) booked FROM accepted GROUP BY order_id,code
) SELECT o.id order_id,m.id measurement,m.report_id,m.item_code code,m.unit,m.particulars,t.name task,
  r.work_date::text work_date,l.version variation_version,l.rate,l.quantity order_quantity,coalesce(ot.booked,0) prior_quantity,
  m.quantity-coalesce(st.booked,0) evidence_remaining,l.quantity-coalesce(ot.booked,0) line_remaining
  FROM work_orders o JOIN work_order_decisions d ON (d.project_id,d.order_id)=(o.project_id,o.id) AND d.decision='issued'
  JOIN effective_work_order_lines l ON (l.project_id,l.order_id)=(o.project_id,o.id)
  JOIN measurements m ON (m.project_id,m.item_code,m.unit)=(l.project_id,l.code,l.unit)
  JOIN measurement_reviews v ON (v.project_id,v.measurement_id)=(m.project_id,m.id) AND v.decision='approved'
  JOIN reports r ON (r.project_id,r.id)=(m.project_id,m.report_id)
  JOIN tasks t ON (t.project_id,t.id,t.package_id)=(r.project_id,r.task_id,o.package_id)
  LEFT JOIN source_totals st ON st.measurement_id=m.id
  LEFT JOIN order_totals ot ON (ot.order_id,ot.code)=(o.id,l.code)
  WHERE o.project_id=$1 AND NOT EXISTS(SELECT 1 FROM replacements x WHERE x.previous_id=r.id)`;
type Allocation = z.infer<typeof allocation>;
async function valueClaim(
  db: PoolClient,
  p: string,
  order: string,
  allocations: Allocation[],
) {
  const disputed = await db.query(
    `SELECT 1 FROM contractor_bill_allocations a
    JOIN effective_contractor_bill_reviews v USING(project_id,bill_id) JOIN measurements m ON (m.project_id,m.id)=(a.project_id,a.measurement_id)
    JOIN replacements x ON x.previous_id=m.report_id
    WHERE a.project_id=$1 AND a.order_id=$2 AND v.decision='accepted' LIMIT 1`,
    [p, order],
  );
  if (disputed.rowCount)
    throw new ConflictException(
      "A previously accepted valuation uses superseded evidence. Reconcile it before further billing on this order.",
    );
  const history = (
    await db.query(
      `SELECT count(*)::integer count,coalesce(sum(b.current_gross),0)::numeric(32,2)::text previous,
    encode(sha256(convert_to(coalesce(string_agg(b.id::text,',' ORDER BY b.id),''),'UTF8')),'hex') history_token
    FROM contractor_bills b JOIN effective_contractor_bill_reviews v ON (v.project_id,v.bill_id)=(b.project_id,b.id)
    WHERE b.project_id=$1 AND b.order_id=$2 AND v.decision='accepted'`,
      [p, order],
    )
  ).rows[0];
  const rows = (
    await db.query(
      `WITH eligible AS (` +
        candidates +
        `),
    entered AS (SELECT e.*,input.quantity, sum(input.quantity) OVER (PARTITION BY e.code ORDER BY e.measurement) running
    FROM eligible e JOIN jsonb_to_recordset($3::jsonb) input(measurement uuid,quantity numeric) ON input.measurement=e.measurement
    WHERE e.order_id=$2 AND input.quantity<=e.evidence_remaining),
    priced AS (SELECT *,contract_value_at($1,$2,code,prior_quantity+running)
      -contract_value_at($1,$2,code,prior_quantity+running-quantity) amount,
      contract_pricing_legs($1,$2,code,prior_quantity+running-quantity,prior_quantity+running) AS legs FROM entered)
    SELECT measurement,code,variation_version,legs,quantity::numeric(15,3)::text quantity,legs->-1->>'rate' rate,amount::text amount,sum(amount) OVER()::text gross,
    running<=line_remaining within_order FROM priced ORDER BY code,measurement`,
      [p, order, JSON.stringify(allocations)],
    )
  ).rows;
  if (rows.length !== allocations.length || rows.some((r) => !r.within_order))
    throw new ConflictException(
      "Each allocation must fit approved, current evidence and the remaining issued work-order quantity.",
    );
  const gross = rows[0].gross as string;
  const token = createHash("sha256")
    .update(JSON.stringify([p, order, history, rows]))
    .digest("hex");
  return { history, rows, gross, token };
}
@Controller("v1/projects/:p/contractor-bills")
export class ContractorBillsController {
  @Post("preview") async preview(
    @Req() req: IncomingMessage,
    @Param("p") p: string,
    @Body() body: unknown,
  ) {
    const user = await identity(req),
      input = claim.parse(body);
    return transaction(async (db) => {
      await db.query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ");
      await projectCapability(db, p, user.id, "commercial");
      const value = await valueClaim(db, p, input.order, input.allocations);
      const amounts = (
        await db.query(
          "SELECT w.* FROM work_orders o CROSS JOIN LATERAL contract_withholdings_v1(o,$3,$4) w WHERE o.project_id=$1 AND o.id=$2",
          [p, input.order, value.history.previous, value.gross],
        )
      ).rows[0];
      return {
        ...amounts,
        previous: value.history.previous,
        current: value.gross,
        allocations: value.rows.map((row) => ({
          measurement: row.measurement,
          code: row.code,
          pricingLegs: row.legs,
        })),
        token: value.token,
      };
    });
  }
  @Get() async list(@Req() req: IncomingMessage, @Param("p") p: string) {
    const user = await identity(req);
    return transaction(async (db) => {
      await db.query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ");
      await projectCapability(db, p, user.id, "commercial");
      const orders = (
        await db.query(
          `SELECT o.id,o.reference,c.name contractor,b.currency,o.retention_percent,o.retention_cap,o.deduction_percent,o.deduction_basis FROM work_orders o
        JOIN contractor_revisions c ON (c.project_id,c.contractor_id,c.revision)=(o.project_id,o.contractor_id,o.contractor_revision)
        JOIN boq_versions b ON (b.project_id,b.revision)=(o.project_id,o.boq_revision)
        JOIN work_order_decisions d ON (d.project_id,d.order_id)=(o.project_id,o.id)
        WHERE o.project_id=$1 AND d.decision='issued' ORDER BY o.reference`,
          [p],
        )
      ).rows;
      const evidence = (
        await db.query(
          "SELECT * FROM (" +
            candidates +
            ") e WHERE evidence_remaining>0 AND line_remaining>0 ORDER BY order_id,work_date,measurement",
          [p],
        )
      ).rows;
      const bills = (
        await db.query(
          `SELECT b.id,b.reference,b.allocation_note,b.order_id,b.previous_gross,b.current_gross,b.cumulative_gross,w.retained,w.deducted,w.net,
        b.actor=$2 own,author.name preparer,reviewer.name reviewer,v.reason,coalesce(v.decision,'submitted') status,b.recorded_at,
        jsonb_agg(jsonb_build_object('measurement',m.id,'report',m.report_id,'code',a.code,'quantity',a.quantity::text,
        'unit',m.unit,'rate',a.rate::text,'amount',a.amount::text,'particulars',m.particulars,
        'pricingLegs',coalesce(a.pricing_legs,jsonb_build_array(jsonb_build_object(
          'quantity',a.quantity::text,'rate',a.rate::text,'amount',a.amount::text))),
        'superseded',EXISTS(SELECT 1 FROM replacements x WHERE x.previous_id=m.report_id)) ORDER BY a.code,m.id) allocations
        FROM contractor_bills b JOIN contractor_bill_allocations a ON (a.project_id,a.bill_id)=(b.project_id,b.id)
        JOIN contractor_bill_withholdings w ON (w.project_id,w.bill_id)=(b.project_id,b.id)
        JOIN measurements m ON (m.project_id,m.id)=(a.project_id,a.measurement_id)
        JOIN "user" author ON author.id=b.actor LEFT JOIN contractor_bill_reviews v ON (v.project_id,v.bill_id)=(b.project_id,b.id)
        LEFT JOIN "user" reviewer ON reviewer.id=v.reviewer WHERE b.project_id=$1
        GROUP BY b.id,author.name,reviewer.name,v.decision,v.reason,w.retained,w.deducted,w.net ORDER BY b.recorded_at DESC,b.id`,
          [p, user.id],
        )
      ).rows;
      const reversals = (
        await db.query(
          `SELECT r.id,r.bill_id,r.reason,r.requested_at,u.name requester,r.requester=$2 own,
        coalesce(v.decision,'pending') status,v.reason review_reason,reviewer.name reviewer,v.reviewed_at,
        CASE WHEN v.decision='reversed' THEN (-b.current_gross)::text END adjustment
        FROM contractor_bill_reversals r JOIN contractor_bills b ON b.id=r.bill_id JOIN "user" u ON u.id=r.requester
        LEFT JOIN contractor_reversal_reviews v ON v.reversal_id=r.id LEFT JOIN "user" reviewer ON reviewer.id=v.reviewer
        WHERE r.project_id=$1 ORDER BY r.requested_at DESC,r.id`,
          [p, user.id],
        )
      ).rows;
      const balances = (
        await db.query(
          `WITH effective AS (SELECT o.id order_id,coalesce(sum(b.current_gross) FILTER(WHERE v.bill_id IS NOT NULL),0)::numeric(32,2) gross,
        (array_agg(b.id ORDER BY b.prior_bill_count DESC) FILTER(WHERE v.bill_id IS NOT NULL))[1] latest
        FROM work_orders o JOIN work_order_decisions d ON d.order_id=o.id LEFT JOIN contractor_bills b ON b.order_id=o.id
        LEFT JOIN effective_contractor_bill_reviews v ON v.bill_id=b.id
        WHERE o.project_id=$1 AND d.decision='issued' GROUP BY o.id)
        SELECT e.*,w.* FROM effective e JOIN work_orders o ON o.id=e.order_id
        CROSS JOIN LATERAL contract_withholdings_v1(o,0,e.gross) w`,
          [p],
        )
      ).rows;
      return { orders, evidence, bills, reversals, balances };
    });
  }
  @Post() async submit(
    @Req() req: IncomingMessage,
    @Param("p") p: string,
    @Body() body: unknown,
  ) {
    const user = await identity(req),
      { operation, preview, ...input } = claim
        .extend({
          preview: z
            .string()
            .regex(/^[0-9a-f]{64}$/)
            .optional(),
        })
        .parse(body);
    const fingerprint = createHash("sha256")
      .update(JSON.stringify(input))
      .digest("hex");
    return transaction(async (db) => {
      const ac = await projectCapability(db, p, user.id, "commercial");
      await lock(db, p);
      const replay = (
        await db.query(
          "SELECT id,fingerprint FROM contractor_bills WHERE project_id=$1 AND actor=$2 AND operation=$3",
          [p, user.id, operation],
        )
      ).rows[0];
      if (replay) {
        if (replay.fingerprint !== fingerprint)
          throw new ConflictException(
            "Operation already recorded different bill terms.",
          );
        return { id: replay.id };
      }
      const { history, rows, gross, token } = await valueClaim(
        db,
        p,
        input.order,
        input.allocations,
      );
      if (preview && token !== preview)
        throw new ConflictException(
          "The valuation changed. Preview the bill again.",
        );
      const id = randomUUID();
      await db.query(
        `INSERT INTO contractor_bill_allocations(project_id,order_id,bill_id,measurement_id,code,quantity,rate,amount,pricing_legs)
        SELECT $1,$2,$3,measurement,code,quantity,rate,amount,legs FROM jsonb_to_recordset($4::jsonb)
        row(measurement uuid,code text,quantity numeric,rate numeric,amount numeric,legs jsonb)`,
        [p, input.order, id, JSON.stringify(rows)],
      );
      await db.query(
        `INSERT INTO contractor_bills(id,project_id,order_id,reference,allocation_note,prior_bill_count,previous_gross,current_gross,actor,operation,fingerprint,history_token,variation_version)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)`,
        [
          id,
          p,
          input.order,
          input.reference,
          input.note,
          history.count,
          history.previous,
          gross,
          user.id,
          operation,
          fingerprint,
          history.history_token,
          rows[0].variation_version,
        ],
      );
      await audit(
        db,
        ac.company_id,
        p,
        user.id,
        "contractor-bill.submitted",
        id,
        1,
        { reference: input.reference },
      );
      return { id };
    });
  }
  @Post(":id/review") async decide(
    @Req() req: IncomingMessage,
    @Param("p") p: string,
    @Param("id") raw: string,
    @Body() body: unknown,
  ) {
    const user = await identity(req),
      id = z.uuid().parse(raw),
      v = review.parse(body);
    return transaction(async (db) => {
      const ac = await projectCapability(db, p, user.id, "commercial");
      await lock(db, p);
      const bill = (
        await db.query(
          "SELECT * FROM contractor_bills WHERE project_id=$1 AND id=$2",
          [p, id],
        )
      ).rows[0];
      if (!bill) throw new NotFoundException("Bill unavailable.");
      if (bill.actor === user.id)
        throw new ForbiddenException(
          "A different project manager must review this bill.",
        );
      const prior = (
        await db.query(
          "SELECT * FROM contractor_bill_reviews WHERE project_id=$1 AND bill_id=$2",
          [p, id],
        )
      ).rows[0];
      if (prior) {
        if (
          prior.decision !== v.decision ||
          prior.reason !== v.reason ||
          prior.reviewer !== user.id
        )
          throw new ConflictException("A decision is already recorded.");
        return { id, status: prior.decision };
      }
      if (v.decision === "accepted") {
        const unsettled = await db.query(
          `SELECT 1 FROM contractor_bill_reversals r JOIN contractor_bills b ON b.id=r.bill_id
          LEFT JOIN contractor_reversal_reviews v ON v.reversal_id=r.id WHERE r.project_id=$1 AND b.order_id=$2
          AND (v.reversal_id IS NULL OR ($3 AND v.decision='reversed')) LIMIT 1`,
          [p, bill.order_id, bill.history_token === null],
        );
        if (unsettled.rowCount)
          throw new ConflictException(
            "Resolve the open reversal or resubmit a legacy bill against the reconciled order.",
          );
        const allocations = (
          await db.query(
            "SELECT measurement_id measurement,quantity FROM contractor_bill_allocations WHERE project_id=$1 AND bill_id=$2",
            [p, id],
          )
        ).rows;
        const priced = await valueClaim(
          db,
          p,
          bill.order_id,
          allocations as Allocation[],
        );
        if (
          priced.rows[0].variation_version !== bill.variation_version ||
          priced.history.count !== bill.prior_bill_count ||
          priced.history.previous !== bill.previous_gross ||
          (bill.history_token !== null &&
            bill.history_token !== priced.history.history_token) ||
          priced.gross !== bill.current_gross
        )
          throw new ConflictException(
            "The accepted bill history changed. Return this claim and prepare a new valuation.",
          );
      }
      await db.query(
        "INSERT INTO contractor_bill_reviews(project_id,bill_id,decision,reason,reviewer) VALUES($1,$2,$3,$4,$5)",
        [p, id, v.decision, v.reason, user.id],
      );
      await audit(
        db,
        ac.company_id,
        p,
        user.id,
        "contractor-bill." + v.decision,
        id,
        1,
        { reference: bill.reference },
      );
      return { id, status: v.decision };
    });
  }
}
