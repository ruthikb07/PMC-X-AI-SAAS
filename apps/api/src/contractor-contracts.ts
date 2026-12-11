import {
  Body,
  ConflictException,
  Controller,
  ForbiddenException,
  Get,
  Header,
  NotFoundException,
  Param,
  Post,
  Req,
} from "@nestjs/common";
import type { IncomingMessage } from "node:http";
import type { PoolClient } from "pg";
import { z } from "zod";
import { audit, identity, projectCapability, transaction } from "./access.ts";
import { qualityOperation } from "./quality-operation.ts";

const currencies = ["AED", "EUR", "GBP", "INR", "USD"] as const;
const percent = z.string().regex(/^(100(\.0{1,3})?|\d{1,2}(\.\d{1,3})?)$/);
const positiveMoney = z
  .string()
  .regex(/^\d{1,30}(\.\d{1,2})?$/)
  .refine((v) => /[1-9]/.test(v), "Contract value must exceed zero.");
const money = z.string().regex(/^\d{1,30}(\.\d{1,2})?$/);
const signedMoney = z.string().regex(/^[+-]?\d{1,30}(\.\d{1,2})?$/);
const reasonText = z.string().trim().min(1).max(1600);
const version = z.int().min(0).max(2147483646);

const contractInput = z
  .strictObject({
    operation: z.uuid(),
    reference: z.string().trim().min(1).max(64).toUpperCase(),
    title: z.string().trim().min(1).max(200),
    contractor: z.uuid(),
    contractorRevision: z.int().positive(),
    package: z.uuid(),
    currency: z.enum(currencies),
    contractValue: positiveMoney,
    commencementOn: z.iso.date(),
    completionOn: z.iso.date(),
    defectLiabilityDays: z.int().min(0).max(3650),
    retentionPercent: percent,
    retentionCap: money,
    deductionPercent: percent,
    deductionBasis: z.string().trim().min(1).max(1000),
    advanceLimit: money.default("0"),
    scope: z.string().trim().min(1).max(2000),
    document: z.uuid(),
    documentRevision: z.int().positive(),
  })
  .refine(
    (v) => v.completionOn >= v.commencementOn,
    "Completion date must follow or equal commencement date.",
  );

const eventInput = z.strictObject({
  operation: z.uuid(),
  expectedVersion: version,
  action: z.enum(["approve", "return", "suspend", "reinstate", "close"]),
  reason: reasonText,
});

const amendmentInput = z
  .strictObject({
    operation: z.uuid(),
    expectedAmendmentNumber: version,
    reference: z.string().trim().min(1).max(64).toUpperCase(),
    valueDelta: signedMoney.default("0"),
    newCompletionOn: z.iso.date().nullable().optional(),
    newRetentionPercent: percent.nullable().optional(),
    newRetentionCap: money.nullable().optional(),
    reason: reasonText,
    document: z.uuid(),
    documentRevision: z.int().positive(),
  })
  .refine(
    (v) =>
      /[1-9]/.test(v.valueDelta) ||
      v.newCompletionOn != null ||
      v.newRetentionPercent != null ||
      v.newRetentionCap != null,
    "Change the contract value, completion date, or retention terms.",
  );

const amendmentReviewInput = z.strictObject({
  operation: z.uuid(),
  decision: z.enum(["approved", "returned"]),
  reason: reasonText,
});

async function lockContracts(db: PoolClient, p: string) {
  await db.query(
    "SELECT pg_advisory_xact_lock(hashtextextended($1::uuid::text,5))",
    [p],
  );
  await db.query(
    "SELECT pg_advisory_xact_lock(hashtextextended($1::uuid::text,7))",
    [p],
  );
  await db.query(
    "SELECT pg_advisory_xact_lock(hashtextextended($1::uuid::text,82))",
    [p],
  );
}

@Controller("v1/projects/:p/contracts")
export class ContractorContractsController {
  @Get()
  @Header("Cache-Control", "private, no-store")
  async register(@Req() req: IncomingMessage, @Param("p") p: string) {
    const user = await identity(req);
    return transaction(async (db) => {
      await db.query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ");
      await projectCapability(db, p, user.id, "commercial");

      const contractors = (
        await db.query(
          `SELECT DISTINCT ON (c.id) c.id, c.code, cr.revision, cr.name, cr.trade, cr.active
          FROM contractors c JOIN contractor_revisions cr ON (cr.project_id,cr.contractor_id)=(c.project_id,c.id)
          WHERE c.project_id = $1 ORDER BY c.id, cr.revision DESC`,
          [p],
        )
      ).rows.filter((c) => c.active);

      const packages = (
        await db.query(
          "SELECT id, name FROM packages WHERE project_id=$1 ORDER BY name, id",
          [p],
        )
      ).rows;

      const documents = (
        await db.query(
          `SELECT d.id, d.name, max(r.revision) AS revision
          FROM documents d JOIN document_revisions r ON (r.project_id,r.document_id)=(d.project_id,d.id)
          WHERE d.project_id = $1 GROUP BY d.id ORDER BY d.name, d.id`,
          [p],
        )
      ).rows;

      const contracts = (
        await db.query(
          `SELECT c.id, c.reference, c.title, c.contractor_id AS contractor, c.contractor_revision AS "contractorRevision",
            cr.name AS "contractorName", c.package_id AS package, pkg.name AS "packageName",
            c.currency, c.contract_value::text AS "contractValue",
            c.approved_value_delta::text AS "approvedValueDelta",
            c.effective_contract_value::text AS "effectiveContractValue",
            c.commencement_on::text AS "commencementOn",
            c.completion_on::text AS "completionOn",
            c.effective_completion_on::text AS "effectiveCompletionOn",
            c.defect_liability_days AS "defectLiabilityDays",
            c.retention_percent::text AS "retentionPercent",
            c.effective_retention_percent::text AS "effectiveRetentionPercent",
            c.retention_cap::text AS "retentionCap",
            c.effective_retention_cap::text AS "effectiveRetentionCap",
            c.deduction_percent::text AS "deductionPercent",
            c.deduction_basis AS "deductionBasis",
            c.advance_limit::text AS "advanceLimit",
            c.scope, c.document_id AS document, c.document_revision AS "documentRevision",
            d.name AS "documentName", c.actor, u.name AS preparer,
            c.version, c.last_actor AS "lastActor", c.status,
            c.approved_amendments_count AS "approvedAmendmentsCount",
            c.submitted_at::text AS "submittedAt",
            c.approved_at::text AS "approvedAt",
            coalesce((
              SELECT sum(l.amount) FROM work_orders o
              JOIN work_order_decisions wd ON (wd.project_id,wd.order_id)=(o.project_id,o.id) AND wd.decision='issued'
              JOIN effective_work_order_lines l ON (l.project_id,l.order_id)=(o.project_id,o.id)
              WHERE o.project_id = c.project_id AND o.contract_id = c.id
            ),0)::numeric(32,2)::text AS "issuedOrdersTotal",
            coalesce((
              SELECT jsonb_agg(jsonb_build_object('action',e.action,'reason',e.reason,'actor',e.actor,'name',eu.name,'at',e.recorded_at) ORDER BY e.version)
              FROM contractor_contract_events e JOIN "user" eu ON eu.id=e.actor
              WHERE (e.project_id,e.contract_id)=(c.project_id,c.id)
            ),'[]'::jsonb) AS events,
            coalesce((
              SELECT jsonb_agg(jsonb_build_object(
                'id', a.id, 'amendmentNumber', a.amendment_number, 'reference', a.reference,
                'valueDelta', a.value_delta::text,
                'newCompletionOn', a.new_completion_on::text,
                'newRetentionPercent', a.new_retention_percent::text,
                'newRetentionCap', a.new_retention_cap::text,
                'reason', a.reason, 'document', a.document_id, 'documentRevision', a.document_revision,
                'documentName', ad.name, 'actor', a.actor, 'preparer', au.name,
                'submittedAt', a.submitted_at::text,
                'status', coalesce(ar.decision,'submitted'),
                'reviewer', aru.name, 'reviewReason', ar.reason, 'reviewedAt', ar.reviewed_at::text
              ) ORDER BY a.amendment_number DESC)
              FROM contractor_contract_amendments a
              JOIN documents ad ON (ad.project_id,ad.id)=(a.project_id,a.document_id)
              JOIN "user" au ON au.id=a.actor
              LEFT JOIN contractor_contract_amendment_reviews ar ON (ar.project_id,ar.amendment_id)=(a.project_id,a.id)
              LEFT JOIN "user" aru ON aru.id=ar.actor
              WHERE (a.project_id,a.contract_id)=(c.project_id,c.id)
            ),'[]'::jsonb) AS amendments
          FROM effective_contractor_contracts c
          JOIN contractor_revisions cr ON (cr.project_id,cr.contractor_id,cr.revision)=(c.project_id,c.contractor_id,c.contractor_revision)
          JOIN packages pkg ON (pkg.project_id,pkg.id)=(c.project_id,c.package_id)
          JOIN documents d ON (d.project_id,d.id)=(c.project_id,c.document_id)
          JOIN "user" u ON u.id=c.actor
          WHERE c.project_id = $1
          ORDER BY c.submitted_at DESC, c.id`,
          [p],
        )
      ).rows;

      return { viewer: user.id, contractors, packages, documents, contracts };
    });
  }

  @Post()
  async create(
    @Req() req: IncomingMessage,
    @Param("p") p: string,
    @Body() raw: unknown,
  ) {
    const user = await identity(req);
    const v = contractInput.parse(raw);
    return transaction(async (db) => {
      const ac = await projectCapability(db, p, user.id, "commercial");
      await lockContracts(db, p);
      const op = await qualityOperation(
        db,
        "contractor_contracts",
        p,
        user.id,
        v.operation,
        v,
      );
      if (op.existing) return op.existing;

      const dup = await db.query(
        "SELECT 1 FROM contractor_contracts WHERE project_id=$1 AND upper(trim(reference))=upper(trim($2))",
        [p, v.reference],
      );
      if (dup.rowCount) {
        throw new ConflictException(
          "This contract reference is already recorded.",
        );
      }

      const {
        rows: [saved],
      } = await db.query(
        `INSERT INTO contractor_contracts(
          project_id, reference, title, contractor_id, contractor_revision, package_id,
          currency, contract_value, commencement_on, completion_on, defect_liability_days,
          retention_percent, retention_cap, deduction_percent, deduction_basis,
          advance_limit, scope, document_id, document_revision, actor, operation, fingerprint
        ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22)
        RETURNING id`,
        [
          p,
          v.reference,
          v.title,
          v.contractor,
          v.contractorRevision,
          v.package,
          v.currency,
          v.contractValue,
          v.commencementOn,
          v.completionOn,
          v.defectLiabilityDays,
          v.retentionPercent,
          v.retentionCap,
          v.deductionPercent,
          v.deductionBasis,
          v.advanceLimit,
          v.scope,
          v.document,
          v.documentRevision,
          user.id,
          v.operation,
          op.fingerprint,
        ],
      );
      await audit(
        db,
        ac.company_id,
        p,
        user.id,
        "contract.submitted",
        saved.id,
        1,
        { reference: v.reference },
      );
      return saved;
    });
  }

  @Post(":id/events")
  async decide(
    @Req() req: IncomingMessage,
    @Param("p") p: string,
    @Param("id") rawId: string,
    @Body() raw: unknown,
  ) {
    const user = await identity(req);
    const id = z.uuid().parse(rawId);
    const v = eventInput.parse(raw);
    return transaction(async (db) => {
      const ac = await projectCapability(db, p, user.id, "commercial");
      await lockContracts(db, p);
      const op = await qualityOperation(
        db,
        "contractor_contract_events",
        p,
        user.id,
        v.operation,
        [id, v.expectedVersion, v.action, v.reason],
      );
      if (op.existing) return op.existing;

      const contract = (
        await db.query(
          "SELECT id, reference, version, status, actor, last_actor FROM effective_contractor_contracts WHERE project_id=$1 AND id=$2",
          [p, id],
        )
      ).rows[0];
      if (!contract)
        throw new NotFoundException("Contractor contract unavailable.");
      if (contract.version !== v.expectedVersion) {
        throw new ConflictException(
          "Refresh the contract register before recording this decision.",
        );
      }
      if (
        (v.action === "approve" || v.action === "return") &&
        contract.actor === user.id
      ) {
        throw new ForbiddenException(
          "A different project manager must approve or return this contract.",
        );
      }
      if (v.action === "reinstate" && contract.last_actor === user.id) {
        throw new ForbiddenException(
          "A different project manager must reinstate a suspended contract.",
        );
      }

      const nextVersion = contract.version + 1;
      const {
        rows: [saved],
      } = await db.query(
        `INSERT INTO contractor_contract_events(project_id, contract_id, version, action, reason, actor, operation, fingerprint)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id`,
        [
          p,
          id,
          nextVersion,
          v.action,
          v.reason,
          user.id,
          v.operation,
          op.fingerprint,
        ],
      );
      await audit(
        db,
        ac.company_id,
        p,
        user.id,
        "contract." + v.action,
        id,
        nextVersion,
        { reference: contract.reference },
      );
      return { id: saved.id, version: nextVersion };
    });
  }

  @Post(":id/amendments")
  async submitAmendment(
    @Req() req: IncomingMessage,
    @Param("p") p: string,
    @Param("id") rawId: string,
    @Body() raw: unknown,
  ) {
    const user = await identity(req);
    const id = z.uuid().parse(rawId);
    const v = amendmentInput.parse(raw);
    return transaction(async (db) => {
      const ac = await projectCapability(db, p, user.id, "commercial");
      await lockContracts(db, p);
      const op = await qualityOperation(
        db,
        "contractor_contract_amendments",
        p,
        user.id,
        v.operation,
        [id, v],
      );
      if (op.existing) return op.existing;

      const dup = await db.query(
        "SELECT 1 FROM contractor_contract_amendments WHERE project_id=$1 AND upper(trim(reference))=upper(trim($2))",
        [p, v.reference],
      );
      if (dup.rowCount) {
        throw new ConflictException(
          "This amendment reference is already recorded.",
        );
      }

      const nextNum = v.expectedAmendmentNumber + 1;
      const {
        rows: [saved],
      } = await db.query(
        `INSERT INTO contractor_contract_amendments(
          project_id, contract_id, amendment_number, reference,
          value_delta, new_completion_on, new_retention_percent, new_retention_cap,
          reason, document_id, document_revision, actor, operation, fingerprint
        ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)
        RETURNING id`,
        [
          p,
          id,
          nextNum,
          v.reference,
          v.valueDelta,
          v.newCompletionOn ?? null,
          v.newRetentionPercent ?? null,
          v.newRetentionCap ?? null,
          v.reason,
          v.document,
          v.documentRevision,
          user.id,
          v.operation,
          op.fingerprint,
        ],
      );
      await audit(
        db,
        ac.company_id,
        p,
        user.id,
        "contract.amendment.submitted",
        saved.id,
        nextNum,
        { contract: id, reference: v.reference },
      );
      return saved;
    });
  }

  @Post("amendments/:aid/review")
  async reviewAmendment(
    @Req() req: IncomingMessage,
    @Param("p") p: string,
    @Param("aid") rawAid: string,
    @Body() raw: unknown,
  ) {
    const user = await identity(req);
    const aid = z.uuid().parse(rawAid);
    const v = amendmentReviewInput.parse(raw);
    return transaction(async (db) => {
      const ac = await projectCapability(db, p, user.id, "commercial");
      await lockContracts(db, p);
      const op = await qualityOperation(
        db,
        "contractor_contract_amendment_reviews",
        p,
        user.id,
        v.operation,
        [aid, v.decision, v.reason],
      );
      if (op.existing) return op.existing;

      const amd = (
        await db.query(
          `SELECT a.id, a.contract_id, a.amendment_number, a.actor, r.id AS review_id
          FROM contractor_contract_amendments a
          LEFT JOIN contractor_contract_amendment_reviews r ON (r.project_id,r.amendment_id)=(a.project_id,a.id)
          WHERE a.project_id=$1 AND a.id=$2`,
          [p, aid],
        )
      ).rows[0];
      if (!amd) throw new NotFoundException("Contract amendment unavailable.");
      if (amd.review_id) {
        throw new ConflictException(
          "This contract amendment was already reviewed.",
        );
      }
      if (amd.actor === user.id) {
        throw new ForbiddenException(
          "A different project manager must review this contract amendment.",
        );
      }

      const {
        rows: [saved],
      } = await db.query(
        `INSERT INTO contractor_contract_amendment_reviews(project_id, amendment_id, decision, reason, actor, operation, fingerprint)
        VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id`,
        [p, aid, v.decision, v.reason, user.id, v.operation, op.fingerprint],
      );
      await audit(
        db,
        ac.company_id,
        p,
        user.id,
        "contract.amendment." + v.decision,
        aid,
        amd.amendment_number,
        { contract: amd.contract_id },
      );
      return { id: saved.id, status: v.decision };
    });
  }
}
