import {
  Body,
  ConflictException,
  Controller,
  Get,
  ForbiddenException,
  NotFoundException,
  Param,
  Post,
  Req,
} from "@nestjs/common";
import type { IncomingMessage } from "node:http";
import { createHash } from "node:crypto";
import { z } from "zod";
import { audit, identity, projectCapability, transaction } from "./access.ts";

import { boqItem, csvFile, parseBoqCsv } from "./boq-import.ts";
const version = z.strictObject({
  operation: z.uuid(),
  expectedRevision: z.number().int().nonnegative().max(2147483646),
  currency: z.enum(["AED", "EUR", "GBP", "INR", "USD"]),
  items: z
    .array(boqItem)
    .min(1)
    .max(5000)
    .refine(
      (lines) => new Set(lines.map((line) => line.code)).size === lines.length,
      "Each BOQ item needs a unique code.",
    ),
});
const importInput = version.omit({ items: true }).extend(csvFile.shape);
const pricedLines = `WITH lines AS (
  SELECT entry, ord, round((entry->>'quantity')::numeric * (entry->>'rate')::numeric,2) AS amount
  FROM jsonb_array_elements($1::jsonb) WITH ORDINALITY AS line(entry,ord)
)`;
const history = `SELECT v.id, v.revision, v.currency, v.total, v.author, v.recorded_at,
  a.approved_by, a.approved_at FROM boq_versions v LEFT JOIN boq_approvals a USING (project_id, revision)`;

function assertIndependent(author: string, approver: string) {
  if (author === approver)
    throw new ForbiddenException(
      "Another authorized manager must approve this BOQ revision.",
    );
}

@Controller("v1/projects/:p/boq")
export class BoqController {
  @Get() async list(@Req() req: IncomingMessage, @Param("p") project: string) {
    const actor = await identity(req);
    return transaction(async (db) => {
      await projectCapability(db, project, actor.id, "commercial");
      return (
        await db.query(
          history + " WHERE v.project_id=$1 ORDER BY v.revision DESC",
          [project],
        )
      ).rows;
    });
  }
  @Get(":r") async revision(
    @Req() req: IncomingMessage,
    @Param("p") project: string,
    @Param("r") r: string,
  ) {
    const actor = await identity(req),
      revision = z.coerce.number().int().positive().max(2147483647).parse(r);
    return transaction(async (db) => {
      await projectCapability(db, project, actor.id, "commercial");
      const row = (
        await db.query(
          "SELECT id, revision, currency, items, total FROM boq_versions WHERE project_id=$1 AND revision=$2",
          [project, revision],
        )
      ).rows[0];
      if (!row) throw new NotFoundException("BOQ revision unavailable.");
      return row;
    });
  }
  @Post() async save(
    @Req() req: IncomingMessage,
    @Param("p") project: string,
    @Body() body: unknown,
  ) {
    return this.record(req, project, body, false);
  }
  @Post("import-preview") async preview(
    @Req() req: IncomingMessage,
    @Param("p") project: string,
    @Body() body: unknown,
  ) {
    const actor = await identity(req);
    return transaction(async (db) => {
      await projectCapability(db, project, actor.id, "commercial");
      const { csv } = csvFile.parse(body);
      const items = parseBoqCsv(csv);
      const priced = await db.query(
        pricedLines +
          " SELECT sum(amount)::numeric(32,2)::text AS total FROM lines",
        [JSON.stringify(items)],
      );
      return {
        count: items.length,
        total: priced.rows[0].total,
        sample: items.slice(0, 5),
      };
    });
  }
  @Post("imports") async importCsv(
    @Req() req: IncomingMessage,
    @Param("p") project: string,
    @Body() body: unknown,
  ) {
    return this.record(req, project, body, true);
  }
  private async record(
    req: IncomingMessage,
    project: string,
    body: unknown,
    fromCsv: boolean,
  ) {
    const actor = await identity(req);
    return transaction(async (db) => {
      const access = await projectCapability(
        db,
        project,
        actor.id,
        "commercial",
      );
      const imported = fromCsv ? importInput.parse(body) : null;
      const input = imported
        ? version.parse({
            operation: imported.operation,
            expectedRevision: imported.expectedRevision,
            currency: imported.currency,
            items: parseBoqCsv(imported.csv),
          })
        : version.parse(body);
      const source = imported
        ? {
            filename: imported.filename,
            sha256: createHash("sha256").update(imported.csv).digest("hex"),
            rows: String(input.items.length),
          }
        : undefined;
      const hash = createHash("sha256")
        .update(JSON.stringify(source ? { input, source } : input))
        .digest("hex");
      await db.query(
        "SELECT pg_advisory_xact_lock(hashtextextended($1::uuid::text,5))",
        [project],
      );
      const previous = (
        await db.query(
          "SELECT id,revision,fingerprint,author FROM boq_versions WHERE project_id=$1 AND operation=$2",
          [project, input.operation],
        )
      ).rows[0];
      if (previous) {
        if (previous.fingerprint !== hash || previous.author !== actor.id)
          throw new ConflictException("Operation already used.");
        return { id: previous.id, revision: previous.revision };
      }
      const latest = (
        await db.query(
          "SELECT revision,currency FROM boq_versions WHERE project_id=$1 ORDER BY revision DESC LIMIT 1",
          [project],
        )
      ).rows[0];
      if (input.expectedRevision !== (latest?.revision ?? 0))
        throw new ConflictException("Refresh the current BOQ before saving.");
      if (latest && latest.currency !== input.currency)
        throw new ConflictException(
          "Use the currency established for this BOQ.",
        );
      // Numeric arithmetic and rounding happen once per line in the database.
      // JSON money and quantities are strings so clients retain full precision.
      const saved = (
        await db.query(
          pricedLines +
            ` INSERT INTO boq_versions(project_id,revision,currency,items,total,operation,fingerprint,author)
        SELECT $2,$3,$4,jsonb_agg(entry || jsonb_build_object('amount',amount::text) ORDER BY ord),
          sum(amount),$5,$6,$7 FROM lines RETURNING id,revision`,
          [
            JSON.stringify(input.items),
            project,
            input.expectedRevision + 1,
            input.currency,
            input.operation,
            hash,
            actor.id,
          ],
        )
      ).rows[0];
      await audit(
        db,
        access.company_id,
        project,
        actor.id,
        source ? "boq.imported" : "boq.revised",
        saved.id,
        saved.revision,
        source,
      );
      return saved;
    });
  }
  @Post(":r/approve") async approve(
    @Req() req: IncomingMessage,
    @Param("p") project: string,
    @Param("r") r: string,
  ) {
    const actor = await identity(req),
      revision = z.coerce.number().int().positive().max(2147483647).parse(r);
    return transaction(async (db) => {
      const access = await projectCapability(
        db,
        project,
        actor.id,
        "commercial",
      );
      await db.query(
        "SELECT pg_advisory_xact_lock(hashtextextended($1::uuid::text,5))",
        [project],
      );
      const previous = (
        await db.query(
          "SELECT a.revision,a.approved_by,v.author FROM boq_approvals a JOIN boq_versions v USING(project_id,revision) WHERE a.project_id=$1 AND a.revision=$2",
          [project, revision],
        )
      ).rows[0];
      if (previous) {
        assertIndependent(previous.author, actor.id);
        return {
          revision: previous.revision,
          approved_by: previous.approved_by,
        };
      }
      const latest = (
        await db.query(
          "SELECT id,revision,author FROM boq_versions WHERE project_id=$1 ORDER BY revision DESC LIMIT 1",
          [project],
        )
      ).rows[0];
      if (!latest) throw new NotFoundException("BOQ unavailable.");
      if (latest.revision !== revision)
        throw new ConflictException(
          "Only the current revision can be approved.",
        );
      assertIndependent(latest.author, actor.id);
      const approval = (
        await db.query(
          "INSERT INTO boq_approvals(project_id,revision,approved_by) VALUES($1,$2,$3) RETURNING revision,approved_by",
          [project, revision, actor.id],
        )
      ).rows[0];
      await audit(
        db,
        access.company_id,
        project,
        actor.id,
        "boq.approved",
        latest.id,
        revision,
      );
      return approval;
    });
  }
}
