import {
  Body,
  ConflictException,
  Controller,
  Get,
  Param,
  Post,
  Req,
} from "@nestjs/common";
import type { IncomingMessage } from "node:http";
import { createHash } from "node:crypto";
import { z } from "zod";
import { audit, identity, projectAccess, transaction } from "./access.ts";

const entry = z
  .strictObject({
    operation: z.uuid(),
    expectedRevision: z.int().min(0).max(2147483646),
    code: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^[A-Z0-9][A-Z0-9._-]{0,39}$/),
    asset: z.string().trim().min(1).max(200),
    issuer: z.string().trim().min(1).max(200),
    issuerReference: z.string().trim().max(180),
    location: z.uuid().nullable(),
    startsOn: z.iso.date(),
    endsOn: z.iso.date().nullable(),
    coverage: z.string().trim().min(1).max(3000),
    claimInstructions: z.string().trim().max(2000),
    document: z.uuid(),
    documentRevision: z.int().positive(),
    archived: z.boolean(),
    reason: z.string().trim().min(1).max(600),
  })
  .refine(
    (v) => v.endsOn === null || v.endsOn >= v.startsOn,
    "End date precedes the start date.",
  );
@Controller("v1/projects/:p/warranties")
export class WarrantiesController {
  @Get() async list(@Req() req: IncomingMessage, @Param("p") p: string) {
    const user = await identity(req);
    return transaction(async (db) => {
      await projectAccess(db, p, user.id);
      return (
        await db.query(
          `WITH records AS (
        SELECT w.*,max(revision) OVER(PARTITION BY project_id,code) AS latest FROM warranty_revisions w WHERE project_id=$1
      )
      SELECT w.code,w.revision,w.revision=w.latest AS current,w.asset,w.issuer,w.issuer_reference,
        w.location_id,l.name AS location,w.starts_on::text,w.ends_on::text,w.coverage,w.claim_instructions,
        w.document_id,w.document_revision,source.page_count AS document_pages,d.name AS document_name,(SELECT max(revision) FROM document_revisions WHERE document_id=d.id) AS latest_document_revision,
        w.archived,w.reason,w.recorded_at,u.name AS author,
        CASE WHEN w.archived THEN 'Archived' WHEN w.starts_on>(now() AT TIME ZONE 'UTC')::date THEN 'Upcoming'
          WHEN w.ends_on<(now() AT TIME ZONE 'UTC')::date THEN 'Ended' WHEN w.ends_on IS NULL THEN 'End date unspecified' ELSE 'Within recorded dates' END AS date_status
      FROM records w JOIN documents d ON (d.project_id,d.id)=(w.project_id,w.document_id) AND d.audience='project'
      JOIN document_revisions source ON (source.document_id,source.revision)=(w.document_id,w.document_revision)
      JOIN "user" u ON u.id=w.actor LEFT JOIN locations l ON (l.project_id,l.id)=(w.project_id,w.location_id)
      ORDER BY w.code,w.revision DESC`,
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
      { operation, ...v } = entry.parse(raw);
    const fingerprint = createHash("sha256")
      .update(JSON.stringify(v))
      .digest("hex");
    return transaction(async (db) => {
      const access = await projectAccess(db, p, user.id, true);
      await db.query(
        "SELECT pg_advisory_xact_lock(hashtextextended($1::uuid::text,66))",
        [p],
      );
      const replay = (
        await db.query(
          "SELECT code,revision,fingerprint FROM warranty_revisions WHERE project_id=$1 AND actor=$2 AND operation=$3",
          [p, user.id, operation],
        )
      ).rows[0];
      if (replay) {
        if (replay.fingerprint !== fingerprint)
          throw new ConflictException(
            "This operation recorded different warranty details.",
          );
        return { code: replay.code, revision: replay.revision };
      }
      const revision = v.expectedRevision + 1;
      await db.query(
        `INSERT INTO warranty_revisions(project_id,code,revision,asset,issuer,issuer_reference,location_id,starts_on,ends_on,coverage,claim_instructions,
        document_id,document_revision,archived,reason,actor,operation,fingerprint) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18)`,
        [
          p,
          v.code,
          revision,
          v.asset,
          v.issuer,
          v.issuerReference,
          v.location,
          v.startsOn,
          v.endsOn,
          v.coverage,
          v.claimInstructions,
          v.document,
          v.documentRevision,
          v.archived,
          v.reason,
          user.id,
          operation,
          fingerprint,
        ],
      );
      await audit(
        db,
        access.company_id,
        p,
        user.id,
        "handover.warranty.recorded",
        operation,
        revision,
        { code: v.code },
      );
      return { code: v.code, revision };
    });
  }
}
