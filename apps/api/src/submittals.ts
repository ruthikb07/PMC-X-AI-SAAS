import {
  Body,
  ConflictException,
  Controller,
  ForbiddenException,
  Get,
  NotFoundException,
  Param,
  Post,
  Req,
} from "@nestjs/common";
import type { IncomingMessage } from "node:http";
import type { PoolClient } from "pg";
import type { z } from "zod";
import { id } from "../../../packages/contracts/input.ts";
import {
  newSubmittal,
  resubmit,
  submittalReview,
  submittalPackage,
} from "../../../packages/contracts/submittals.ts";
import {
  audit,
  identity,
  lockMembership,
  projectAccess,
  transaction,
} from "./access.ts";
import { qualityOperation } from "./quality-operation.ts";
import {
  checkFilingAccess,
  fieldReadableDocument,
} from "./document-visibility.ts";

type Submission = z.infer<typeof submittalPackage>;
const visible =
  "s.project_id=$1 AND ($3 OR $2 IN(s.actor,s.submitted_by,s.reviewer))";

async function addRevision(
  db: PoolClient,
  project: string,
  submittal: string,
  revision: number,
  actor: string,
  v: Submission,
  fingerprint: string,
) {
  const row = (
    await db.query(
      `INSERT INTO submittal_revisions(project_id,submittal_id,revision,actor,reviewer,due,particulars,file_count,operation,fingerprint)
 VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING id`,
      [
        project,
        submittal,
        revision,
        actor,
        v.reviewer,
        v.due,
        v.particulars,
        v.files.length,
        v.operation,
        fingerprint,
      ],
    )
  ).rows[0];
  for (const f of [...v.files].sort((a, b) =>
    a.document.localeCompare(b.document),
  )) {
    await db.query(
      "INSERT INTO submittal_files(project_id,revision_id,document_id,document_revision) VALUES($1,$2,$3,$4)",
      [project, row.id, f.document, f.revision],
    );
  }
  return row;
}
@Controller("v1/projects/:p/submittals")
export class SubmittalsController {
  @Get() async register(@Req() req: IncomingMessage, @Param("p") p: string) {
    const user = await identity(req);
    return transaction(async (db) => {
      await db.query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ");
      const ac = await projectAccess(db, p, user.id),
        scope = [p, user.id, ac.role === "manager"];
      const records = (
        await db.query(
          `SELECT s.id,s.reference,s.title,s.category,k.name work_package,
     s.actor author_id,u.name originator,s.revision,s.status,s.superseded_files,s.reviewer_active,
     s.reviewer=$2 AND s.reviewer_active AND s.status='awaiting_review' can_review,
     (s.actor=$2 OR $3) AND (s.status='revise' OR (s.status='awaiting_review' AND NOT s.reviewer_active)
       OR (s.status='accepted' AND s.superseded_files)) can_resubmit
     FROM submittal_register s JOIN packages k ON k.id=s.package_id JOIN "user" u ON u.id=s.actor WHERE ${visible} ORDER BY s.due,s.reference`,
          scope,
        )
      ).rows;
      const revisions = (
        await db.query(
          `SELECT r.id,r.submittal_id,r.revision,r.due::text,r.particulars,r.submitted_at,u.name submitter,reviewer.name reviewer,
     v.decision,v.finding,v.reviewed_at FROM submittal_register s JOIN submittal_revisions r ON r.submittal_id=s.id JOIN "user" u ON u.id=r.actor
     JOIN "user" reviewer ON reviewer.id=r.reviewer LEFT JOIN submittal_reviews v ON v.revision_id=r.id WHERE ${visible} ORDER BY s.id,r.revision DESC`,
          scope,
        )
      ).rows;
      const files = (
        await db.query(
          `SELECT f.revision_id,f.document_id,f.document_revision,d.name,r.digest,
     EXISTS(SELECT 1 FROM document_revisions n WHERE n.document_id=d.id AND n.revision>r.revision) superseded
     FROM submittal_register s JOIN submittal_revisions v ON v.submittal_id=s.id JOIN submittal_files f ON f.revision_id=v.id
     JOIN documents d ON d.id=f.document_id JOIN document_revisions r ON (r.document_id,r.revision)=(f.document_id,f.document_revision)
     WHERE ${visible} AND ($3 OR ${fieldReadableDocument}) ORDER BY s.id,v.revision,d.name,d.id`,
          scope,
        )
      ).rows;
      const options = async (sql: string) => (await db.query(sql, [p])).rows;
      return {
        viewer: user.id,
        records,
        revisions,
        files,
        packages: await options(
          "SELECT id,name FROM packages WHERE project_id=$1 ORDER BY name,id",
        ),
        reviewers: await options(
          "SELECT u.id,u.name FROM members m JOIN \"user\" u ON u.id=m.user_id WHERE m.project_id=$1 AND m.revoked_at IS NULL AND m.role='manager' ORDER BY u.name,u.id",
        ),
        documents: await options(
          `SELECT d.id,d.name,max(r.revision) revision FROM documents d JOIN document_revisions r ON r.document_id=d.id WHERE d.project_id=$1 AND ${ac.role === "manager" ? "d.audience='project'" : fieldReadableDocument} GROUP BY d.id ORDER BY d.name,d.id`,
        ),
      };
    });
  }
  @Post() async create(
    @Req() req: IncomingMessage,
    @Param("p") p: string,
    @Body() raw: unknown,
  ) {
    const u = await identity(req),
      v = newSubmittal.parse(raw);
    return transaction(async (db) => {
      await lockMembership(db, p);
      const ac = await projectAccess(db, p, u.id);
      await checkFilingAccess(
        db,
        p,
        ac.role === "manager",
        v.files.map((f) => f.document),
      );
      const op = await qualityOperation(
        db,
        "submittals",
        p,
        u.id,
        v.operation,
        v,
      );
      if (op.existing) return op.existing;
      const row = (
        await db.query(
          `INSERT INTO submittals(project_id,actor,reference,title,category,package_id,operation,fingerprint)
    VALUES($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id`,
          [
            p,
            u.id,
            v.reference,
            v.title,
            v.category,
            v.package,
            v.operation,
            op.fingerprint,
          ],
        )
      ).rows[0];
      await addRevision(db, p, row.id, 1, u.id, v, op.fingerprint);
      await audit(db, ac.company_id, p, u.id, "submittal.submitted", row.id);
      return row;
    });
  }
  @Post(":sub/revisions") async revise(
    @Req() req: IncomingMessage,
    @Param("p") p: string,
    @Param("sub") sub: string,
    @Body() raw: unknown,
  ) {
    const u = await identity(req),
      v = resubmit.parse(raw);
    id.parse(sub);
    return transaction(async (db) => {
      await lockMembership(db, p);
      const ac = await projectAccess(db, p, u.id);
      const accessible = await db.query(
        `SELECT actor FROM submittal_register s WHERE ${visible} AND s.id=$4`,
        [p, u.id, ac.role === "manager", sub],
      );
      if (!accessible.rowCount) throw new NotFoundException();
      if (accessible.rows[0].actor !== u.id && ac.role !== "manager")
        throw new ForbiddenException();
      await checkFilingAccess(
        db,
        p,
        ac.role === "manager",
        v.files.map((f) => f.document),
      );
      const op = await qualityOperation(
        db,
        "submittal_revisions",
        p,
        u.id,
        v.operation,
        [sub, v],
      );
      if (op.existing) return op.existing;
      const row = await addRevision(
        db,
        p,
        sub,
        v.expectedRevision + 1,
        u.id,
        v,
        op.fingerprint,
      );
      await audit(
        db,
        ac.company_id,
        p,
        u.id,
        "submittal.resubmitted",
        sub,
        v.expectedRevision + 1,
      );
      return row;
    });
  }
  @Post(":sub/reviews") async review(
    @Req() req: IncomingMessage,
    @Param("p") p: string,
    @Param("sub") sub: string,
    @Body() raw: unknown,
  ) {
    const u = await identity(req),
      v = submittalReview.parse(raw);
    id.parse(sub);
    return transaction(async (db) => {
      await lockMembership(db, p);
      const ac = await projectAccess(db, p, u.id, true);
      const r = (
        await db.query(
          "SELECT revision,revision_id FROM submittal_register WHERE project_id=$1 AND id=$2",
          [p, sub],
        )
      ).rows[0];
      if (!r) throw new NotFoundException();
      const op = await qualityOperation(
        db,
        "submittal_reviews",
        p,
        u.id,
        v.operation,
        [sub, v],
      );
      if (op.existing) return op.existing;
      if (r.revision !== v.expectedRevision)
        throw new ConflictException(
          "Refresh the submitted package before review.",
        );
      const result = (
        await db.query(
          `INSERT INTO submittal_reviews(project_id,revision_id,actor,decision,finding,operation,fingerprint)
     VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING id`,
          [
            p,
            r.revision_id,
            u.id,
            v.decision,
            v.finding,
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
        "submittal." + v.decision,
        sub,
        r.revision,
      );
      return result;
    });
  }
}
