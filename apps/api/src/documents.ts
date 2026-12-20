import type { PoolClient } from "pg";
import { pool } from "./config.ts";
import { ImageSlots } from "./image-slots.ts";
import { fieldReadableDocument } from "./document-visibility.ts";
import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Post,
  Param,
  Query,
  Header,
  HttpCode,
  Req,
  StreamableFile,
  ConflictException,
  NotFoundException,
} from "@nestjs/common";
import { createHash } from "node:crypto";
import type { IncomingMessage } from "node:http";
import { z } from "zod";
import {
  audit,
  identity,
  lockMembership,
  projectAccess,
  projectCapability,
  transaction,
} from "./access.ts";
import { pdfWorker } from "./pdf-worker.ts";
import { qualityOperation } from "./quality-operation.ts";
import {
  inspectDrawing,
  saveDrawing,
  readPhoto,
  writeDocumentBytes,
} from "./storage.ts";
import { id } from "../../../packages/contracts/input.ts";
import { searchDocuments } from "./document-search.ts";
// A document can wait for a revision lock, a decoder and remote storage.
// Queue before connecting so dashboard and receipt reads can still run.
// Recheck membership in the transaction after the wait.
const writers = Math.max(1, Math.min(6, (pool.options.max ?? 10) - 2));
const documentSlots = new ImageSlots(writers, 12 - writers, 3000);
async function documentTransaction<T>(run: (db: PoolClient) => Promise<T>) {
  await documentSlots.acquire();
  try {
    return await transaction(run);
  } finally {
    documentSlots.release();
  }
}
const revisionNumber = z.coerce.number().int().positive().max(2147483647);
const classifications = z.enum([
  "general",
  "drawing",
  "work_instruction",
  "specification",
  "submittal",
  "commercial",
]);
const createFolderSchema = z.strictObject({
  operation: id,
  parentFolderId: id.optional(),
  code: z.string().trim().min(1).max(32).toUpperCase(),
  name: z.string().trim().min(1).max(120),
  classification: classifications,
  audience: z.enum(["project", "procurement"]).default("project"),
});
const createFilingSchema = z.strictObject({
  operation: id,
  documentId: id,
  folderId: id,
  classification: classifications,
  discipline: z.string().trim().min(1).max(64),
  tags: z.array(z.string().trim().min(1).max(40)).max(20).default([]),
  managersOnly: z.boolean().default(false),
  note: z.string().trim().min(1).max(1000),
});
const createDistributionSchema = z.strictObject({
  operation: id,
  documentId: id,
  documentRevision: z.number().int().positive(),
  copySeries: z.string().trim().min(1).max(48).toUpperCase(),
  purpose: z.enum(["construction", "work_instruction", "inspection", "record"]),
  instruction: z.string().trim().min(1).max(2000),
  acknowledgeBy: z.iso.date(),
  recipients: z
    .array(z.string().min(1).max(200))
    .min(1)
    .max(100)
    .refine(
      (list) => new Set(list).size === list.length,
      "Choose each controlled copy recipient once.",
    ),
});
const acknowledgeDistributionSchema = z.strictObject({
  operation: id,
  note: z.string().trim().min(1).max(2000),
  verifiedDigest: z
    .string()
    .trim()
    .regex(/^[0-9a-f]{64}$/i)
    .optional(),
});
const withdrawDistributionSchema = z.strictObject({
  operation: id,
  reason: z.string().trim().min(1).max(2000),
});
export const documentFields = {
  name: z.string().trim().min(1).max(140),
  audience: z.enum(["project", "procurement"]).default("project"),
  expectedRevision: z.number().int().nonnegative(),
};
export const encodedDocument = z
  .string()
  .min(12)
  .max(6000000)
  .regex(/^[A-Za-z0-9+/]+={0,2}$/);
const receipt = z.strictObject({
  ...documentFields,
  kind: z.enum(["image", "pdf"]),
  digest: z.string().regex(/^[0-9a-f]{64}$/),
});
const issue = z.union([
  z.strictObject({ ...documentFields, image: encodedDocument }),
  z.strictObject({ ...documentFields, pdf: encodedDocument }),
]);
const fileHeader = z.strictObject({
  ...documentFields,
  v: z.literal(1),
  kind: z.enum(["pdf", "image"]),
});
function parseUpload(req: IncomingMessage, b: unknown) {
  if (!Buffer.isBuffer(b)) return issue.parse(b);
  if (
    req.headers["content-type"]?.split(";")[0].trim().toLowerCase() !==
    "application/octet-stream"
  )
    throw new BadRequestException("Invalid document type.");
  const end = b.subarray(0, 2049).indexOf(10);
  if (end < 1 || b.length - end - 1 > 4_500_000 || b.length === end + 1)
    throw new BadRequestException("Choose a PDF, JPEG or PNG up to 4.5 MB.");
  let header: unknown;
  try {
    header = JSON.parse(
      new TextDecoder("utf-8", { fatal: true }).decode(b.subarray(0, end)),
    );
  } catch {
    throw new BadRequestException("Invalid document details.");
  }
  const { name, expectedRevision, audience, kind } = fileHeader.parse(header);
  const bytes = b.subarray(end + 1);
  const fields = { name, expectedRevision, audience };
  return kind === "pdf"
    ? { ...fields, pdf: bytes }
    : { ...fields, image: bytes };
}

async function inspectPdf(
  project: string,
  pdf: string | Buffer,
  grant?: { actor: string; audience: string },
) {
  const bytes = typeof pdf === "string" ? Buffer.from(pdf, "base64") : pdf;
  const pages = Number(
    (
      await pdfWorker(
        bytes,
        undefined,
        grant ? { ...grant, project } : undefined,
      )
    ).toString("ascii"),
  );
  if (!Number.isInteger(pages) || pages < 1 || pages > 500)
    throw new BadRequestException("Invalid PDF page count.");
  return { bytes, pages };
}
async function savePdf(
  project: string,
  checked: Awaited<ReturnType<typeof inspectPdf>>,
) {
  return {
    ...(await writeDocumentBytes(project, checked.bytes, "pdf")),
    pages: checked.pages,
  };
}
export async function storeDocument(
  project: string,
  input: { pdf: string | Buffer } | { image: string | Buffer },
) {
  if ("image" in input)
    return { ...(await saveDrawing(project, input.image)), pages: null };
  return savePdf(project, await inspectPdf(project, input.pdf));
}

// Release the read transaction before waiting on the PDF reader or image
// decoder. Cap retained inputs even if the database or evidence store stalls.
const issuePdfs = new ImageSlots(12, 0, 0);
async function saveCheckedImage(
  project: string,
  checked: Awaited<ReturnType<typeof inspectDrawing>>,
) {
  return {
    ...(await writeDocumentBytes(project, checked.bytes, checked.format)),
    pages: null,
  };
}
async function inspectBeforeIssue(
  project: string,
  actor: string,
  v: {
    name: string;
    audience: string;
    expectedRevision: number;
  } & ({ pdf: string | Buffer } | { image: string | Buffer }),
) {
  const isPdf = "pdf" in v;
  const eligible = await documentTransaction(async (db) => {
    await projectAccess(db, project, actor, true);
    // A previously issued upload can replay without calling a decoder.
    const last = (
      await db.query(
        "SELECT r.revision,r.media_type FROM documents d JOIN document_revisions r ON r.document_id=d.id AND r.project_id=d.project_id WHERE d.project_id=$1 AND d.name=$2 AND d.audience=$3 ORDER BY r.revision DESC LIMIT 1",
        [project, v.name, v.audience],
      )
    ).rows[0];
    return (
      (last?.revision ?? 0) === v.expectedRevision &&
      (!last || (last.media_type === "application/pdf") === isPdf)
    );
  });
  if (!eligible) return undefined;
  return isPdf
    ? {
        kind: "pdf" as const,
        value: await inspectPdf(project, v.pdf, {
          actor,
          audience: v.audience,
        }),
      }
    : {
        kind: "image" as const,
        value: await inspectDrawing(v.image),
      };
}
@Controller("v1/projects/:p/documents")
export class DocumentsController {
  @Get() async list(
    @Req() req: IncomingMessage,
    @Param("p") p: string,
    @Query("includePdf") raw?: string,
  ) {
    const includePdf =
      z.enum(["true", "false"]).optional().parse(raw) === "true";
    const u = await identity(req);
    return transaction(async (db) => {
      const ac = await projectCapability(db, p, u.id, "issuedDocuments");
      return (
        await db.query(
          "SELECT d.id,d.name,r.revision,r.digest,r.issued_at,r.media_type,r.page_count FROM documents d JOIN document_revisions r ON r.document_id=d.id LEFT JOIN current_document_filings cf ON cf.document_id=d.id WHERE d.project_id=$1 AND d.audience='project' AND (NOT COALESCE(cf.managers_only,false) OR $3) AND ($2 OR r.media_type<>'application/pdf') ORDER BY d.name,r.revision DESC",
          [p, includePdf, ac.role === "manager"],
        )
      ).rows;
    });
  }
  @Get("search")
  @Header("Cache-Control", "private, no-store")
  async search(
    @Req() req: IncomingMessage,
    @Param("p") p: string,
    @Query() query: unknown,
  ) {
    const u = await identity(req);
    return transaction(async (db) => {
      const access = await projectAccess(db, p, u.id);
      return searchDocuments(db, p, access.role === "manager", query);
    });
  }
  @Get("repository")
  @Header("Cache-Control", "private, no-store")
  async repository(@Req() req: IncomingMessage, @Param("p") p: string) {
    const u = await identity(req);
    return transaction(async (db) => {
      await db.query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ");
      const access = await projectAccess(db, p, u.id);
      const manager = access.role === "manager";
      const folders = (
        await db.query(
          `SELECT f.id,f.parent_folder_id,f.code,f.name,f.classification,f.audience,f.created_at,u.name AS creator
           FROM document_folders f JOIN "user" u ON u.id=f.actor
           WHERE f.project_id=$1 AND (f.audience='project' OR $2)
           ORDER BY f.audience,lower(f.code),f.id`,
          [p, manager],
        )
      ).rows;
      const documents = (
        await db.query(
          `SELECT d.id,d.name,d.audience,r.revision AS current_revision,r.digest AS latest_digest,
                  r.media_type,r.page_count,r.issued_at,u.name AS issuer,
                  cf.folder_id,cf.folder_code,cf.folder_name,
                  COALESCE(cf.classification,'general') AS classification,
                  cf.discipline,cf.tags,COALESCE(cf.managers_only,false) AS managers_only,
                  COALESCE(cf.revision,0) AS filing_revision
           FROM documents d
           JOIN LATERAL (
             SELECT revision,digest,media_type,page_count,issued_at,actor
             FROM document_revisions WHERE document_id=d.id ORDER BY revision DESC LIMIT 1
           ) r ON true
           JOIN "user" u ON u.id=r.actor
           LEFT JOIN current_document_filings cf ON cf.document_id=d.id
           WHERE d.project_id=$1 AND (d.audience='project' OR $2) AND (NOT COALESCE(cf.managers_only,false) OR $2)
           ORDER BY lower(d.name),d.id`,
          [p, manager],
        )
      ).rows;
      const distributions = (
        await db.query(
          `SELECT cd.id,cd.document_id,cd.document_name,cd.document_revision,cd.current_revision,
                  cd.copy_series,cd.purpose,cd.instruction,cd.acknowledge_by::text,
                  cd.recipient_count,cd.acknowledged_count,cd.superseded,
                  cd.withdrawn_at,cd.withdrawal_reason,cd.issued_at,issuer.name AS issuer_name,
                  wb.name AS withdrawn_by_name,
                  cd.document_digest, rev.page_count,
                  EXISTS(
                    SELECT 1 FROM controlled_distribution_recipients r
                    WHERE r.distribution_id=cd.id AND r.member_id=$2
                  ) AS addressed_to_viewer,
                  (
                    cd.withdrawn_at IS NULL
                    AND NOT cd.superseded
                    AND EXISTS(
                      SELECT 1 FROM controlled_distribution_recipients r
                      WHERE r.distribution_id=cd.id AND r.member_id=$2
                    )
                    AND NOT EXISTS(
                      SELECT 1 FROM controlled_distribution_events e
                      WHERE e.distribution_id=cd.id AND e.actor=$2 AND e.action='read_receipt'
                    )
                  ) AS can_acknowledge
           FROM controlled_distribution_register cd
           JOIN documents d ON d.id=cd.document_id
           JOIN document_revisions rev ON rev.document_id=d.id AND rev.revision=cd.document_revision
           LEFT JOIN current_document_filings cf ON cf.document_id=cd.document_id
           JOIN "user" issuer ON issuer.id=cd.actor
           LEFT JOIN "user" wb ON wb.id=cd.withdrawn_by
           WHERE cd.project_id=$1
             AND (
               $3
               OR (
                 (d.audience='project' AND NOT COALESCE(cf.managers_only,false))
                 AND EXISTS(SELECT 1 FROM controlled_distribution_recipients r WHERE r.distribution_id=cd.id AND r.member_id=$2)
               )
             )
           ORDER BY cd.issued_at DESC,cd.id`,
          [p, u.id, manager],
        )
      ).rows;
      const distributionIds = distributions.map((x) => x.id);
      const recipients = distributionIds.length
        ? (
            await db.query(
              `SELECT r.distribution_id,r.member_id,r.copy_label,u.name,
                      (m.revoked_at IS NULL) AS active,
                      e.recorded_at AS acknowledged_at,e.note,e.verified_digest
               FROM controlled_distribution_recipients r
               JOIN "user" u ON u.id=r.member_id
               JOIN members m ON m.project_id=r.project_id AND m.user_id=r.member_id
               LEFT JOIN controlled_distribution_events e ON e.distribution_id=r.distribution_id AND e.actor=r.member_id AND e.action='read_receipt'
               WHERE r.project_id=$1 AND r.distribution_id=ANY($2::uuid[])
               ORDER BY r.distribution_id,r.copy_label,u.name`,
              [p, distributionIds],
            )
          ).rows
        : [];
      const members = manager
        ? (
            await db.query(
              `SELECT m.user_id AS id,u.name,m.role
               FROM members m JOIN "user" u ON u.id=m.user_id
               WHERE m.project_id=$1 AND m.revoked_at IS NULL
               ORDER BY u.name,m.user_id`,
              [p],
            )
          ).rows
        : [];
      return {
        viewer: u.id,
        manager,
        folders,
        documents,
        distributions,
        recipients,
        members,
      };
    });
  }
  @Post("folders")
  async createFolder(
    @Req() req: IncomingMessage,
    @Param("p") p: string,
    @Body() b: unknown,
  ) {
    const u = await identity(req),
      v = createFolderSchema.parse(b);
    return transaction(async (db) => {
      await lockMembership(db, p);
      const ac = await projectAccess(db, p, u.id, true);
      const op = await qualityOperation(
        db,
        "document_folders",
        p,
        u.id,
        v.operation,
        v,
      );
      if (op.existing) return op.existing;
      const row = (
        await db.query(
          `INSERT INTO document_folders(project_id,parent_folder_id,code,name,classification,audience,actor,operation,fingerprint)
           VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id`,
          [
            p,
            v.parentFolderId ?? null,
            v.code,
            v.name,
            v.classification,
            v.audience,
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
        "document.folder.created",
        row.id,
      );
      return row;
    });
  }
  @Post("filing")
  async fileDocument(
    @Req() req: IncomingMessage,
    @Param("p") p: string,
    @Body() b: unknown,
  ) {
    const u = await identity(req),
      v = createFilingSchema.parse(b);
    return transaction(async (db) => {
      await lockMembership(db, p);
      const ac = await projectAccess(db, p, u.id, true);
      const op = await qualityOperation(
        db,
        "document_filings",
        p,
        u.id,
        v.operation,
        v,
      );
      if (op.existing) return op.existing;
      const revRes = (
        await db.query(
          "SELECT COALESCE(max(revision),0)::integer AS rev FROM document_filings WHERE project_id=$1 AND document_id=$2",
          [p, v.documentId],
        )
      ).rows[0];
      const nextRev = Number(revRes?.rev ?? 0) + 1;
      const row = (
        await db.query(
          `INSERT INTO document_filings(project_id,document_id,revision,folder_id,classification,discipline,tags,managers_only,note,actor,operation,fingerprint)
           VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) RETURNING id,revision`,
          [
            p,
            v.documentId,
            nextRev,
            v.folderId,
            v.classification,
            v.discipline,
            v.tags,
            v.managersOnly,
            v.note,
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
        "document.filed",
        v.documentId,
        nextRev,
      );
      return row;
    });
  }
  @Post("controlled-distributions")
  async distributeControlled(
    @Req() req: IncomingMessage,
    @Param("p") p: string,
    @Body() b: unknown,
  ) {
    const u = await identity(req),
      v = createDistributionSchema.parse(b);
    return transaction(async (db) => {
      await lockMembership(db, p);
      const ac = await projectAccess(db, p, u.id, true);
      const op = await qualityOperation(
        db,
        "controlled_distributions",
        p,
        u.id,
        v.operation,
        v,
      );
      if (op.existing) return op.existing;
      const row = (
        await db.query(
          `INSERT INTO controlled_distributions(project_id,document_id,document_revision,copy_series,purpose,instruction,acknowledge_by,recipient_count,actor,operation,fingerprint)
           VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING id`,
          [
            p,
            v.documentId,
            v.documentRevision,
            v.copySeries,
            v.purpose,
            v.instruction,
            v.acknowledgeBy,
            v.recipients.length,
            u.id,
            v.operation,
            op.fingerprint,
          ],
        )
      ).rows[0];
      let index = 1;
      for (const member of v.recipients) {
        const label = v.copySeries + "-" + String(index++).padStart(2, "0");
        await db.query(
          `INSERT INTO controlled_distribution_recipients(project_id,distribution_id,member_id,copy_label)
           VALUES($1,$2,$3,$4)`,
          [p, row.id, member, label.slice(0, 32)],
        );
      }
      await audit(
        db,
        ac.company_id,
        p,
        u.id,
        "document.controlled-distribution.issued",
        row.id,
      );
      return row;
    });
  }
  private async activeCopy(req: IncomingMessage, p: string, dist: string) {
    const u = await identity(req);
    id.parse(dist);
    return transaction(async (db) => {
      const ac = await projectAccess(db, p, u.id);
      const row = (
        await db.query(
          `SELECT cd.withdrawn_at, cd.superseded, r.media_type, r.object_key, r.page_count
         FROM controlled_distribution_register cd
         JOIN documents d ON d.id=cd.document_id AND d.project_id=cd.project_id
         JOIN document_revisions r ON r.document_id=d.id AND r.revision=cd.document_revision
         WHERE cd.project_id=$1 AND cd.id=$2 AND ($3 OR (
           ${fieldReadableDocument} AND EXISTS (
             SELECT 1 FROM controlled_distribution_recipients recipient
             WHERE recipient.distribution_id=cd.id AND recipient.member_id=$4)))`,
          [p, dist, ac.role === "manager", u.id],
        )
      ).rows[0];
      if (!row) throw new NotFoundException();
      if (row.withdrawn_at || row.superseded)
        throw new ConflictException(
          "This controlled copy is no longer active.",
        );
      return row;
    });
  }
  @Get("controlled-distributions/:dist/file/pages/:page")
  @Header("Cache-Control", "private, no-store")
  async controlledPage(
    @Req() req: IncomingMessage,
    @Param("p") p: string,
    @Param("dist") dist: string,
    @Param("page") raw: string,
  ) {
    const file = await this.activeCopy(req, p, dist);
    const page = revisionNumber.parse(raw);
    if (file.media_type !== "application/pdf" || page > file.page_count)
      throw new NotFoundException("Page unavailable.");
    return new StreamableFile(
      await pdfWorker(await readPhoto(file.object_key), page),
      { type: "image/png" },
    );
  }
  @Get("controlled-distributions/:dist/file")
  @Header("Cache-Control", "private, no-store")
  @Header("X-Content-Type-Options", "nosniff")
  async controlledFile(
    @Req() req: IncomingMessage,
    @Param("p") p: string,
    @Param("dist") dist: string,
  ) {
    const file = await this.activeCopy(req, p, dist);
    return new StreamableFile(await readPhoto(file.object_key), {
      type: file.media_type,
      disposition: "attachment",
    });
  }
  @Post("controlled-distributions/:dist/acknowledge")
  async acknowledgeControlled(
    @Req() req: IncomingMessage,
    @Param("p") p: string,
    @Param("dist") dist: string,
    @Body() b: unknown,
  ) {
    const u = await identity(req),
      v = acknowledgeDistributionSchema.parse(b);
    id.parse(dist);
    return transaction(async (db) => {
      await lockMembership(db, p);
      const ac = await projectAccess(db, p, u.id);
      const op = await qualityOperation(
        db,
        "controlled_distribution_events",
        p,
        u.id,
        v.operation,
        [dist, "read_receipt", v.note, v.verifiedDigest ?? null],
      );
      if (op.existing) return op.existing;
      const row = (
        await db.query(
          `INSERT INTO controlled_distribution_events(project_id,distribution_id,actor,action,note,verified_digest,operation,fingerprint)
           VALUES($1,$2,$3,'read_receipt',$4,$5,$6,$7) RETURNING id`,
          [
            p,
            dist,
            u.id,
            v.note,
            v.verifiedDigest ?? null,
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
        "document.controlled-distribution.acknowledged",
        dist,
      );
      return row;
    });
  }
  @Post("controlled-distributions/:dist/withdraw")
  async withdrawControlled(
    @Req() req: IncomingMessage,
    @Param("p") p: string,
    @Param("dist") dist: string,
    @Body() b: unknown,
  ) {
    const u = await identity(req),
      v = withdrawDistributionSchema.parse(b);
    id.parse(dist);
    return transaction(async (db) => {
      await lockMembership(db, p);
      const ac = await projectAccess(db, p, u.id, true);
      const op = await qualityOperation(
        db,
        "controlled_distribution_events",
        p,
        u.id,
        v.operation,
        [dist, "withdrawn", v.reason],
      );
      if (op.existing) return op.existing;
      const row = (
        await db.query(
          `INSERT INTO controlled_distribution_events(project_id,distribution_id,actor,action,note,operation,fingerprint)
           VALUES($1,$2,$3,'withdrawn',$4,$5,$6) RETURNING id`,
          [p, dist, u.id, v.reason, v.operation, op.fingerprint],
        )
      ).rows[0];
      await audit(
        db,
        ac.company_id,
        p,
        u.id,
        "document.controlled-distribution.withdrawn",
        dist,
      );
      return row;
    });
  }
  @Get(":d/:r/work-instruction-check")
  @Header("Cache-Control", "private, no-store")
  async workInstructionCheck(
    @Req() req: IncomingMessage,
    @Param("p") p: string,
    @Param("d") d: string,
    @Param("r") r: string,
  ) {
    const u = await identity(req);
    id.parse(d);
    const revision = revisionNumber.parse(r);
    return transaction(async (db) => {
      const ac = await projectAccess(db, p, u.id);
      const row = (
        await db.query(
          `SELECT d.id,d.name,d.audience,r.revision,r.digest,
                  field_instruction_copy_available(d.project_id,d.id,r.revision,$4) AS copy_available,
                  (SELECT max(r2.revision) FROM document_revisions r2 WHERE r2.document_id=d.id) AS current_revision,
                  COALESCE(cf.classification,'general') AS classification,
                  COALESCE(cf.managers_only,false) AS managers_only
           FROM documents d
           JOIN document_revisions r ON r.document_id=d.id AND r.revision=$3
           LEFT JOIN current_document_filings cf ON cf.document_id=d.id
           WHERE d.project_id=$1 AND d.id=$2`,
          [p, d, revision, u.id],
        )
      ).rows[0];
      if (
        !row ||
        ((row.audience !== "project" || row.managers_only) &&
          ac.role !== "manager")
      )
        throw new NotFoundException();
      const superseded = row.revision < row.current_revision;
      return {
        documentId: row.id,
        name: row.name,
        revision: row.revision,
        currentRevision: row.current_revision,
        superseded,
        usableAsWorkInstruction: !superseded && row.copy_available,
        message: superseded
          ? `Revision ${row.revision} is superseded by Revision ${row.current_revision}. Do not use for active site execution.`
          : !row.copy_available
            ? "Your controlled work copy has been withdrawn. Request a new issue."
            : `Revision ${row.revision} is current.`,
      };
    });
  }
  // A lost response can be confirmed without uploading private bytes again.
  // Only the original issuer, still a manager, may recover this receipt.
  @Post("receipt")
  @HttpCode(200)
  async receipt(
    @Req() req: IncomingMessage,
    @Param("p") p: string,
    @Body() body: unknown,
  ) {
    const user = await identity(req);
    const v = receipt.parse(body);
    return transaction(async (db) => {
      await projectAccess(db, p, user.id, true);
      const result = await db.query(
        `SELECT d.id,r.revision FROM documents d
         JOIN document_revisions r ON r.document_id=d.id AND r.project_id=d.project_id
         WHERE d.project_id=$1 AND d.name=$2 AND d.audience=$3 AND r.revision=$4
         AND r.actor=$5 AND r.digest=$6 AND (r.media_type='application/pdf')=$7`,
        [
          p,
          v.name,
          v.audience,
          v.expectedRevision + 1,
          user.id,
          v.digest,
          v.kind === "pdf",
        ],
      );
      if (!result.rows.length) throw new NotFoundException();
      return result.rows[0];
    });
  }
  @Post() async add(
    @Req() req: IncomingMessage,
    @Param("p") p: string,
    @Body() b: unknown,
  ) {
    const u = await identity(req),
      v = parseUpload(req, b);
    const isPdf = "pdf" in v;
    if (isPdf) await issuePdfs.acquire();
    try {
      const checked = await inspectBeforeIssue(p, u.id, v);
      // Nothing has been stored yet. Recheck membership and revision inside
      // the write transaction, including after revocation or competing edits.
      return await documentTransaction(async (db) => {
        const ac = await projectAccess(db, p, u.id, true);
        await db.query(
          "SELECT pg_advisory_xact_lock(hashtextextended($1::uuid::text || $2,1))",
          [p, v.name],
        );
        const d = (
          await db.query(
            "INSERT INTO documents(project_id,name,audience) VALUES($1,$2,$3) ON CONFLICT(project_id,name,audience) DO UPDATE SET name=excluded.name RETURNING id",
            [p, v.name, v.audience],
          )
        ).rows[0];
        const latest = (
          await db.query(
            "SELECT revision,digest,media_type FROM document_revisions WHERE document_id=$1 ORDER BY revision DESC LIMIT 1",
            [d.id],
          )
        ).rows[0];
        const revision = v.expectedRevision + 1;
        if ((latest?.revision ?? 0) !== v.expectedRevision) {
          const prior = (
            await db.query(
              "SELECT digest,media_type FROM document_revisions WHERE document_id=$1 AND revision=$2",
              [d.id, revision],
            )
          ).rows[0];
          const raw = "pdf" in v ? v.pdf : v.image;
          const bytes =
            typeof raw === "string" ? Buffer.from(raw, "base64") : raw;
          if (
            prior &&
            (prior.media_type === "application/pdf") === "pdf" in v &&
            prior.digest === createHash("sha256").update(bytes).digest("hex")
          )
            return { id: d.id, revision };
          throw new ConflictException(
            "Drawing has a newer issued revision. Refresh before issuing.",
          );
        }
        if (latest && (latest.media_type === "application/pdf") !== "pdf" in v)
          throw new ConflictException(
            "Use a new document name when changing between a PDF and a raster drawing.",
          );
        const file =
          checked?.kind === "pdf"
            ? await savePdf(p, checked.value)
            : checked?.kind === "image"
              ? await saveCheckedImage(p, checked.value)
              : await storeDocument(p, v);
        await db.query(
          "INSERT INTO document_revisions(project_id,document_id,revision,digest,object_key,media_type,actor,page_count) VALUES($1,$2,$3,$4,$5,$6,$7,$8)",
          [p, d.id, revision, file.hash, file.key, file.type, u.id, file.pages],
        );
        await audit(
          db,
          ac.company_id,
          p,
          u.id,
          "document.issued",
          d.id,
          revision,
        );
        return { id: d.id, revision };
      });
    } finally {
      if (isPdf) issuePdfs.release();
    }
  }
  private async authorizedRevision(
    req: IncomingMessage,
    p: string,
    d: string,
    r: string,
  ) {
    const u = await identity(req);
    id.parse(d);
    const revision = revisionNumber.parse(r);
    return transaction(async (db) => {
      const ac = await projectCapability(db, p, u.id, "issuedDocuments");
      const row = (
        await db.query(
          `SELECT r.object_key,r.media_type,r.page_count FROM document_revisions r JOIN documents d ON d.id=r.document_id WHERE r.project_id=$1 AND r.document_id=$2 AND r.revision=$3 AND ($4 OR ${fieldReadableDocument})`,
          [p, d, revision, ac.role === "manager"],
        )
      ).rows[0];
      if (!row) throw new NotFoundException();
      return row;
    });
  }
  @Get(":d/:r/pages/:page")
  @Header("Cache-Control", "private, no-store")
  async page(
    @Req() req: IncomingMessage,
    @Param("p") p: string,
    @Param("d") d: string,
    @Param("r") r: string,
    @Param("page") raw: string,
  ) {
    const file = await this.authorizedRevision(req, p, d, r),
      page = revisionNumber.parse(raw);
    if (file.media_type !== "application/pdf" || page > file.page_count)
      throw new NotFoundException("Page unavailable.");
    return new StreamableFile(
      await pdfWorker(await readPhoto(file.object_key), page),
      { type: "image/png" },
    );
  }
  @Get(":d/:r")
  @Header("Cache-Control", "private, no-store")
  @Header("X-Content-Type-Options", "nosniff")
  async download(
    @Req() req: IncomingMessage,
    @Param("p") p: string,
    @Param("d") d: string,
    @Param("r") r: string,
  ) {
    const file = await this.authorizedRevision(req, p, d, r);
    return new StreamableFile(await readPhoto(file.object_key), {
      type: file.media_type,
      disposition:
        file.media_type === "application/pdf" ? "attachment" : undefined,
    });
  }
}
