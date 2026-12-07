import { Body, Controller, Get, Param, Post, Req } from "@nestjs/common";
import type { IncomingMessage } from "node:http";
import { z } from "zod";
import { audit, identity, projectAccess, transaction } from "./access.ts";
import { qualityOperation } from "./quality-operation.ts";

const evidence = z.strictObject({
  operation: z.uuid(),
  reason: z.string().trim().min(1).max(1000),
  document: z.uuid(),
  documentRevision: z.int().positive(),
});
const certificate = evidence
  .extend({
    code: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^[A-Z0-9][A-Z0-9._-]{0,39}$/),
    expectedRevision: z.int().min(0).max(2147483646),
    title: z.string().trim().min(1).max(200),
    issuer: z.string().trim().min(1).max(200),
    number: z.string().trim().min(1).max(160),
    scope: z.string().trim().min(1).max(2000),
    package: z.uuid().nullable(),
    issuedOn: z.iso.date(),
    expiresOn: z.iso.date().nullable(),
  })
  .refine(
    (v) => v.expiresOn === null || v.expiresOn >= v.issuedOn,
    "Expiry precedes issue.",
  );

@Controller("v1/projects/:p/certificates")
export class CertificatesController {
  @Get() async register(@Req() req: IncomingMessage, @Param("p") p: string) {
    const user = await identity(req);
    return transaction(async (db) => {
      await projectAccess(db, p, user.id);
      return (
        await db.query(
          `SELECT c.id,c.code,c.revision,c.title,c.issuer,c.certificate_number,c.scope,c.package_id,k.name AS work_package,
        c.issued_on::text,c.expires_on::text,c.document_id,c.document_revision,d.name AS document_name,source.page_count AS document_pages,
        notice.page_count AS withdrawal_pages,c.reason,c.recorded_at,u.name AS recorder,
        c.revision=max(c.revision) OVER(PARTITION BY c.code) AS current,
        w.reason AS withdrawal_reason,w.recorded_at AS withdrawn_at,wu.name AS withdrawn_by,w.document_id AS withdrawal_document,
        w.document_revision AS withdrawal_revision,wd.name AS withdrawal_document_name
        FROM handover_certificate_revisions c JOIN "user" u ON u.id=c.actor JOIN documents d ON (d.project_id,d.id)=(c.project_id,c.document_id)
        JOIN document_revisions source ON (source.document_id,source.revision)=(c.document_id,c.document_revision)
        LEFT JOIN packages k ON (k.project_id,k.id)=(c.project_id,c.package_id)
        LEFT JOIN handover_certificate_withdrawals w ON w.revision_id=c.id LEFT JOIN "user" wu ON wu.id=w.actor
        LEFT JOIN documents wd ON (wd.project_id,wd.id)=(w.project_id,w.document_id)
        LEFT JOIN document_revisions notice ON (notice.document_id,notice.revision)=(w.document_id,w.document_revision)
        WHERE c.project_id=$1 ORDER BY c.code,c.revision DESC`,
          [p],
        )
      ).rows;
    });
  }
  @Post() async record(
    @Req() req: IncomingMessage,
    @Param("p") p: string,
    @Body() raw: unknown,
  ) {
    const user = await identity(req),
      v = certificate.parse(raw);
    return transaction(async (db) => {
      const access = await projectAccess(db, p, user.id, true);
      const op = await qualityOperation(
        db,
        "handover_certificate_revisions",
        p,
        user.id,
        v.operation,
        v,
      );
      if (op.existing) return op.existing;
      const row = (
        await db.query(
          `INSERT INTO handover_certificate_revisions(project_id,code,revision,title,issuer,certificate_number,scope,
        package_id,issued_on,expires_on,document_id,document_revision,reason,actor,operation,fingerprint)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16) RETURNING id`,
          [
            p,
            v.code,
            v.expectedRevision + 1,
            v.title,
            v.issuer,
            v.number,
            v.scope,
            v.package,
            v.issuedOn,
            v.expiresOn,
            v.document,
            v.documentRevision,
            v.reason,
            user.id,
            v.operation,
            op.fingerprint,
          ],
        )
      ).rows[0];
      await audit(
        db,
        access.company_id,
        p,
        user.id,
        "handover.certificate.recorded",
        row.id,
        v.expectedRevision + 1,
        { code: v.code },
      );
      return row;
    });
  }
  @Post(":id/withdraw") async withdraw(
    @Req() req: IncomingMessage,
    @Param("p") p: string,
    @Param("id") id: string,
    @Body() raw: unknown,
  ) {
    const user = await identity(req),
      v = evidence.parse(raw);
    z.uuid().parse(id);
    return transaction(async (db) => {
      const access = await projectAccess(db, p, user.id, true);
      const op = await qualityOperation(
        db,
        "handover_certificate_withdrawals",
        p,
        user.id,
        v.operation,
        [id, v],
      );
      if (op.existing) return op.existing;
      const row = (
        await db.query(
          `INSERT INTO handover_certificate_withdrawals(project_id,revision_id,document_id,document_revision,reason,actor,operation,fingerprint)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id`,
          [
            p,
            id,
            v.document,
            v.documentRevision,
            v.reason,
            user.id,
            v.operation,
            op.fingerprint,
          ],
        )
      ).rows[0];
      await audit(
        db,
        access.company_id,
        p,
        user.id,
        "handover.certificate.withdrawn",
        id,
      );
      return row;
    });
  }
}
