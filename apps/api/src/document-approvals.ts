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
  Query,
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

import type { PoolClient } from "pg";
import { pdfWorker } from "./pdf-worker.ts";

async function candidateRows(
  db: PoolClient,
  p: string,
  user: string,
  candidate: string | null = null,
) {
  return (
    await db.query(
      `SELECT c.id,c.name,c.audience,c.attempt,c.base_revision,c.note,c.digest,c.media_type,c.page_count,c.submitted_at,
     writer.name AS author,checker.name AS reviewer,v.reason,v.reviewed_at,v.policy_revision,policy.route_kind AS policy_route,r.document_id,r.revision,
     COALESCE(v.final_outcome,CASE WHEN EXISTS(SELECT 1 FROM document_candidates n WHERE n.project_id=c.project_id AND n.name=c.name AND n.audience=c.audience AND n.attempt>c.attempt) THEN 'superseded' ELSE 'pending' END) AS status,
     COALESCE(v.next_reviewer=$2,false) AS assigned,
     (SELECT json_agg(json_build_object('name',u.name,'outcome',s.outcome,'reason',s.reason,'at',s.reviewed_at) ORDER BY x.pos)
       FROM unnest(v.reviewers) WITH ORDINALITY x(person,pos) JOIN "user" u ON u.id=x.person LEFT JOIN document_candidate_reviews s ON s.candidate_id=c.id AND s.step=x.pos) AS steps
     FROM document_candidates c JOIN "user" writer ON writer.id=c.actor JOIN "user" checker ON checker.id=c.reviewer
     JOIN document_review_progress v ON v.id=c.id LEFT JOIN document_review_chains policy ON policy.id=c.chain_id LEFT JOIN document_revisions r ON r.approval_candidate_id=c.id
     WHERE c.project_id=$1 AND ($3::uuid IS NULL OR c.id=$3) ORDER BY c.submitted_at DESC,c.id`,
      [p, user, candidate],
    )
  ).rows;
}

const note = z.string().trim().min(1).max(2000);
const fields = {
  ...documentFields,
  expectedAttempt: z.number().int().nonnegative(),
  operation: id,
  reviewer: z.string().min(1).max(200).optional(),
  chain: id.optional(),
  note,
};
const submit = z
  .union([
    z.strictObject({ ...fields, image: encodedDocument }),
    z.strictObject({ ...fields, pdf: encodedDocument }),
  ])
  .refine(
    (v) => Boolean(v.reviewer) !== Boolean(v.chain),
    "Choose the project policy or an independent reviewer.",
  );
const policy = z.strictObject({
  route: z.enum(["default", "initial", "revision"]).optional(),
  audience: z.enum(["project", "procurement"]),
  expectedRevision: z.number().int().nonnegative(),
  reviewers: z.array(z.string().min(1).max(200)).max(12),
  deadlineMinutes: z.number().int().min(1).max(525600).optional(),
  escalationRecipient: z.string().min(1).max(200).optional(),
  operation: id,
  reason: note,
});
const review = z.strictObject({
  operation: id,
  outcome: z.enum(["approve", "revise", "reject"]),
  reason: note,
});

@Controller("v1/projects/:p/document-approvals")
export class DocumentApprovalsController {
  @Get()
  @Header("Cache-Control", "private, no-store")
  async register(
    @Req() req: IncomingMessage,
    @Param("p") p: string,
    @Query("conditionalRoutes") conditionalRoutes?: string,
  ) {
    const u = await identity(req);
    return transaction(async (db) => {
      const access = await projectAccess(db, p, u.id, true);
      const reviewers = (
        await db.query(
          `SELECT m.user_id AS id,u.name FROM members m JOIN "user" u ON u.id=m.user_id
    WHERE m.project_id=$1 AND m.role='manager' AND m.revoked_at IS NULL ORDER BY u.name,m.user_id`,
          [p],
        )
      ).rows;
      const candidates = await candidateRows(db, p, u.id);
      const issued = (
        await db.query(
          `SELECT d.name,d.audience,max(r.revision) AS revision FROM documents d JOIN document_revisions r ON r.document_id=d.id WHERE d.project_id=$1 GROUP BY d.name,d.audience`,
          [p],
        )
      ).rows;
      const policies = (
        await db.query(
          `SELECT p.id,p.audience,p.route_kind,p.revision,p.reviewers,p.reason,p.recorded_at,owner.name AS author,
         p.deadline_minutes,p.escalation_recipient,recipient.name AS escalation_name,
         ARRAY(SELECT u.name FROM unnest(p.reviewers) WITH ORDINALITY step(person,pos) JOIN "user" u ON u.id=step.person ORDER BY step.pos) AS names
         FROM document_review_chains p JOIN "user" owner ON owner.id=p.actor LEFT JOIN "user" recipient ON recipient.id=p.escalation_recipient WHERE p.project_id=$1 AND ($2 OR p.route_kind='default') ORDER BY p.audience,p.route_kind,p.revision DESC`,
          [p, conditionalRoutes === "true"],
        )
      ).rows;
      return {
        reviewers: reviewers.filter((r) => r.id !== u.id),
        managers: reviewers,
        owner: access.owner_id === u.id,
        viewer: u.id,
        policies,
        candidates,
        issued,
      };
    });
  }
  @Post("policies")
  async configure(
    @Req() req: IncomingMessage,
    @Param("p") p: string,
    @Body() body: unknown,
  ) {
    const u = await identity(req),
      v = policy.parse(body);
    return transaction(async (db) => {
      await lockMembership(db, p);
      const access = await projectAccess(db, p, u.id, true);
      if (access.owner_id !== u.id)
        throw new ForbiddenException("Organization owner access required.");
      const retry = await qualityOperation(
        db,
        "document_review_chains",
        p,
        u.id,
        v.operation,
        v,
      );
      if (retry.existing) return retry.existing;
      const row = (
        await db.query(
          `INSERT INTO document_review_chains(project_id,audience,revision,reviewers,reason,actor,operation,fingerprint,deadline_minutes,escalation_recipient,route_kind)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING id`,
          [
            p,
            v.audience,
            v.expectedRevision + 1,
            v.reviewers,
            v.reason,
            u.id,
            v.operation,
            retry.fingerprint,
            v.deadlineMinutes ?? null,
            v.escalationRecipient ?? null,
            v.route ?? "default",
          ],
        )
      ).rows[0];
      await audit(
        db,
        access.company_id,
        p,
        u.id,
        "document.approval-policy",
        row.id,
        v.expectedRevision + 1,
      );
      return row;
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
      if (v.reviewer) await projectAccess(db, p, v.reviewer, true);
      const file = await storeDocument(p, v);
      const row = (
        await db.query(
          `INSERT INTO document_candidates(project_id,name,audience,attempt,base_revision,actor,reviewer,note,object_key,digest,media_type,page_count,operation,fingerprint,chain_id)
     VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15) RETURNING id`,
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
            v.chain ?? null,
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
  @Get(":candidate/detail")
  @Header("Cache-Control", "private, no-store")
  async detail(
    @Req() req: IncomingMessage,
    @Param("p") p: string,
    @Param("candidate") candidate: string,
  ) {
    const user = await identity(req);
    return transaction(async (db) => {
      await projectAccess(db, p, user.id, true);
      const [row] = await candidateRows(db, p, user.id, id.parse(candidate));
      if (!row) throw new NotFoundException();
      return row;
    });
  }
  private async candidateFile(
    req: IncomingMessage,
    p: string,
    candidate: string,
  ) {
    const user = await identity(req);
    return transaction(async (db) => {
      await projectAccess(db, p, user.id, true);
      const row = (
        await db.query(
          "SELECT media_type,object_key,page_count FROM document_candidates WHERE project_id=$1 AND id=$2",
          [p, id.parse(candidate)],
        )
      ).rows[0];
      if (!row) throw new NotFoundException();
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
    const file = await this.candidateFile(req, p, candidate);
    return new StreamableFile(await readPhoto(file.object_key), {
      type: file.media_type,
      disposition: "attachment",
    });
  }
  @Get(":candidate/file/pages/:page")
  @Header("Cache-Control", "private, no-store")
  @Header("X-Content-Type-Options", "nosniff")
  async page(
    @Req() req: IncomingMessage,
    @Param("p") p: string,
    @Param("candidate") candidate: string,
    @Param("page") input: string,
  ) {
    const file = await this.candidateFile(req, p, candidate),
      page = z.coerce.number().int().positive().parse(input);
    if (file.media_type !== "application/pdf" || page > file.page_count)
      throw new NotFoundException("Page unavailable.");
    return new StreamableFile(
      await pdfWorker(await readPhoto(file.object_key), page),
      { type: "image/png" },
    );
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
        if (published)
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
