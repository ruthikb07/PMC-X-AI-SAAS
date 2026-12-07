import {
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
import type { IncomingMessage } from "node:http";
import { z } from "zod";
import { audit, identity, projectAccess, transaction } from "./access.ts";
import { saveDrawing, readPhoto } from "./storage.ts";
import { id } from "../../../packages/contracts/input.ts";
import { searchDocuments } from "./document-search.ts";
const issue = z.strictObject({
  name: z.string().trim().min(1).max(140),
  audience: z.enum(["project", "procurement"]).default("project"),
  expectedRevision: z.number().int().nonnegative(),
  image: z
    .string()
    .min(12)
    .max(6000000)
    .regex(/^[A-Za-z0-9+/]+={0,2}$/),
});
@Controller("v1/projects/:p/documents")
export class DocumentsController {
  @Get() async list(@Req() req: IncomingMessage, @Param("p") p: string) {
    const u = await identity(req);
    return transaction(async (db) => {
      await projectAccess(db, p, u.id);
      return (
        await db.query(
          "SELECT d.id,d.name,r.revision,r.digest,r.issued_at FROM documents d JOIN document_revisions r ON r.document_id=d.id WHERE d.project_id=$1 AND d.audience='project' ORDER BY d.name,r.revision DESC",
          [p],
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
      await db.query("SELECT pg_advisory_xact_lock(hashtextextended($1,1))", [
        p + v.name,
      ]);
      const d = (
        await db.query(
          "INSERT INTO documents(project_id,name,audience) VALUES($1,$2,$3) ON CONFLICT(project_id,name,audience) DO UPDATE SET name=excluded.name RETURNING id",
          [p, v.name, v.audience],
        )
      ).rows[0];
      const latest = (
        await db.query(
          "SELECT revision,digest FROM document_revisions WHERE document_id=$1 ORDER BY revision DESC LIMIT 1",
          [d.id],
        )
      ).rows[0];
      const revision = v.expectedRevision + 1;
      const file = await saveDrawing(p, v.image);
      if (latest?.revision === revision && latest.digest === file.hash)
        return { id: d.id, revision };
      if ((latest?.revision ?? 0) !== v.expectedRevision)
        throw new ConflictException(
          "Drawing has a newer issued revision. Refresh before issuing.",
        );
      await db.query(
        "INSERT INTO document_revisions(project_id,document_id,revision,digest,object_key,media_type,actor) VALUES($1,$2,$3,$4,$5,$6,$7)",
        [p, d.id, revision, file.hash, file.key, file.type, u.id],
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
  @Get(":d/:r")
  @Header("Cache-Control", "private, no-store")
  async download(
    @Req() req: IncomingMessage,
    @Param("p") p: string,
    @Param("d") d: string,
    @Param("r") r: string,
  ) {
    const u = await identity(req);
    id.parse(d);
    const revision = z.coerce
      .number()
      .int()
      .positive()
      .max(2147483647)
      .parse(r);
    const file = await transaction(async (db) => {
      const ac = await projectAccess(db, p, u.id);
      const row = (
        await db.query(
          "SELECT object_key,media_type FROM document_revisions r JOIN documents d ON d.id=r.document_id WHERE r.project_id=$1 AND r.document_id=$2 AND r.revision=$3 AND (d.audience='project' OR $4)",
          [p, d, revision, ac.role === "manager"],
        )
      ).rows[0];
      if (!row) throw new NotFoundException();
      return row;
    });
    return new StreamableFile(await readPhoto(file.object_key), {
      type: file.media_type,
    });
  }
}
