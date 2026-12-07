import { Body, Controller, Get, Param, Post, Req } from "@nestjs/common";
import type { IncomingMessage } from "node:http";
import type { PoolClient } from "pg";
import { z } from "zod";
import { audit, identity, projectAccess, transaction } from "./access.ts";
import { qualityOperation } from "./quality-operation.ts";
const appointment = z.strictObject({
  operation: z.uuid(),
  reference: z.string().trim().min(1).max(80),
  inspector: z.string().trim().min(1).max(128),
  code: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z0-9][A-Z0-9._-]{0,39}$/),
  revision: z.int().positive(),
  package: z.uuid(),
  due: z.iso.date(),
  area: z.string().trim().min(1).max(240),
  instruction: z.string().trim().min(1).max(2000),
});
const cancel = z.strictObject({
  operation: z.uuid(),
  reason: z.string().trim().min(1).max(2000),
});
export async function finalAppointments(
  db: PoolClient,
  p: string,
  viewer: string,
  manager: boolean,
) {
  return (
    await db.query(
      `SELECT a.id,a.reference,a.area,a.instruction,a.due_on::text,a.code,a.template_revision,t.name AS template_name,t.items,
    a.package_id,k.name AS work_package,a.inspector,inspector.name AS inspector_name,a.inspector=$2 AS assigned_to_me,
    issuer.name AS issuer,a.issued_at,c.reason AS cancellation,c.recorded_at AS cancelled_at,
    q.id AS inspection_id,q.work_date::text,v.reason AS review_reason,
    CASE WHEN c.id IS NOT NULL THEN 'cancelled' WHEN q.id IS NULL THEN 'scheduled' ELSE coalesce(v.decision,'awaiting_review') END AS status
    FROM final_inspection_appointments a JOIN "user" inspector ON inspector.id=a.inspector JOIN "user" issuer ON issuer.id=a.actor
    JOIN packages k ON k.id=a.package_id JOIN inspection_templates t ON (t.project_id,t.code,t.revision)=(a.project_id,a.code,a.template_revision)
    LEFT JOIN final_inspection_cancellations c ON c.appointment_id=a.id
    LEFT JOIN LATERAL(SELECT q.id,q.work_date FROM quality_inspections q WHERE q.final_appointment_id=a.id
       AND NOT EXISTS(SELECT 1 FROM quality_inspections next WHERE next.previous_id=q.id) LIMIT 1) q ON true
    LEFT JOIN inspection_reviews v ON v.inspection_id=q.id WHERE a.project_id=$1 AND ($3 OR a.inspector=$2) ORDER BY a.due_on,a.reference`,
      [p, viewer, manager],
    )
  ).rows;
}
@Controller("v1/projects/:p/final-inspections")
export class FinalInspectionsController {
  @Get() async register(@Req() req: IncomingMessage, @Param("p") p: string) {
    const u = await identity(req);
    return transaction(async (db) => {
      const access = await projectAccess(db, p, u.id);
      return finalAppointments(db, p, u.id, access.role === "manager");
    });
  }
  @Post() async appoint(
    @Req() req: IncomingMessage,
    @Param("p") p: string,
    @Body() raw: unknown,
  ) {
    const u = await identity(req),
      v = appointment.parse(raw);
    return transaction(async (db) => {
      const ac = await projectAccess(db, p, u.id, true);
      const op = await qualityOperation(
        db,
        "final_inspection_appointments",
        p,
        u.id,
        v.operation,
        v,
      );
      if (op.existing) return op.existing;
      const row = (
        await db.query(
          `INSERT INTO final_inspection_appointments(project_id,reference,code,template_revision,package_id,area,inspector,due_on,instruction,actor,operation,fingerprint)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) RETURNING id`,
          [
            p,
            v.reference,
            v.code,
            v.revision,
            v.package,
            v.area,
            v.inspector,
            v.due,
            v.instruction,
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
        "handover.final-inspection.appointed",
        row.id,
      );
      return row;
    });
  }
  @Post(":id/cancel") async cancel(
    @Req() req: IncomingMessage,
    @Param("p") p: string,
    @Param("id") id: string,
    @Body() raw: unknown,
  ) {
    const u = await identity(req),
      v = cancel.parse(raw);
    z.uuid().parse(id);
    return transaction(async (db) => {
      const ac = await projectAccess(db, p, u.id, true);
      const op = await qualityOperation(
        db,
        "final_inspection_cancellations",
        p,
        u.id,
        v.operation,
        [id, v],
      );
      if (op.existing) return op.existing;
      const row = (
        await db.query(
          "INSERT INTO final_inspection_cancellations(project_id,appointment_id,actor,reason,operation,fingerprint) VALUES($1,$2,$3,$4,$5,$6) RETURNING id",
          [p, id, u.id, v.reason, v.operation, op.fingerprint],
        )
      ).rows[0];
      await audit(
        db,
        ac.company_id,
        p,
        u.id,
        "handover.final-inspection.cancelled",
        id,
      );
      return row;
    });
  }
}
