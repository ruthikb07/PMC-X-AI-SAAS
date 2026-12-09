import {
  Body,
  ConflictException,
  Controller,
  Get,
  Header,
  NotFoundException,
  Param,
  Post,
  Req,
  StreamableFile,
} from "@nestjs/common";
import { createHash } from "node:crypto";
import type { IncomingMessage } from "node:http";
import type { PoolClient } from "pg";
import { z } from "zod";
import { audit, identity, projectAccess, transaction } from "./access.ts";
import { fieldReadableDocument } from "./document-visibility.ts";
import { requireExternalExports } from "./export-policy.ts";
import { qualityOperation } from "./quality-operation.ts";
import { readPhoto } from "./storage.ts";
import { pdfWorker } from "./pdf-worker.ts";

const hash = z.string().regex(/^[a-f0-9]{64}$/);
const issue = z.strictObject({
  operation: z.uuid(),
  contractorId: z.uuid(),
  contractorRevision: z.int().positive(),
  documentId: z.uuid(),
  revision: z.int().positive(),
  codeHash: hash,
});
const claim = z.strictObject({ code: hash });
const receipt = z.strictObject({ digest: hash });
const withdrawal = z.strictObject({
  reason: z.string().trim().min(1).max(500),
});
const columns =
  "id,project_name,document_name,revision,contractor_name,page_count,status";
const active = (status: string) =>
  status === "active" || status === "acknowledged";

async function lockCopy(db: PoolClient, id: string) {
  await db.query(
    "SELECT id FROM contractor_drawing_copies WHERE id=$1 FOR UPDATE",
    [z.uuid().parse(id)],
  );
}
async function holderCopy(
  db: PoolClient,
  id: string,
  user: { id: string; email: string },
) {
  const row = (
    await db.query(
      "SELECT * FROM contractor_drawing_register WHERE id=$1 AND holder=$2 AND recipient_email=lower($3)",
      [z.uuid().parse(id), user.id, user.email],
    )
  ).rows[0];
  if (!row) throw new NotFoundException("Drawing unavailable.");
  if (!active(row.status))
    throw new ConflictException("This contractor copy is no longer active.");
  return row;
}

@Controller("v1/projects/:p/contractor-copies")
export class ContractorCopyController {
  @Get()
  @Header("Cache-Control", "private, no-store")
  async list(@Req() req: IncomingMessage, @Param("p") p: string) {
    const u = await identity(req);
    return transaction(async (db) => {
      await projectAccess(db, p, u.id, true);
      return (
        await db.query(
          "SELECT " +
            columns +
            ", recipient_email FROM contractor_drawing_register WHERE project_id=$1 ORDER BY issued_at DESC,id",
          [p],
        )
      ).rows;
    });
  }

  @Post()
  async issue(
    @Req() req: IncomingMessage,
    @Param("p") p: string,
    @Body() body: unknown,
  ) {
    const u = await identity(req),
      v = issue.parse(body);
    return transaction(async (db) => {
      const access = await projectAccess(db, p, u.id, true);
      await requireExternalExports(db, access.company_id);
      const op = await qualityOperation(
        db,
        "contractor_drawing_copies",
        p,
        u.id,
        v.operation,
        v,
      );
      if (op.existing) return op.existing;
      const row = (
        await db.query(
          `INSERT INTO contractor_drawing_copies(project_id,contractor_id,contractor_revision,document_id,revision,actor,operation,fingerprint,code_hash)
         SELECT $1,r.contractor_id,r.revision,d.id,dr.revision,$6,$7,$8,$9
         FROM contractor_revisions r JOIN documents d ON d.project_id=r.project_id
         JOIN document_revisions dr ON dr.document_id=d.id
         WHERE r.project_id=$1 AND r.contractor_id=$2 AND r.revision=$3 AND r.active AND trim(r.contact_email)<>''
         AND d.id=$4 AND dr.revision=$5 AND ${fieldReadableDocument}
         AND NOT EXISTS(SELECT 1 FROM contractor_revisions n WHERE n.project_id=r.project_id AND n.contractor_id=r.contractor_id AND n.revision>r.revision)
         AND NOT EXISTS(SELECT 1 FROM document_revisions n WHERE n.document_id=d.id AND n.revision>dr.revision)
         AND NOT EXISTS(SELECT 1 FROM current_project_archive_state a WHERE a.project_id=d.project_id AND a.archived)
         RETURNING id`,
          [
            p,
            v.contractorId,
            v.contractorRevision,
            v.documentId,
            v.revision,
            u.id,
            v.operation,
            op.fingerprint,
            v.codeHash,
          ],
        )
      ).rows[0];
      if (!row)
        throw new ConflictException(
          "Choose an active contractor with an email and a current shareable project drawing.",
        );
      await audit(
        db,
        access.company_id,
        p,
        u.id,
        "contractor-copy.issued",
        row.id,
      );
      return row;
    });
  }
  @Post(":id/withdraw")
  async withdraw(
    @Req() req: IncomingMessage,
    @Param("p") p: string,
    @Param("id") id: string,
    @Body() body: unknown,
  ) {
    const u = await identity(req),
      v = withdrawal.parse(body);
    return transaction(async (db) => {
      const access = await projectAccess(db, p, u.id, true);
      const row = (
        await db.query(
          "SELECT id FROM contractor_drawing_copies WHERE project_id=$1 AND id=$2 FOR UPDATE",
          [p, z.uuid().parse(id)],
        )
      ).rows[0];
      if (!row) throw new NotFoundException();
      const previous = (
        await db.query(
          "SELECT actor,reason FROM contractor_drawing_events WHERE copy_id=$1 AND action='withdrawn'",
          [id],
        )
      ).rows[0];
      if (previous) {
        if (previous.actor !== u.id || previous.reason !== v.reason)
          throw new ConflictException("Withdrawal already recorded.");
        return row;
      }
      await db.query(
        "INSERT INTO contractor_drawing_events(copy_id,action,actor,reason) VALUES($1,'withdrawn',$2,$3)",
        [id, u.id, v.reason],
      );
      await audit(
        db,
        access.company_id,
        p,
        u.id,
        "contractor-copy.withdrawn",
        id,
      );
      return row;
    });
  }
}

@Controller("v1/contractor-inbox")
export class ContractorInboxController {
  @Get()
  @Header("Cache-Control", "private, no-store")
  async list(@Req() req: IncomingMessage) {
    const u = await identity(req);
    return transaction(
      async (db) =>
        (
          await db.query(
            "SELECT " +
              columns +
              ",digest FROM contractor_drawing_register WHERE holder=$1 AND recipient_email=lower($2) ORDER BY issued_at DESC,id",
            [u.id, u.email],
          )
        ).rows,
    );
  }
  @Post("claim")
  async claim(@Req() req: IncomingMessage, @Body() body: unknown) {
    const u = await identity(req),
      v = claim.parse(body);
    const codeHash = createHash("sha256").update(v.code).digest("hex");
    return transaction(async (db) => {
      const copy = (
        await db.query(
          "SELECT id FROM contractor_drawing_copies WHERE code_hash=$1 FOR UPDATE",
          [codeHash],
        )
      ).rows[0];
      if (!copy) throw new NotFoundException("Invitation unavailable.");
      const row = (
        await db.query(
          `SELECT c.* FROM contractor_drawing_register c WHERE id=$1 AND recipient_email=lower($2)
        AND NOT EXISTS(SELECT 1 FROM members m WHERE m.project_id=c.project_id AND m.user_id=$3 AND m.revoked_at IS NOT NULL)`,
          [copy.id, u.email, u.id],
        )
      ).rows[0];
      if (!row || (row.holder && row.holder !== u.id))
        throw new NotFoundException("Invitation unavailable.");
      if (row.holder === u.id && active(row.status)) return copy;
      if (row.status !== "invited")
        throw new ConflictException("Invitation is no longer available.");
      await db.query(
        "INSERT INTO contractor_drawing_events(copy_id,action,actor) VALUES($1,'claimed',$2)",
        [copy.id, u.id],
      );
      await audit(
        db,
        row.company_id,
        row.project_id,
        u.id,
        "contractor-copy.claimed",
        copy.id,
      );
      return copy;
    });
  }
  @Get(":id/file")
  @Header("Cache-Control", "private, no-store")
  @Header("X-Content-Type-Options", "nosniff")
  async file(@Req() req: IncomingMessage, @Param("id") id: string) {
    const u = await identity(req);
    const row = await transaction((db) => holderCopy(db, id, u));
    return new StreamableFile(await readPhoto(row.object_key), {
      type: row.media_type,
      disposition: "attachment",
    });
  }
  @Get(":id/file/pages/:page")
  @Header("Cache-Control", "private, no-store")
  async page(
    @Req() req: IncomingMessage,
    @Param("id") id: string,
    @Param("page") raw: string,
  ) {
    const u = await identity(req),
      page = z.coerce.number().int().positive().parse(raw);
    const row = await transaction((db) => holderCopy(db, id, u));
    if (row.media_type !== "application/pdf" || page > row.page_count)
      throw new NotFoundException("Page unavailable.");
    return new StreamableFile(
      await pdfWorker(await readPhoto(row.object_key), page),
      { type: "image/png" },
    );
  }
  @Post(":id/receipt")
  async receipt(
    @Req() req: IncomingMessage,
    @Param("id") id: string,
    @Body() body: unknown,
  ) {
    const u = await identity(req),
      v = receipt.parse(body);
    return transaction(async (db) => {
      await lockCopy(db, id);
      const row = await holderCopy(db, id, u);
      if (v.digest !== row.digest)
        throw new ConflictException(
          "Receipt does not match the issued revision.",
        );
      if (row.status !== "acknowledged") {
        await db.query(
          "INSERT INTO contractor_drawing_events(copy_id,action,actor,digest) VALUES($1,'receipt',$2,$3)",
          [id, u.id, v.digest],
        );
        await audit(
          db,
          row.company_id,
          row.project_id,
          u.id,
          "contractor-copy.acknowledged",
          id,
        );
      }
      return { id };
    });
  }
}
