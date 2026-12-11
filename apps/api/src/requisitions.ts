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
import { createHash, randomUUID } from "node:crypto";
import type { IncomingMessage } from "node:http";
import { z } from "zod";
import { audit, identity, projectCapability, transaction } from "./access.ts";
import { boqItem } from "./boq-import.ts";
const line = z.strictObject({
  material: z.uuid(),
  revision: z.number().int().positive(),
  quantity: boqItem.shape.quantity,
});
const submit = z.strictObject({
  operation: z.uuid(),
  replaces: z.uuid().optional(),
  package: z.uuid(),
  requiredBy: z.iso.date(),
  purpose: z.string().trim().min(1).max(1500),
  lines: z
    .array(line)
    .min(1)
    .max(200)
    .refine(
      (ls) => new Set(ls.map((l) => l.material)).size === ls.length,
      "Use each material once per request.",
    ),
});
const review = z
  .strictObject({
    decision: z.enum(["approved", "returned"]),
    reason: z.string().trim().max(1000),
  })
  .refine(
    (v) => v.decision === "approved" || v.reason.length > 0,
    "Explain the correction needed.",
  );
const lock =
  "SELECT pg_advisory_xact_lock(hashtextextended($1::uuid::text,14))";
@Controller("v1/projects/:p/requisitions")
export class RequisitionsController {
  @Get() async list(@Req() req: IncomingMessage, @Param("p") p: string) {
    const u = await identity(req);
    return transaction(async (db) => {
      await db.query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ");
      const ac = await projectCapability(db, p, u.id, "procurement", true);
      const packages = (
        await db.query(
          "SELECT id,name FROM packages WHERE project_id=$1 ORDER BY name,id",
          [p],
        )
      ).rows;
      const materials = (
        await db.query(
          "SELECT * FROM current_project_materials WHERE project_id=$1 AND active ORDER BY code",
          [p],
        )
      ).rows;
      const records = (
        await db.query(
          `SELECT r.id,r.number,r.revision,r.package_id,k.name package,r.required_by::text,r.purpose,r.submitted_at,
       r.requester=$2 own,u.name requester,coalesce(v.decision,'submitted') status,v.reason,v.reviewed_at,a.name reviewer,
       exists(SELECT 1 FROM material_requisitions n WHERE n.replaces=r.id) replaced,
       jsonb_agg(jsonb_build_object('material',m.id,'code',m.code,'name',mr.name,'unit',m.unit,'specification',mr.specification,
       'revision',l.material_revision,'quantity',l.quantity::text,'current',cm.active AND cm.revision=l.material_revision) ORDER BY m.code) lines
       FROM material_requisitions r JOIN packages k ON k.id=r.package_id JOIN "user" u ON u.id=r.requester
       JOIN requisition_lines l ON l.requisition_id=r.id JOIN materials m ON m.id=l.material_id
       JOIN material_revisions mr ON (mr.project_id,mr.material_id,mr.revision)=(l.project_id,l.material_id,l.material_revision)
       JOIN current_project_materials cm ON cm.id=m.id LEFT JOIN requisition_reviews v ON v.requisition_id=r.id
       LEFT JOIN "user" a ON a.id=v.reviewer WHERE r.project_id=$1 AND ($3 OR r.requester=$2)
       GROUP BY r.id,k.name,u.name,v.decision,v.reason,v.reviewed_at,a.name ORDER BY r.number DESC,r.revision DESC`,
          [p, u.id, hasCapability(ac.role, "procurement")],
        )
      ).rows;
      return { packages, materials, records };
    });
  }
  @Post() async submit(
    @Req() req: IncomingMessage,
    @Param("p") p: string,
    @Body() body: unknown,
  ) {
    const u = await identity(req),
      { operation, ...v } = submit.parse(body),
      fingerprint = createHash("sha256")
        .update(JSON.stringify(v))
        .digest("hex");
    return transaction(async (db) => {
      const ac = await projectCapability(db, p, u.id, "procurement", true);
      await db.query(lock, [p]);
      const old = (
        await db.query(
          "SELECT id,number,revision,fingerprint FROM material_requisitions WHERE project_id=$1 AND requester=$2 AND operation=$3",
          [p, u.id, operation],
        )
      ).rows[0];
      if (old) {
        if (old.fingerprint !== fingerprint)
          throw new ConflictException(
            "Operation already used for another requisition.",
          );
        return { id: old.id, number: old.number, revision: old.revision };
      }
      let number: number,
        revision = 1;
      if (v.replaces) {
        const prior = (
          await db.query(
            `SELECT r.number,r.revision,v.decision FROM material_requisitions r LEFT JOIN requisition_reviews v ON v.requisition_id=r.id
       WHERE r.project_id=$1 AND r.id=$2 AND r.requester=$3`,
            [p, v.replaces, u.id],
          )
        ).rows[0];
        if (!prior)
          throw new NotFoundException("Original requisition unavailable.");
        if (prior.decision !== "returned")
          throw new ConflictException(
            "Only a returned request can be revised.",
          );
        number = prior.number;
        revision = prior.revision + 1;
      } else {
        number = (
          await db.query(
            "SELECT coalesce(max(number),0)+1 number FROM material_requisitions WHERE project_id=$1",
            [p],
          )
        ).rows[0].number;
      }
      const id = randomUUID();
      const saved = await db.query(
        `INSERT INTO requisition_lines(project_id,requisition_id,material_id,material_revision,quantity)
       SELECT m.project_id,$2,m.id,m.revision,l.quantity FROM current_project_materials m
       JOIN jsonb_to_recordset($3::jsonb) l(material uuid,revision int,quantity numeric) ON (m.id,m.revision)=(l.material,l.revision)
       WHERE m.project_id=$1 AND m.active`,
        [p, id, JSON.stringify(v.lines)],
      );
      if (saved.rowCount !== v.lines.length)
        throw new ConflictException(
          "Select the current active revision of every material.",
        );
      await db.query(
        `INSERT INTO material_requisitions(id,project_id,number,revision,replaces,package_id,required_by,purpose,requester,operation,fingerprint)
       VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
        [
          id,
          p,
          number,
          revision,
          v.replaces ?? null,
          v.package,
          v.requiredBy,
          v.purpose,
          u.id,
          operation,
          fingerprint,
        ],
      );
      await audit(
        db,
        ac.company_id,
        p,
        u.id,
        "requisition.submitted",
        id,
        revision,
        { number: String(number) },
      );
      return { id, number, revision };
    });
  }
  @Post(":id/review") async decide(
    @Req() req: IncomingMessage,
    @Param("p") p: string,
    @Param("id") raw: string,
    @Body() body: unknown,
  ) {
    const u = await identity(req),
      id = z.uuid().parse(raw),
      v = review.parse(body);
    return transaction(async (db) => {
      const ac = await projectCapability(db, p, u.id, "procurement");
      await db.query(lock, [p]);
      const record = (
        await db.query(
          "SELECT requester,revision FROM material_requisitions WHERE project_id=$1 AND id=$2",
          [p, id],
        )
      ).rows[0];
      if (!record) throw new NotFoundException("Requisition unavailable.");
      if (record.requester === u.id)
        throw new ForbiddenException(
          "A different project manager must review the request.",
        );
      const prior = (
        await db.query(
          "SELECT reviewer,decision,reason FROM requisition_reviews WHERE requisition_id=$1",
          [id],
        )
      ).rows[0];
      if (prior) {
        if (
          prior.reviewer !== u.id ||
          prior.decision !== v.decision ||
          prior.reason !== v.reason
        )
          throw new ConflictException(
            "A different decision is already recorded.",
          );
      } else {
        if (v.decision === "approved") {
          const outdated = await db.query(
            "SELECT 1 FROM requisition_lines l JOIN current_project_materials m ON m.id=l.material_id WHERE l.requisition_id=$1 AND (NOT m.active OR m.revision<>l.material_revision) LIMIT 1",
            [id],
          );
          if (outdated.rowCount)
            throw new ConflictException(
              "Material specifications changed. Return this request for revision.",
            );
        }
        await db.query(
          "INSERT INTO requisition_reviews(project_id,requisition_id,requester,reviewer,decision,reason) VALUES($1,$2,$3,$4,$5,$6)",
          [p, id, record.requester, u.id, v.decision, v.reason],
        );
        await audit(
          db,
          ac.company_id,
          p,
          u.id,
          "requisition." + v.decision,
          id,
          record.revision,
        );
      }
      return { id, status: v.decision };
    });
  }
}
