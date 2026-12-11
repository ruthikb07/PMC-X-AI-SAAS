import {
  Body,
  ConflictException,
  Controller,
  Get,
  Param,
  Post,
  Req,
} from "@nestjs/common";
import { createHash, randomUUID } from "node:crypto";
import type { IncomingMessage } from "node:http";
import { z } from "zod";
import { audit, identity, projectCapability, transaction } from "./access.ts";

const issue = z.strictObject({
  requisition: z.uuid(),
  operation: z.uuid(),
  closingDate: z.iso.date(),
  instructions: z.string().trim().min(1).max(3000),
  recipients: z
    .array(
      z.strictObject({
        supplier: z.uuid(),
        revision: z.number().int().positive(),
      }),
    )
    .min(1)
    .max(100)
    .refine(
      (rows) => new Set(rows.map((r) => r.supplier)).size === rows.length,
      "Select each supplier once.",
    ),
});
const currentSuppliers = `SELECT DISTINCT ON (s.id) s.id,s.code,r.name,r.contact_email,r.active,r.revision
  FROM suppliers s JOIN supplier_revisions r ON (r.project_id,r.supplier_id)=(s.project_id,s.id)
  WHERE s.project_id=$1 ORDER BY s.id,r.revision DESC`;
const eligibleDemand = `SELECT q.id,q.number,q.revision,q.purpose,q.required_by::text
  FROM material_requisitions q JOIN requisition_reviews v ON v.requisition_id=q.id AND v.decision='approved'
  WHERE q.project_id=$1 AND NOT EXISTS(SELECT 1 FROM requisition_lines l JOIN current_project_materials m
    ON (m.project_id,m.id)=(l.project_id,l.material_id) WHERE l.requisition_id=q.id AND (NOT m.active OR m.revision<>l.material_revision))`;

@Controller("v1/projects/:p/rfqs")
export class QuotationRequestsController {
  @Get() async register(@Req() req: IncomingMessage, @Param("p") p: string) {
    const u = await identity(req);
    return transaction(async (db) => {
      await db.query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ");
      await projectCapability(db, p, u.id, "procurement");
      const suppliers = (
        await db.query(
          "SELECT * FROM (" +
            currentSuppliers +
            ") s WHERE active ORDER BY code",
          [p],
        )
      ).rows;
      const demand = (
        await db.query(
          eligibleDemand + " ORDER BY q.number DESC,q.revision DESC",
          [p],
        )
      ).rows;
      const issued = (
        await db.query(
          `SELECT e.id,e.number,e.closing_date::text,e.instructions,e.issued_at,u.name issuer,
        q.number request_number,q.revision request_revision,q.purpose,q.required_by::text,k.name package,
        (SELECT jsonb_agg(jsonb_build_object('id',s.id,'code',s.code,'name',r.name,'contact',r.contact_email,'revision',r.revision) ORDER BY s.code)
          FROM quotation_recipients c JOIN suppliers s ON s.id=c.supplier_id JOIN supplier_revisions r
            ON (r.project_id,r.supplier_id,r.revision)=(c.project_id,c.supplier_id,c.supplier_revision) WHERE c.enquiry_id=e.id) recipients,
        (SELECT jsonb_agg(jsonb_build_object('id',m.id,'code',m.code,'name',r.name,'specification',r.specification,'unit',m.unit,
          'revision',r.revision,'quantity',l.quantity::text) ORDER BY m.code) FROM requisition_lines l JOIN materials m ON m.id=l.material_id
          JOIN material_revisions r ON (r.project_id,r.material_id,r.revision)=(l.project_id,l.material_id,l.material_revision)
          WHERE l.requisition_id=e.requisition_id) lines
        FROM quotation_requests e JOIN material_requisitions q ON q.id=e.requisition_id JOIN packages k ON k.id=q.package_id
        JOIN "user" u ON u.id=e.issuer WHERE e.project_id=$1 ORDER BY e.number DESC`,
          [p],
        )
      ).rows;
      return { suppliers, demand, issued };
    });
  }
  @Post() async issue(
    @Req() req: IncomingMessage,
    @Param("p") p: string,
    @Body() raw: unknown,
  ) {
    const u = await identity(req),
      { operation, ...v } = issue.parse(raw);
    v.recipients.sort((a, b) => a.supplier.localeCompare(b.supplier));
    const digest = createHash("sha256").update(JSON.stringify(v)).digest("hex");
    return transaction(async (db) => {
      const ac = await projectCapability(db, p, u.id, "procurement");
      // Material and supplier writers take these same locks. Keep this order for combined changes.
      await db.query(
        "SELECT pg_advisory_xact_lock(hashtextextended($1::uuid::text,14))",
        [p],
      );
      await db.query(
        "SELECT pg_advisory_xact_lock(hashtextextended($1::uuid::text,16))",
        [p],
      );
      const prior = (
        await db.query(
          "SELECT id,number,fingerprint FROM quotation_requests WHERE project_id=$1 AND issuer=$2 AND operation=$3",
          [p, u.id, operation],
        )
      ).rows[0];
      if (prior) {
        if (prior.fingerprint !== digest)
          throw new ConflictException(
            "This operation issued different enquiry terms.",
          );
        return { id: prior.id, number: prior.number };
      }
      const demand = await db.query(
        eligibleDemand +
          " AND q.id=$2 AND $3::date >= (now() AT TIME ZONE 'UTC')::date",
        [p, v.requisition, v.closingDate],
      );
      if (!demand.rowCount)
        throw new ConflictException(
          "Select approved demand with current specifications and a closing date of today or later.",
        );
      const id = randomUUID();
      const selected = await db.query(
        `INSERT INTO quotation_recipients(project_id,enquiry_id,supplier_id,supplier_revision)
        SELECT $1,$2,s.id,s.revision FROM (${currentSuppliers}) s JOIN jsonb_to_recordset($3::jsonb)
        target(supplier uuid,revision integer) ON (s.id,s.revision)=(target.supplier,target.revision) WHERE s.active`,
        [p, id, JSON.stringify(v.recipients)],
      );
      if (selected.rowCount !== v.recipients.length)
        throw new ConflictException(
          "A supplier changed or is unavailable. Refresh before issuing.",
        );
      const { rows } = await db.query(
        `INSERT INTO quotation_requests(id,project_id,number,requisition_id,closing_date,instructions,issuer,operation,fingerprint)
        SELECT $2,$1,coalesce(max(number),0)+1,$3,$4,$5,$6,$7,$8 FROM quotation_requests WHERE project_id=$1 RETURNING id,number`,
        [
          p,
          id,
          v.requisition,
          v.closingDate,
          v.instructions,
          u.id,
          operation,
          digest,
        ],
      );
      await audit(db, ac.company_id, p, u.id, "rfq.issued", id, 1, {
        requisition: v.requisition,
      });
      return rows[0];
    });
  }
}
