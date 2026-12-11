import { hasCapability } from "../../../packages/contracts/roles.ts";
import {
  Body,
  ConflictException,
  Controller,
  Get,
  NotFoundException,
  Param,
  Post,
  Req,
} from "@nestjs/common";
import { createHash, randomUUID } from "node:crypto";
import type { IncomingMessage } from "node:http";
import { z } from "zod";
import { audit, identity, projectCapability, transaction } from "./access.ts";

const quantity = z.string().regex(/^\d{1,12}(\.\d{1,3})?$/);
const entry = z
  .strictObject({
    operation: z.uuid(),
    issue: z.uuid(),
    workDate: z.iso.date(),
    reference: z.string().trim().min(1).max(140),
    installed: quantity,
    wasted: quantity,
    particulars: z.string().trim().min(1).max(600),
    wasteReason: z.string().trim().max(600),
  })
  .refine(
    (v) => /[1-9]/.test(v.installed + v.wasted),
    "Enter an installed or wasted quantity.",
  )
  .refine(
    (v) => !/[1-9]/.test(v.wasted) || !!v.wasteReason,
    "Explain the wastage.",
  );
const reversal = z.strictObject({ reason: z.string().trim().min(1).max(600) });
const returnSlip = z.strictObject({
  issue: z.uuid(),
  operation: z.uuid(),
  warehouse: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z0-9][A-Z0-9._-]{0,39}$/),
  warehouseRevision: z.number().int().positive(),
  quantity: quantity.refine((v) => /[1-9]/.test(v)),
  reference: z.string().trim().min(1).max(140),
  reason: z.string().trim().min(1).max(600),
});
const lock =
  "SELECT pg_advisory_xact_lock(hashtextextended($1::uuid::text,20))";

@Controller("v1/projects/:p/material-use")
export class MaterialUseController {
  @Get() async list(@Req() req: IncomingMessage, @Param("p") p: string) {
    const actor = await identity(req);
    return transaction(async (db) => {
      await db.query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ");
      const access = await projectCapability(
        db,
        p,
        actor.id,
        "procurement",
        true,
      );
      const issues = (
        await db.query(
          `SELECT v.issue_id,v.number,v.reference,v.source_code,v.batch,v.issued_on::text,
        k.name package_name,m.code,m.unit,v.issued::text,v.installed::text,v.wasted::text,v.returned::text,v.remaining::text
        FROM package_issue_balances v JOIN packages k ON k.id=v.package_id JOIN materials m ON m.id=v.material_id
        WHERE v.project_id=$1 ORDER BY v.number DESC`,
          [p],
        )
      ).rows;
      const entries = (
        await db.query(
          `SELECT a.id,a.issue_id,a.reference,a.work_date::text,a.posted_at,a.installed::text,a.wasted::text,
        a.particulars,a.waste_reason,u.name recorder,r.reason reversal_reason,r.posted_at reversed_at,ru.name reversed_by
        FROM package_material_use a JOIN "user" u ON u.id=a.actor LEFT JOIN material_use_reversals r ON r.entry_id=a.id
        LEFT JOIN "user" ru ON ru.id=r.actor WHERE a.project_id=$1 ORDER BY a.posted_at DESC,a.id`,
          [p],
        )
      ).rows;
      const returns = (
        await db.query(
          `SELECT r.id,r.number,r.issue_id,r.quantity::text,r.reference,r.reason,r.warehouse_code,
        w.name warehouse_name,w.revision warehouse_revision,r.posted_at,u.name receiver
        FROM package_material_returns r JOIN warehouse_revisions w ON (w.project_id,w.code,w.revision)=(r.project_id,r.warehouse_code,r.warehouse_revision)
        JOIN "user" u ON u.id=r.actor WHERE r.project_id=$1 ORDER BY r.number DESC`,
          [p],
        )
      ).rows;
      return {
        manager: hasCapability(access.role, "procurement"),
        issues,
        entries,
        returns,
      };
    });
  }
  @Post() async record(
    @Req() req: IncomingMessage,
    @Param("p") p: string,
    @Body() body: unknown,
  ) {
    const actor = await identity(req),
      { operation, ...v } = entry.parse(body);
    const fingerprint = createHash("sha256")
      .update(JSON.stringify(v))
      .digest("hex");
    return transaction(async (db) => {
      const access = await projectCapability(
        db,
        p,
        actor.id,
        "procurement",
        true,
      );
      await db.query(lock, [p]);
      const previous = (
        await db.query(
          "SELECT id,fingerprint FROM package_material_use WHERE project_id=$1 AND actor=$2 AND operation=$3",
          [p, actor.id, operation],
        )
      ).rows[0];
      if (previous) {
        if (previous.fingerprint !== fingerprint)
          throw new ConflictException(
            "The retry differs from the recorded entry.",
          );
        return { id: previous.id };
      }
      const id = randomUUID();
      const saved = await db.query(
        `INSERT INTO package_material_use(id,project_id,issue_id,work_date,reference,installed,wasted,particulars,waste_reason,actor,operation,fingerprint)
        SELECT $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12 FROM package_issue_balances
        WHERE project_id=$2 AND issue_id=$3 AND $4::date BETWEEN issued_on AND (now() AT TIME ZONE 'UTC')::date AND remaining >= $6::numeric+$7::numeric`,
        [
          id,
          p,
          v.issue,
          v.workDate,
          v.reference,
          v.installed,
          v.wasted,
          v.particulars,
          v.wasteReason,
          actor.id,
          operation,
          fingerprint,
        ],
      );
      if (!saved.rowCount)
        throw new ConflictException(
          "Check the work date, issue and remaining package quantity.",
        );
      await audit(
        db,
        access.company_id,
        p,
        actor.id,
        "material.use.recorded",
        id,
        1,
        { issue: v.issue, installed: v.installed, wasted: v.wasted },
      );
      return { id };
    });
  }
  @Post("returns") async returnUnused(
    @Req() req: IncomingMessage,
    @Param("p") p: string,
    @Body() body: unknown,
  ) {
    const actor = await identity(req),
      { operation, ...v } = returnSlip.parse(body);
    const fingerprint = createHash("sha256")
      .update(JSON.stringify(v))
      .digest("hex");
    return transaction(async (db) => {
      const access = await projectCapability(
        db,
        p,
        actor.id,
        "procurement",
        true,
      );
      await db.query(lock, [p]);
      const prior = (
        await db.query(
          "SELECT id,number,fingerprint FROM package_material_returns WHERE project_id=$1 AND actor=$2 AND operation=$3",
          [p, actor.id, operation],
        )
      ).rows[0];
      if (prior) {
        if (prior.fingerprint !== fingerprint)
          throw new ConflictException(
            "This retry differs from the recorded return.",
          );
        return { id: prior.id, number: prior.number };
      }
      const saved = (
        await db.query(
          `INSERT INTO package_material_returns(id,project_id,number,issue_id,warehouse_code,warehouse_revision,quantity,reference,reason,actor,operation,fingerprint)
        SELECT $1,$2,(SELECT coalesce(max(number),0)+1 FROM package_material_returns WHERE project_id=$2),$3,$4,$5,$6,$7,$8,$9,$10,$11
        FROM package_issue_balances b JOIN current_warehouses w ON w.project_id=b.project_id
        WHERE b.project_id=$2 AND b.issue_id=$3 AND b.remaining>=$6::numeric AND w.code=$4 AND w.revision=$5 AND w.active RETURNING id,number`,
          [
            randomUUID(),
            p,
            v.issue,
            v.warehouse,
            v.warehouseRevision,
            v.quantity,
            v.reference,
            v.reason,
            actor.id,
            operation,
            fingerprint,
          ],
        )
      ).rows[0];
      if (!saved)
        throw new ConflictException(
          "Refresh the unused issue quantity and receiving warehouse revision.",
        );
      await audit(
        db,
        access.company_id,
        p,
        actor.id,
        "stock.returned",
        saved.id,
        1,
        { issue: v.issue, warehouse: v.warehouse, quantity: v.quantity },
      );
      return saved;
    });
  }
  @Post(":id/reverse") async reverse(
    @Req() req: IncomingMessage,
    @Param("p") p: string,
    @Param("id") rawId: string,
    @Body() body: unknown,
  ) {
    const actor = await identity(req),
      id = z.uuid().parse(rawId),
      { reason } = reversal.parse(body);
    return transaction(async (db) => {
      const access = await projectCapability(db, p, actor.id, "procurement");
      await db.query(lock, [p]);
      const item = (
        await db.query(
          `SELECT a.id,r.id reversal,r.actor,r.reason FROM package_material_use a
        LEFT JOIN material_use_reversals r ON r.entry_id=a.id WHERE a.project_id=$1 AND a.id=$2`,
          [p, id],
        )
      ).rows[0];
      if (!item) throw new NotFoundException("Material-use entry unavailable.");
      if (item.reversal) {
        if (item.actor !== actor.id || item.reason !== reason)
          throw new ConflictException(
            "This entry already has a recorded reversal.",
          );
        return { id: item.reversal };
      }
      const reversalId = randomUUID();
      await db.query(
        "INSERT INTO material_use_reversals(id,project_id,entry_id,reason,actor) VALUES($1,$2,$3,$4,$5)",
        [reversalId, p, id, reason, actor.id],
      );
      await audit(
        db,
        access.company_id,
        p,
        actor.id,
        "material.use.reversed",
        id,
        2,
        { reversal: reversalId, reason },
      );
      return { id: reversalId };
    });
  }
}
