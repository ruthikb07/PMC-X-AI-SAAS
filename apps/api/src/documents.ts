import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Post,
  Param,
  Query,
  Header,
  Req,
  StreamableFile,
  ConflictException,
  NotFoundException,
} from "@nestjs/common";
import { createHash } from "node:crypto";
import type { IncomingMessage } from "node:http";
import { z } from "zod";
import { audit, identity, projectAccess, transaction } from "./access.ts";
import { pdfWorker } from "./pdf-worker.ts";
import { saveDrawing, readPhoto, writeDocumentBytes } from "./storage.ts";
import { id } from "../../../packages/contracts/input.ts";
import { searchDocuments } from "./document-search.ts";
const revisionNumber = z.coerce.number().int().positive().max(2147483647);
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
const issue = z.union([
  z.strictObject({ ...documentFields, image: encodedDocument }),
  z.strictObject({ ...documentFields, pdf: encodedDocument }),
]);
export async function storeDocument(
  project: string,
  input: { pdf: string } | { image: string },
) {
  if ("image" in input)
    return { ...(await saveDrawing(project, input.image)), pages: null };
  const bytes = Buffer.from(input.pdf, "base64");
  const pages = Number((await pdfWorker(bytes)).toString("ascii"));
  if (!Number.isInteger(pages) || pages < 1 || pages > 500)
    throw new BadRequestException("Invalid PDF page count.");
  return { ...(await writeDocumentBytes(project, bytes, "pdf")), pages };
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
      await projectAccess(db, p, u.id);
      return (
        await db.query(
          "SELECT d.id,d.name,r.revision,r.digest,r.issued_at,r.media_type,r.page_count FROM documents d JOIN document_revisions r ON r.document_id=d.id WHERE d.project_id=$1 AND d.audience='project' AND ($2 OR r.media_type<>'application/pdf') ORDER BY d.name,r.revision DESC",
          [p, includePdf],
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
  @Post() async add(
    @Req() req: IncomingMessage,
    @Param("p") p: string,
    @Body() b: unknown,
  ) {
    const u = await identity(req),
      v = issue.parse(b);
    return transaction(async (db) => {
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
        const bytes = Buffer.from("pdf" in v ? v.pdf : v.image, "base64");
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
      const file = await storeDocument(p, v);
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
      const ac = await projectAccess(db, p, u.id);
      const row = (
        await db.query(
          "SELECT r.object_key,r.media_type,r.page_count FROM document_revisions r JOIN documents d ON d.id=r.document_id WHERE r.project_id=$1 AND r.document_id=$2 AND r.revision=$3 AND (d.audience='project' OR $4)",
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
