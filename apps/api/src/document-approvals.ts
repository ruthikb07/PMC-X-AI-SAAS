import { toCents } from "../../../packages/contracts/money.ts";
import {
  BadRequestException,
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
     c.classification,c.amount::text,c.currency,c.folder_id,
     writer.name AS author,checker.name AS reviewer,v.reason,v.reviewed_at,v.policy_revision,policy.route_kind AS policy_route,r.document_id,r.revision,
     COALESCE(v.final_outcome,CASE WHEN EXISTS(SELECT 1 FROM document_candidates n WHERE n.project_id=c.project_id AND n.name=c.name AND n.audience=c.audience AND n.attempt>c.attempt) THEN 'superseded' ELSE 'pending' END) AS status,
     COALESCE(v.next_reviewer=$2,false) AS assigned,
     (SELECT json_agg(json_build_object(
       'stepNumber',x.pos,
       'name',u.name,
       'outcome',s.outcome,
       'reason',s.reason,
       'at',s.reviewed_at,
       'evidenceDigest',s.evidence_digest,
       'label',COALESCE(ps.elem->>'label', cs.step_label, 'Step ' || x.pos),
       'requiredRole',COALESCE(ps.elem->>'requiredRole', cs.required_role, 'manager'),
       'requireEvidence',COALESCE((ps.elem->>'requireEvidence')::boolean, cs.require_evidence, false),
       'maxAmount',COALESCE(ps.elem->>'maxAmount', cs.max_amount::text),
       'currency',COALESCE(ps.elem->>'currency', cs.currency)
     ) ORDER BY x.pos)
       FROM unnest(v.reviewers) WITH ORDINALITY x(person,pos)
       JOIN "user" u ON u.id=x.person
       LEFT JOIN document_candidate_reviews s ON s.candidate_id=c.id AND s.step=x.pos
       LEFT JOIN LATERAL (
         SELECT c.pinned_steps -> ((x.pos - 1)::int) AS elem
         WHERE c.pinned_steps IS NOT NULL AND jsonb_typeof(c.pinned_steps)='array' AND jsonb_array_length(c.pinned_steps) >= x.pos
       ) ps ON true
       LEFT JOIN document_review_chain_steps cs ON cs.chain_id=c.chain_id AND cs.reviewer_id=x.person
     ) AS steps
     FROM document_candidates c JOIN "user" writer ON writer.id=c.actor JOIN "user" checker ON checker.id=c.reviewer
     JOIN document_review_progress v ON v.id=c.id LEFT JOIN document_review_chains policy ON policy.id=c.chain_id LEFT JOIN document_revisions r ON r.approval_candidate_id=c.id
     WHERE c.project_id=$1 AND ($3::uuid IS NULL OR c.id=$3) ORDER BY c.submitted_at DESC,c.id`,
      [p, user, candidate],
    )
  ).rows;
}

const note = z.string().trim().min(1).max(2000);
const currencies = z.enum(["AED", "EUR", "GBP", "INR", "USD"]);
const classifications = z.enum([
  "general",
  "drawing",
  "work_instruction",
  "specification",
  "submittal",
  "commercial",
]);
const moneyAmount = z.string().regex(/^\d{1,16}(\.\d{1,2})?$/);
const fields = {
  ...documentFields,
  expectedAttempt: z.number().int().nonnegative(),
  operation: id,
  reviewer: z.string().min(1).max(200).optional(),
  chain: id.optional(),
  folderId: id.optional(),
  classification: classifications.default("general"),
  amount: moneyAmount.optional(),
  currency: currencies.optional(),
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
  )
  .refine(
    (v) => Boolean(v.amount) === Boolean(v.currency),
    "Specify both currency and amount together.",
  );
const chainStep = z
  .strictObject({
    stepLabel: z.string().trim().min(1).max(80),
    reviewerId: z.string().min(1).max(200),
    requiredRole: z.enum(["manager", "owner"]).default("manager"),
    maxAmount: moneyAmount.optional(),
    currency: currencies.optional(),
    requireEvidence: z.boolean().default(false),
    conditionType: z
      .enum(["always", "min_amount", "classification"])
      .default("always"),
    conditionAmount: moneyAmount.optional(),
    conditionCurrency: currencies.optional(),
    conditionClassification: classifications.optional(),
    deadlineMinutes: z.number().int().min(1).max(525600).optional(),
    escalationRecipient: z.string().min(1).max(200).optional(),
  })
  .refine(
    (s) => Boolean(s.maxAmount) === Boolean(s.currency),
    "Step financial limit requires both currency and maximum amount.",
  )
  .refine(
    (s) => !s.maxAmount || toCents(s.maxAmount) > 0n,
    "Step maximum amount must be greater than zero.",
  )
  .refine(
    (s) => Boolean(s.deadlineMinutes) === Boolean(s.escalationRecipient),
    "Step deadline requires both minutes and escalation recipient.",
  )
  .refine(
    (s) =>
      (s.conditionType === "always" &&
        !s.conditionAmount &&
        !s.conditionCurrency &&
        !s.conditionClassification) ||
      (s.conditionType === "min_amount" &&
        Boolean(s.conditionAmount) &&
        Boolean(s.conditionCurrency) &&
        !s.conditionClassification) ||
      (s.conditionType === "classification" &&
        Boolean(s.conditionClassification) &&
        !s.conditionAmount &&
        !s.conditionCurrency),
    "Step condition parameters must match the condition type.",
  );
const policy = z
  .strictObject({
    route: z.enum(["default", "initial", "revision"]).optional(),
    audience: z.enum(["project", "procurement"]),
    expectedRevision: z.number().int().nonnegative(),
    workflowName: z.string().trim().min(1).max(120).optional(),
    reviewers: z.array(z.string().min(1).max(200)).max(12).optional(),
    steps: z.array(chainStep).max(12).optional(),
    deadlineMinutes: z.number().int().min(1).max(525600).optional(),
    escalationRecipient: z.string().min(1).max(200).optional(),
    conditionType: z
      .enum(["always", "min_amount", "classification"])
      .default("always"),
    conditionAmount: moneyAmount.optional(),
    conditionCurrency: currencies.optional(),
    conditionClassification: classifications.optional(),
    operation: id,
    reason: note,
  })
  .refine(
    (v) => Boolean(v.reviewers) || Boolean(v.steps),
    "Provide approval steps or reviewers.",
  );
const review = z
  .strictObject({
    operation: id,
    outcome: z.enum(["approve", "revise", "reject"]),
    reason: note,
    image: encodedDocument.optional(),
    pdf: encodedDocument.optional(),
  })
  .refine(
    (v) => !(v.image && v.pdf),
    "Attach either an image or a PDF as review evidence.",
  );
const authoritySchema = z.strictObject({
  operation: id,
  memberId: z.string().min(1).max(200),
  currency: currencies,
  maxAmount: moneyAmount,
  active: z.boolean().default(true),
  expectedRevision: z.number().int().nonnegative(),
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
         p.workflow_name,p.step_count,p.condition_type,p.condition_amount::text,p.condition_currency,p.condition_classification,
         ARRAY(SELECT u.name FROM unnest(p.reviewers) WITH ORDINALITY step(person,pos) JOIN "user" u ON u.id=step.person ORDER BY step.pos) AS names,
         COALESCE((
           SELECT json_agg(json_build_object(
             'stepOrder',cs.step_order,
             'stepLabel',cs.step_label,
             'reviewerId',cs.reviewer_id,
             'reviewerName',ru.name,
             'requiredRole',cs.required_role,
             'maxAmount',cs.max_amount::text,
             'currency',cs.currency,
             'requireEvidence',cs.require_evidence,
             'conditionType',cs.condition_type,
             'conditionAmount',cs.condition_amount::text,
             'conditionCurrency',cs.condition_currency,
             'conditionClassification',cs.condition_classification,
             'deadlineMinutes',cs.deadline_minutes,
             'escalationRecipient',cs.escalation_recipient,
             'escalationName',eu.name
           ) ORDER BY cs.step_order)
           FROM document_review_chain_steps cs
           JOIN "user" ru ON ru.id=cs.reviewer_id
           LEFT JOIN "user" eu ON eu.id=cs.escalation_recipient
           WHERE cs.chain_id=p.id
         ), '[]'::json) AS steps
         FROM document_review_chains p JOIN "user" owner ON owner.id=p.actor LEFT JOIN "user" recipient ON recipient.id=p.escalation_recipient WHERE p.project_id=$1 AND ($2 OR p.route_kind='default') ORDER BY p.audience,p.route_kind,p.revision DESC`,
          [p, conditionalRoutes === "true"],
        )
      ).rows;
      const authorities = (
        await db.query(
          `SELECT a.id,a.member_id,u.name AS member_name,a.currency,a.max_amount::text,a.revision,a.active,a.reason,a.recorded_at
           FROM current_workflow_authorities a JOIN "user" u ON u.id=a.member_id
           WHERE a.project_id=$1 ORDER BY u.name,a.currency`,
          [p],
        )
      ).rows;
      const folders = (
        await db.query(
          `SELECT id,code,name,classification,audience FROM document_folders WHERE project_id=$1 ORDER BY lower(code),id`,
          [p],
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
        authorities,
        folders,
      };
    });
  }
  @Post("authorities")
  async configureAuthority(
    @Req() req: IncomingMessage,
    @Param("p") p: string,
    @Body() body: unknown,
  ) {
    const u = await identity(req),
      v = authoritySchema.parse(body);
    return transaction(async (db) => {
      await lockMembership(db, p);
      const access = await projectAccess(db, p, u.id, true);
      if (access.owner_id !== u.id)
        throw new ForbiddenException("Organization owner access required.");
      const retry = await qualityOperation(
        db,
        "workflow_actor_authorities",
        p,
        u.id,
        v.operation,
        v,
      );
      if (retry.existing) return retry.existing;
      const row = (
        await db.query(
          `INSERT INTO workflow_actor_authorities(project_id,member_id,currency,max_amount,revision,active,reason,actor,operation,fingerprint)
           VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING id,revision`,
          [
            p,
            v.memberId,
            v.currency,
            v.maxAmount,
            v.expectedRevision + 1,
            v.active,
            v.reason,
            u.id,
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
        "workflow.authority.updated",
        row.id,
        row.revision,
      );
      return row;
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
      const configuredSteps = v.steps ?? [];
      const reviewers = v.steps
        ? configuredSteps.map((s) => s.reviewerId)
        : (v.reviewers ?? []);
      if (new Set(reviewers).size !== reviewers.length)
        throw new BadRequestException(
          "Every approval step requires a different reviewer.",
        );
      if (v.steps && configuredSteps.length > 0) {
        if (!configuredSteps.some((s) => s.conditionType === "always"))
          throw new BadRequestException(
            "Approval chain requires at least one unconditional step so submissions are never unreachable.",
          );
        for (const s of configuredSteps) {
          if (s.requiredRole === "owner" && s.reviewerId !== access.owner_id)
            throw new BadRequestException(
              "An owner-role approval step must assign the organization owner.",
            );
        }
      }
      if (
        (v.conditionType === "min_amount" &&
          (!v.conditionAmount || !v.conditionCurrency)) ||
        (v.conditionType === "classification" && !v.conditionClassification)
      ) {
        throw new BadRequestException("Policy condition rule is incomplete.");
      }
      const row = (
        await db.query(
          `INSERT INTO document_review_chains(project_id,audience,revision,reviewers,reason,actor,operation,fingerprint,deadline_minutes,escalation_recipient,route_kind,workflow_name,step_count,condition_type,condition_amount,condition_currency,condition_classification)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17) RETURNING id`,
          [
            p,
            v.audience,
            v.expectedRevision + 1,
            reviewers,
            v.reason,
            u.id,
            v.operation,
            retry.fingerprint,
            v.deadlineMinutes ?? null,
            v.escalationRecipient ?? null,
            v.route ?? "default",
            v.workflowName ?? "Standard approval chain",
            v.steps ? configuredSteps.length : 0,
            v.conditionType,
            v.conditionAmount ?? null,
            v.conditionCurrency ?? null,
            v.conditionClassification ?? null,
          ],
        )
      ).rows[0];
      if (v.steps && configuredSteps.length > 0) {
        let order = 1;
        for (const s of configuredSteps) {
          await db.query(
            `INSERT INTO document_review_chain_steps(project_id,chain_id,step_order,step_label,reviewer_id,required_role,max_amount,currency,require_evidence,condition_type,condition_amount,condition_currency,condition_classification,deadline_minutes,escalation_recipient)
             VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)`,
            [
              p,
              row.id,
              order++,
              s.stepLabel,
              s.reviewerId,
              s.requiredRole,
              s.maxAmount ?? null,
              s.currency ?? null,
              s.requireEvidence,
              s.conditionType,
              s.conditionAmount ?? null,
              s.conditionCurrency ?? null,
              s.conditionClassification ?? null,
              s.deadlineMinutes ?? null,
              s.escalationRecipient ?? null,
            ],
          );
        }
      }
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
      let pinnedSteps: Record<string, unknown>[] | null = null;
      if (v.chain) {
        const stepRows = (
          await db.query(
            `SELECT step_order,step_label,reviewer_id,required_role,max_amount::text,currency,require_evidence,
                    condition_type,condition_amount::text,condition_currency,condition_classification,
                    deadline_minutes,escalation_recipient
             FROM document_review_chain_steps WHERE project_id=$1 AND chain_id=$2 ORDER BY step_order`,
            [p, v.chain],
          )
        ).rows;
        if (stepRows.length > 0) {
          const matched = stepRows.filter((s) => {
            if (s.condition_type === "always") return true;
            if (s.condition_type === "min_amount") {
              return (
                v.amount !== undefined &&
                v.currency === s.condition_currency &&
                toCents(v.amount) >= toCents(s.condition_amount)
              );
            }
            if (s.condition_type === "classification") {
              return v.classification === s.condition_classification;
            }
            return false;
          });
          if (matched.length === 0) {
            throw new BadRequestException(
              "No approval steps apply to this submission.",
            );
          }
          if (matched.some((s) => s.reviewer_id === u.id)) {
            throw new ForbiddenException(
              "The submitter cannot review their own document.",
            );
          }
          pinnedSteps = matched.map((s, idx) => ({
            step: idx + 1,
            label: s.step_label,
            reviewer: s.reviewer_id,
            requiredRole: s.required_role,
            maxAmount: s.max_amount,
            currency: s.currency,
            requireEvidence: Boolean(s.require_evidence),
            deadlineMinutes: s.deadline_minutes,
            escalationRecipient: s.escalation_recipient,
          }));
        }
      }
      const file = await storeDocument(p, v);
      const row = (
        await db.query(
          `INSERT INTO document_candidates(project_id,name,audience,attempt,base_revision,actor,reviewer,note,object_key,digest,media_type,page_count,operation,fingerprint,chain_id,folder_id,classification,amount,currency,pinned_steps)
     VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20) RETURNING id`,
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
            v.folderId ?? null,
            v.classification,
            v.amount ?? null,
            v.currency ?? null,
            pinnedSteps ? JSON.stringify(pinnedSteps) : null,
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
          `SELECT c.reviewer,c.folder_id,c.classification,c.pinned_steps,c.amount::text,c.currency,
                  v.reviewed_steps,v.next_reviewer
           FROM document_candidates c
           JOIN document_review_progress v ON v.id=c.id
           WHERE c.project_id=$1 AND c.id=$2`,
          [p, candidate],
        )
      ).rows[0];
      if (!item) throw new NotFoundException();
      let evidence: { key: string; hash: string; type: string } | null = null;
      if (v.image || v.pdf) {
        evidence = await storeDocument(
          p,
          v.pdf ? { pdf: v.pdf } : { image: v.image! },
        );
      }
      const nextStepIdx = Number(item.reviewed_steps ?? 0);
      const pinnedStep =
        Array.isArray(item.pinned_steps) && item.pinned_steps[nextStepIdx]
          ? item.pinned_steps[nextStepIdx]
          : null;
      if (v.outcome === "approve" && pinnedStep?.requireEvidence && !evidence) {
        throw new BadRequestException(
          "Mandatory supporting evidence is required to approve this step.",
        );
      }
      const result = (
        await db.query(
          `INSERT INTO document_candidate_reviews(project_id,candidate_id,actor,outcome,reason,operation,fingerprint,evidence_object_key,evidence_digest,evidence_media_type)
    VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING id`,
          [
            p,
            candidate,
            u.id,
            v.outcome,
            v.reason,
            v.operation,
            retry.fingerprint,
            evidence?.key ?? null,
            evidence?.hash ?? null,
            evidence?.type ?? null,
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
        if (published) {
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
          if (item.folder_id) {
            const curF = (
              await db.query(
                "SELECT COALESCE(max(revision),0)::integer AS rev FROM document_filings WHERE project_id=$1 AND document_id=$2",
                [p, published.document_id],
              )
            ).rows[0];
            await db.query(
              `INSERT INTO document_filings(project_id,document_id,revision,folder_id,classification,discipline,tags,managers_only,note,actor,operation,fingerprint)
               VALUES($1,$2,$3,$4,$5,'Approval workflow','{}'::text[],false,$6,$7,$8,$9)`,
              [
                p,
                published.document_id,
                Number(curF?.rev ?? 0) + 1,
                item.folder_id,
                item.classification ?? "general",
                "Filed from approved workflow submission",
                u.id,
                v.operation,
                retry.fingerprint,
              ],
            );
          }
        }
      }
      return result;
    });
  }
  @Get(":candidate/steps/:step/evidence")
  @Header("Cache-Control", "private, no-store")
  @Header("X-Content-Type-Options", "nosniff")
  async stepEvidence(
    @Req() req: IncomingMessage,
    @Param("p") p: string,
    @Param("candidate") candidate: string,
    @Param("step") rawStep: string,
  ) {
    const user = await identity(req);
    const step = z.coerce.number().int().min(1).max(12).parse(rawStep);
    id.parse(candidate);
    const row = await transaction(async (db) => {
      await projectAccess(db, p, user.id, true);
      return (
        await db.query(
          `SELECT evidence_object_key,evidence_media_type
           FROM document_candidate_reviews
           WHERE project_id=$1 AND candidate_id=$2 AND step=$3`,
          [p, candidate, step],
        )
      ).rows[0];
    });
    if (!row?.evidence_object_key)
      throw new NotFoundException("Approval evidence unavailable.");
    return new StreamableFile(await readPhoto(row.evidence_object_key), {
      type: row.evidence_media_type,
      disposition: "attachment",
    });
  }
}
