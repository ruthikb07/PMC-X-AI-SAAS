import { hasCapability } from "../../../packages/contracts/roles.ts";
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
import { createHash } from "node:crypto";
import type { PoolClient } from "pg";
import { z } from "zod";
import { audit, identity, projectCapability, transaction } from "./access.ts";

const entry = z.strictObject({
  operation: z.uuid(),
  report: z.uuid(),
  revision: z.number().int().positive().max(2147483647),
  code: z.string().trim().toUpperCase().min(1).max(40),
  quantity: z
    .string()
    .regex(/^\d{1,12}(\.\d{1,3})?$/)
    .refine((v) => /[1-9]/.test(v)),
  particulars: z.string().trim().min(1).max(2000),
});
const decision = z
  .strictObject({
    decision: z.enum(["approved", "returned"]),
    reason: z.string().trim().max(1000).default(""),
  })
  .refine(
    (v) => v.decision !== "returned" || v.reason.length > 0,
    "Give a reason when returning a measurement.",
  );
const lock = (db: PoolClient, p: string) =>
  db.query("SELECT pg_advisory_xact_lock(hashtextextended($1::uuid::text,5))", [
    p,
  ]);

// Both submission and approval use the live report and baseline under the same
// project lock as report corrections and BOQ approvals. A corrected report
// shares its origin with the earlier report when accounting for measured work.
async function checkAvailable(
  db: PoolClient,
  p: string,
  input: { report: string; revision: number; code: string; quantity: string },
  engineer: string,
) {
  const report = (
    await db.query(
      `SELECT r.id,r.quantity,t.unit FROM reports r JOIN tasks t ON t.id=r.task_id
    JOIN reviews v ON v.report_id=r.id AND v.decision='approved'
    WHERE r.project_id=$1 AND r.id=$2 AND r.actor=$3
    AND NOT EXISTS (SELECT 1 FROM replacements WHERE previous_id=r.id)`,
      [p, input.report, engineer],
    )
  ).rows[0];
  if (!report)
    throw new ConflictException(
      "Choose one of the engineer's current approved reports.",
    );
  const line = (
    await db.query(
      `SELECT item->>'unit' unit,item->>'quantity' quantity FROM boq_versions b,
    jsonb_array_elements(b.items) item WHERE b.project_id=$1 AND b.revision=$2
    AND b.revision=(SELECT max(revision) FROM boq_approvals WHERE project_id=$1) AND item->>'code'=$3`,
      [p, input.revision, input.code],
    )
  ).rows[0];
  if (!line || line.unit !== report.unit)
    throw new ConflictException(
      "Use an item with matching units from the current approved BOQ.",
    );
  const { root_id, within_source, within_item } = (
    await db.query(
      `WITH RECURSIVE ancestors AS (
    SELECT id,corrects FROM reports WHERE project_id=$1 AND id=$2 UNION ALL
    SELECT r.id,r.corrects FROM reports r JOIN ancestors a ON r.id=a.corrects WHERE r.project_id=$1
  ), origin AS (SELECT id FROM ancestors WHERE corrects IS NULL),
  booked AS (SELECT m.* FROM measurements m JOIN measurement_reviews v ON v.measurement_id=m.id
    WHERE m.project_id=$1 AND v.decision='approved' AND (m.root_report_id=(SELECT id FROM origin) OR (m.item_code=$3 AND m.unit=$4)))
  SELECT (SELECT id FROM origin) root_id,
    $5::numeric + coalesce(sum(quantity) FILTER (WHERE root_report_id=(SELECT id FROM origin)),0) <= $6::numeric within_source,
    $5::numeric + coalesce(sum(quantity) FILTER (WHERE item_code=$3 AND unit=$4),0) <= $7::numeric within_item FROM booked`,
      [
        p,
        input.report,
        input.code,
        line.unit,
        input.quantity,
        report.quantity,
        line.quantity,
      ],
    )
  ).rows[0];
  if (!within_source)
    throw new ConflictException(
      "Measured quantity exceeds the remaining approved site evidence.",
    );
  if (!within_item)
    throw new ConflictException(
      "Measured quantity exceeds the remaining approved BOQ quantity.",
    );
  return { root_id, unit: line.unit };
}

@Controller("v1/projects/:p/measurements")
export class MeasurementsController {
  @Get() async list(@Req() req: IncomingMessage, @Param("p") p: string) {
    const actor = await identity(req);
    return transaction(async (db) => {
      const ac = await projectCapability(db, p, actor.id, "commercial", true);
      const baseline =
        (
          await db.query(
            `SELECT b.revision, (SELECT jsonb_agg(jsonb_build_object(
        'code',x->>'code','description',x->>'description','unit',x->>'unit','quantity',x->>'quantity') ORDER BY n)
        FROM jsonb_array_elements(b.items) WITH ORDINALITY l(x,n)) items FROM boq_versions b JOIN boq_approvals a USING(project_id,revision)
        WHERE b.project_id=$1 ORDER BY b.revision DESC LIMIT 1`,
            [p],
          )
        ).rows[0] ?? null;
      const records = (
        await db.query(
          `SELECT m.id,m.report_id,m.boq_revision,m.item_code,m.unit,m.quantity,m.particulars,m.submitted_at,
        t.name task,r.work_date::text, u.name engineer, v.reviewed_at,v.reason, reviewer.name reviewer,
        coalesce(v.decision,'submitted') status, EXISTS(SELECT 1 FROM replacements WHERE previous_id=r.id) evidence_superseded
        FROM measurements m JOIN reports r ON r.id=m.report_id JOIN tasks t ON t.id=r.task_id JOIN "user" u ON u.id=m.actor
        LEFT JOIN measurement_reviews v ON v.measurement_id=m.id LEFT JOIN "user" reviewer ON reviewer.id=v.reviewer
        WHERE m.project_id=$1 AND ($2 OR m.actor=$3) ORDER BY m.submitted_at DESC,m.id`,
          [p, hasCapability(ac.role, "commercial"), actor.id],
        )
      ).rows;
      return { baseline, records };
    });
  }
  @Post() async submit(
    @Req() req: IncomingMessage,
    @Param("p") p: string,
    @Body() body: unknown,
  ) {
    const actor = await identity(req),
      v = entry.parse(body);
    const hash = createHash("sha256").update(JSON.stringify(v)).digest("hex");
    return transaction(async (db) => {
      const ac = await projectCapability(db, p, actor.id, "commercial", true);
      if (ac.role !== "engineer")
        throw new ForbiddenException(
          "A site engineer must enter the measurement.",
        );
      await lock(db, p);
      const previous = (
        await db.query(
          "SELECT id,fingerprint FROM measurements WHERE project_id=$1 AND actor=$2 AND operation=$3",
          [p, actor.id, v.operation],
        )
      ).rows[0];
      if (previous) {
        if (previous.fingerprint !== hash)
          throw new ConflictException("Operation already used.");
        return { id: previous.id };
      }
      const source = await checkAvailable(db, p, v, actor.id);
      const row = (
        await db.query(
          `INSERT INTO measurements(project_id,report_id,root_report_id,boq_revision,item_code,unit,quantity,particulars,actor,operation,fingerprint)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING id`,
          [
            p,
            v.report,
            source.root_id,
            v.revision,
            v.code,
            source.unit,
            v.quantity,
            v.particulars,
            actor.id,
            v.operation,
            hash,
          ],
        )
      ).rows[0];
      await audit(
        db,
        ac.company_id,
        p,
        actor.id,
        "measurement.submitted",
        row.id,
      );
      return row;
    });
  }
  @Post(":m/review") async review(
    @Req() req: IncomingMessage,
    @Param("p") p: string,
    @Param("m") m: string,
    @Body() body: unknown,
  ) {
    const actor = await identity(req),
      v = decision.parse(body);
    z.uuid().parse(m);
    return transaction(async (db) => {
      const ac = await projectCapability(db, p, actor.id, "commercial");
      await lock(db, p);
      const row = (
        await db.query(
          `SELECT actor,report_id report,boq_revision revision,item_code code,quantity
        FROM measurements WHERE project_id=$1 AND id=$2`,
          [p, m],
        )
      ).rows[0];
      if (!row) throw new NotFoundException("Measurement unavailable.");
      if (row.actor === actor.id)
        throw new ForbiddenException(
          "A different person must review the measurement.",
        );
      const previous = (
        await db.query(
          "SELECT reviewer,decision,reason FROM measurement_reviews WHERE measurement_id=$1",
          [m],
        )
      ).rows[0];
      if (previous) {
        if (
          previous.reviewer === actor.id &&
          previous.decision === v.decision &&
          previous.reason === v.reason
        )
          return { id: m };
        throw new ConflictException("The measurement already has a review.");
      }
      if (v.decision === "approved")
        await checkAvailable(db, p, row, row.actor);
      await db.query(
        "INSERT INTO measurement_reviews(project_id,measurement_id,decision,reason,reviewer) VALUES($1,$2,$3,$4,$5)",
        [p, m, v.decision, v.reason, actor.id],
      );
      await audit(
        db,
        ac.company_id,
        p,
        actor.id,
        "measurement." + v.decision,
        m,
        2,
      );
      return { id: m };
    });
  }
}
