import {
  Body,
  Controller,
  ForbiddenException,
  Get,
  Header,
  NotFoundException,
  Param,
  Post,
  Req,
  StreamableFile,
} from "@nestjs/common";
import type { IncomingMessage } from "node:http";
import { z } from "zod";
import {
  audit,
  identity,
  lockMembership,
  projectAccess,
  transaction,
} from "./access.ts";
import { documentFields, encodedDocument, storeDocument } from "./documents.ts";
import { qualityOperation } from "./quality-operation.ts";
import { readPhoto } from "./storage.ts";
import { id } from "../../../packages/contracts/input.ts";

const note = z.string().trim().min(1).max(2000);
const fields = {
  ...documentFields,
  expectedAttempt: z.number().int().nonnegative(),
  operation: id,
  reviewer: z.string().min(1).max(200),
  note,
};
const submit = z.union([
  z.strictObject({ ...fields, image: encodedDocument }),
  z.strictObject({ ...fields, pdf: encodedDocument }),
]);
const review = z.strictObject({
  operation: id,
  outcome: z.enum(["approve", "revise", "reject"]),
  reason: note,
});

@Controller("v1/projects/:p/document-approvals")
export class DocumentApprovalsController {
  @Get()
  @Header("Cache-Control", "private, no-store")
  async register(@Req() req: IncomingMessage, @Param("p") p: string) {
    const u = await identity(req);
    return transaction(async (db) => {
      await projectAccess(db, p, u.id, true);
      const reviewers = (
        await db.query(
          `SELECT m.user_id AS id,u.name FROM members m JOIN "user" u ON u.id=m.user_id
    WHERE m.project_id=$1 AND m.role='manager' AND m.revoked_at IS NULL AND m.user_id<>$2 ORDER BY u.name,m.user_id`,
          [p, u.id],
        )
      ).rows;
      const candidates = (
        await db.query(
          `SELECT c.id,c.name,c.audience,c.attempt,c.base_revision,c.note,c.digest,c.media_type,c.page_count,c.submitted_at,
     writer.name AS author,checker.name AS reviewer,v.reason,v.reviewed_at,r.document_id,r.revision,
     COALESCE(v.outcome,CASE WHEN EXISTS(SELECT 1 FROM document_candidates n WHERE n.project_id=c.project_id AND n.name=c.name AND n.audience=c.audience AND n.attempt>c.attempt) THEN 'superseded' ELSE 'pending' END) AS status,
     c.reviewer=$2 AS assigned FROM document_candidates c JOIN "user" writer ON writer.id=c.actor JOIN "user" checker ON checker.id=c.reviewer
     LEFT JOIN document_candidate_reviews v ON v.candidate_id=c.id LEFT JOIN document_revisions r ON r.approval_candidate_id=c.id
     WHERE c.project_id=$1 ORDER BY c.submitted_at DESC,c.id`,
          [p, u.id],
        )
      ).rows;
      const issued = (
        await db.query(
          `SELECT d.name,d.audience,max(r.revision) AS revision FROM documents d JOIN document_revisions r ON r.document_id=d.id WHERE d.project_id=$1 GROUP BY d.name,d.audience`,
          [p],
        )
      ).rows;
      return { reviewers, candidates, issued };
    });
  }
  @Post()
  async submit(
    @Req() req: IncomingMessage,
    @Param("p") p: string,
    @Body() body: unknown,
  ) {
    const u = await identity(req),
      v = submit.parse(body);
    return transaction(async (db) => {
      await lockMembership(db, p);
      const access = await projectAccess(db, p, u.id, true);
      const retry = await qualityOperation(
        db,
        "document_candidates",
        p,
        u.id,
        v.operation,
        v,
      );
      if (retry.existing) return retry.existing;
      if (v.reviewer === u.id)
        throw new ForbiddenException(
          "Select a different project manager to review this file.",
        );
      await projectAccess(db, p, v.reviewer, true);
      const file = await storeDocument(p, v);
      const row = (
        await db.query(
          `INSERT INTO document_candidates(project_id,name,audience,attempt,base_revision,actor,reviewer,note,object_key,digest,media_type,page_count,operation,fingerprint)
     VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14) RETURNING id`,
          [
            p,
            v.name,
            v.audience,
            v.expectedAttempt + 1,
            v.expectedRevision,
            u.id,
            v.reviewer,
            v.note,
            file.key,
            file.hash,
            file.type,
            file.pages,
            v.operation,
            retry.fingerprint,
          ],
        )
      ).rows[0];
      await audit(
        db,
        access.company_id,
        p,
        u.id,
        "document.submitted",
        row.id,
        v.expectedAttempt + 1,
      );
      return row;
    });
  }
  @Get(":candidate/file")
  @Header("Cache-Control", "private, no-store")
  @Header("X-Content-Type-Options", "nosniff")
  async file(
    @Req() req: IncomingMessage,
    @Param("p") p: string,
    @Param("candidate") candidate: string,
  ) {
    const u = await identity(req);
    return transaction(async (db) => {
      await projectAccess(db, p, u.id, true);
      const row = (
        await db.query(
          "SELECT media_type,object_key FROM document_candidates WHERE project_id=$1 AND id=$2",
          [p, id.parse(candidate)],
        )
      ).rows[0];
      if (!row) throw new NotFoundException();
      return new StreamableFile(await readPhoto(row.object_key), {
        type: row.media_type,
        disposition: "attachment",
      });
    });
  }
  @Post(":candidate/review")
  async review(
    @Req() req: IncomingMessage,
    @Param("p") p: string,
    @Param("candidate") candidate: string,
    @Body() body: unknown,
  ) {
    const u = await identity(req),
      v = review.parse(body);
    id.parse(candidate);
    return transaction(async (db) => {
      await lockMembership(db, p);
      const access = await projectAccess(db, p, u.id, true);
      const retry = await qualityOperation(
        db,
        "document_candidate_reviews",
        p,
        u.id,
        v.operation,
        { candidate, ...v },
      );
      if (retry.existing) return retry.existing;
      const item = (
        await db.query(
          "SELECT reviewer FROM document_candidates WHERE project_id=$1 AND id=$2",
          [p, candidate],
        )
      ).rows[0];
      if (!item) throw new NotFoundException();
      if (item.reviewer !== u.id)
        throw new ForbiddenException(
          "The assigned independent reviewer must decide.",
        );
      const result = (
        await db.query(
          `INSERT INTO document_candidate_reviews(project_id,candidate_id,actor,outcome,reason,operation,fingerprint)
    VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING id`,
          [
            p,
            candidate,
            u.id,
            v.outcome,
            v.reason,
            v.operation,
            retry.fingerprint,
          ],
        )
      ).rows[0];
      await audit(
        db,
        access.company_id,
        p,
        u.id,
        "document.review." + v.outcome,
        candidate,
      );
      if (v.outcome === "approve") {
        const published = (
          await db.query(
            "SELECT document_id,revision FROM document_revisions WHERE approval_candidate_id=$1",
            [candidate],
          )
        ).rows[0];
        await audit(
          db,
          access.company_id,
          p,
          u.id,
          "document.issued",
          published.document_id,
          published.revision,
          { candidate },
        );
      }
      return result;
    });
  }
}
