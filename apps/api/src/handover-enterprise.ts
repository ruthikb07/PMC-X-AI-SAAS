import {
  fieldReadableDocument,
  fieldReadablePackage,
} from "./document-visibility.ts";
import { readPhoto } from "./storage.ts";
import { requireExternalExports } from "./export-policy.ts";
import {
  BadRequestException,
  Body,
  CanActivate,
  ConflictException,
  Controller,
  ExecutionContext,
  ForbiddenException,
  Get,
  Header,
  Injectable,
  NotFoundException,
  Param,
  Post,
  Req,
  Res,
  UnauthorizedException,
} from "@nestjs/common";
import { createHash, createHmac, randomBytes, randomUUID } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";
import type { PoolClient } from "pg";
import { z } from "zod";
import {
  audit,
  identity,
  lockMembership,
  projectAccess,
  transaction,
} from "./access.ts";
import { pool } from "./config.ts";
import { qualityOperation } from "./quality-operation.ts";

import {
  entitlementSchema,
  managedPlans,
  authorizedPlan,
  verifiedRevision,
} from "./plan-grant.ts";
const id = z.uuid();
const currencies = z.enum(["AED", "EUR", "GBP", "INR", "USD"]);
const packageCode = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z0-9][A-Z0-9._-]{0,39}$/);

const compileSchema = z.strictObject({
  operation: id,
  code: packageCode,
  title: z.string().trim().min(1).max(200),
  packageNotes: z.string().trim().max(2000).default(""),
  supersedesId: id.optional(),
});

const reviewPackageSchema = z.strictObject({
  operation: id,
  decision: z.enum(["approved", "returned"]),
  reason: z.string().trim().min(1).max(2000),
  expectedManifestDigest: z.string().regex(/^[0-9a-f]{64}$/),
});

const archiveSchema = z.strictObject({
  operation: id,
  action: z.enum(["archived", "restored_active"]),
  handoverPackageId: id.optional(),
  retentionUntil: z.iso.date().optional(),
  reason: z.string().trim().min(1).max(2000),
});

const orgSettingsSchema = z.strictObject({
  operation: id,
  defaultCurrency: currencies,
  timezone: z.string().trim().min(1).max(80),
  codePrefix: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z0-9][A-Z0-9._-]{0,19}$/),
  fiscalYearStartMonth: z.number().int().min(1).max(12),
  retentionDays: z.number().int().min(30).max(36500),
  exportWatermark: z.string().trim().max(120).optional(),
  allowExternalExports: z.boolean().optional(),
  expectedRevision: z.number().int().nonnegative().optional(),
  reason: z.string().trim().min(1).max(1000),
});

const masterDataSchema = z.strictObject({
  operation: id,
  catalog: z.enum(["units", "trades", "severities", "issue_categories"]),
  code: packageCode,
  expectedRevision: z.number().int().min(0).max(2147483646),
  label: z.string().trim().min(1).max(120),
  description: z.string().trim().max(600).default(""),
  active: z.boolean().default(true),
  metadata: z.record(z.string(), z.unknown()).default({}),
  reason: z.string().trim().min(1).max(1000),
});

const notifPrefSchema = z.strictObject({
  operation: id,
  channels: z.array(z.enum(["in_app", "email_digest", "webhook"])).min(1),
  events: z
    .array(
      z.enum([
        "handover_package",
        "archive",
        "entitlement_expiry",
        "webhook_failure",
        "review_overdue",
      ]),
    )
    .min(1),
  muted: z.boolean().default(false),
});

const apiClientSchema = z.strictObject({
  operation: id,
  name: z.string().trim().min(1).max(120),
  scopes: z
    .array(z.enum(["read:projects", "read:handover", "read:commercial"]))
    .min(1),
});

const webhookCreateSchema = z.strictObject({
  operation: id,
  name: z.string().trim().min(1).max(120),
  url: z.string().url().max(500),
  events: z
    .array(
      z.enum([
        "handover.package.created",
        "handover.package.reviewed",
        "project.archived",
        "project.restored",
        "enterprise.test",
      ]),
    )
    .min(1),
  secret: z.string().min(16).max(200),
});

const webhookDispatchSchema = z.strictObject({
  endpointId: id.optional(),
  eventType: z.enum([
    "handover.package.created",
    "handover.package.reviewed",
    "project.archived",
    "project.restored",
    "enterprise.test",
  ]),
  dedupKey: z.string().trim().min(1).max(160),
  payload: z.record(z.string(), z.unknown()),
});

function sha256Hex(v: string | Buffer): string {
  return createHash("sha256").update(v).digest("hex");
}

function stableJson(v: unknown): string {
  if (v === null || typeof v !== "object") return JSON.stringify(v);
  if (Array.isArray(v)) return `[${v.map(stableJson).join(",")}]`;
  const rec = v as Record<string, unknown>;
  const keys = Object.keys(rec).sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${stableJson(rec[k])}`).join(",")}}`;
}

type PinnedDocument = {
  documentId: string;
  revision: number;
  name: string;
  digest: string;
};
type StoredManifest = {
  project_id: string;
  manifest_digest: string;
  checklist_snapshot: unknown;
  final_inspection_snapshot: unknown;
  snag_snapshot: unknown;
  warranty_snapshot: unknown;
  certificate_snapshot: unknown;
  document_revisions_snapshot: PinnedDocument[];
  unresolved_items: unknown;
  integrity_manifest: unknown;
};
async function verifyStoredManifest(db: PoolClient, pkg: StoredManifest) {
  const recomputedDigest = sha256Hex(
    stableJson({
      checklists: pkg.checklist_snapshot,
      finalInspections: pkg.final_inspection_snapshot,
      snagLists: pkg.snag_snapshot,
      warranties: pkg.warranty_snapshot,
      certificates: pkg.certificate_snapshot,
      documentRevisions: pkg.document_revisions_snapshot,
      unresolvedItems: pkg.unresolved_items,
      integrityManifest: pkg.integrity_manifest,
    }),
  );
  const pins = pkg.document_revisions_snapshot;
  const keys = (
    await db.query<{
      document_id: string;
      revision: number;
      object_key: string;
    }>(
      `SELECT r.document_id, r.revision, r.object_key FROM
       jsonb_to_recordset($2::jsonb) pin("documentId" uuid, revision int)
       JOIN document_revisions r ON r.project_id=$1
         AND (r.document_id,r.revision)=(pin."documentId",pin.revision)`,
      [pkg.project_id, JSON.stringify(pins)],
    )
  ).rows;
  const keysByRevision = new Map(
    keys.map((r) => [`${r.document_id}:${r.revision}`, r.object_key]),
  );
  const files = [];
  for (const pin of pins) {
    const key = keysByRevision.get(`${pin.documentId}:${pin.revision}`);
    let status: "verified" | "unavailable" | "checksum_mismatch" =
      "unavailable";
    if (key) {
      try {
        status =
          sha256Hex(await readPhoto(key)) === pin.digest
            ? "verified"
            : "checksum_mismatch";
      } catch {
        // A storage failure leaves the pinned file unverified.
      }
    }
    files.push({
      documentId: pin.documentId,
      revision: pin.revision,
      name: pin.name,
      status,
    });
  }
  const metadataVerified = recomputedDigest === pkg.manifest_digest;
  const filesVerified = files.every((file) => file.status === "verified");
  return {
    recomputedDigest,
    metadataVerified,
    filesVerified,
    integrityVerified: metadataVerified && filesVerified,
    files,
  };
}

// Serialize all changes to active capacity. Count in a subsequent statement
// so READ COMMITTED sees any transaction that finished while we waited.
export async function lockProjectCapacity(db: PoolClient, company: string) {
  await db.query("SELECT id FROM companies WHERE id=$1 FOR NO KEY UPDATE", [
    company,
  ]);
}

export async function checkProjectCapacity(
  db: PoolClient,
  company: string,
  proposedLimit?: number,
) {
  const { active, capacity } = (
    await db.query(
      `SELECT count(*)::int AS active,
      coalesce($2::integer,(SELECT max_active_projects FROM current_organization_entitlements WHERE company_id=$1)) AS capacity
     FROM projects p LEFT JOIN current_project_archive_state a ON a.project_id=p.id
     WHERE p.company_id=$1 AND NOT coalesce(a.archived,false)`,
      [company, proposedLimit ?? null],
    )
  ).rows[0];
  if (proposedLimit !== undefined) {
    if (active > proposedLimit)
      throw new ConflictException(
        `There are ${active} active projects. Archive projects before reducing the limit to ${proposedLimit}.`,
      );
    return;
  }
  await assertCompanyEntitlement(db, company, "core");
  if (capacity !== null && active >= capacity)
    throw new ForbiddenException(
      `Active project quota (${capacity}) reached. Archive a project or increase the plan limit first.`,
    );
}

export async function assertCompanyEntitlement(
  db: PoolClient,
  companyId: string,
  requiredModule: string,
) {
  const row = (
    await db.query(
      `SELECT plan_name,status,effective_from::text,expires_on::text,enabled_modules,
              ${verifiedRevision} AS verified,
              (expires_on < CURRENT_DATE OR effective_from > CURRENT_DATE) AS out_of_window
       FROM current_organization_entitlements WHERE company_id=$1`,
      [companyId],
    )
  ).rows[0];
  if (managedPlans() && !row?.verified)
    throw new ForbiddenException(
      "An approved plan is required. Contact the subscription team.",
    );
  if (!row) return;
  if (row.status !== "active" || row.out_of_window) {
    throw new ForbiddenException(
      `Organization entitlement (${row.plan_name}) is ${row.out_of_window ? "expired" : row.status}.`,
    );
  }
  const mods: string[] = row.enabled_modules ?? [];
  if (!mods.includes(requiredModule)) {
    throw new ForbiddenException(
      `Module '${requiredModule}' is disabled under active plan '${row.plan_name}'.`,
    );
  }
}

async function emitCompanyNotification(
  db: PoolClient,
  params: {
    companyId: string;
    projectId: string | null;
    recipientIds: string[];
    category: string;
    severity: "info" | "warning" | "critical";
    title: string;
    body: string;
    entityType: string;
    entityId: string;
    dedupKey: string;
  },
) {
  const recipients = Array.from(new Set(params.recipientIds));
  for (const rId of recipients) {
    const pref = (
      await db.query(
        `SELECT muted FROM enterprise_notification_preferences
         WHERE company_id=$1 AND user_id=$2 ORDER BY revision DESC LIMIT 1`,
        [params.companyId, rId],
      )
    ).rows[0];
    if (pref?.muted) continue;
    await db.query(
      `INSERT INTO enterprise_notifications(company_id,project_id,recipient_id,category,severity,title,body,entity_type,entity_id,dedup_key)
       VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
       ON CONFLICT(company_id,recipient_id,dedup_key) DO NOTHING`,
      [
        params.companyId,
        params.projectId,
        rId,
        params.category,
        params.severity,
        params.title,
        params.body,
        params.entityType,
        params.entityId,
        params.dedupKey,
      ],
    );
  }
}

async function sendSignedWebhookAttempt(
  db: PoolClient,
  endpoint: {
    id: string;
    company_id: string;
    url: string;
    secret_hmac: string;
    api_version: string;
  },
  eventType: string,
  dedupKey: string,
  payload: Record<string, unknown>,
  existingDeliveryId?: string,
) {
  const bodyJson = stableJson({
    apiVersion: endpoint.api_version,
    eventType,
    dedupKey,
    companyId: endpoint.company_id,
    data: payload,
  });
  const sig = createHmac("sha256", endpoint.secret_hmac)
    .update(bodyJson)
    .digest("hex");

  let deliveryId = existingDeliveryId;
  if (!deliveryId) {
    const inserted = (
      await db.query(
        `INSERT INTO enterprise_webhook_deliveries(company_id,endpoint_id,event_type,dedup_key,payload,signature_sha256,attempt_count,status)
         VALUES($1,$2,$3,$4,$5,$6,1,'pending')
         ON CONFLICT(endpoint_id,dedup_key) DO NOTHING
         RETURNING id`,
        [
          endpoint.company_id,
          endpoint.id,
          eventType,
          dedupKey,
          JSON.stringify(payload),
          sig,
        ],
      )
    ).rows[0];
    if (!inserted) {
      const existing = (
        await db.query(
          "SELECT * FROM enterprise_webhook_deliveries WHERE endpoint_id=$1 AND dedup_key=$2",
          [endpoint.id, dedupKey],
        )
      ).rows[0];
      return { deduplicated: true, delivery: existing };
    }
    deliveryId = inserted.id;
  }

  let status: "delivered" | "failed" = "failed";
  let httpStatus: number | null = null;
  let errorMsg: string | null = null;
  try {
    const resp = await fetch(endpoint.url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-COS-API-Version": endpoint.api_version,
        "X-COS-Event": eventType,
        "X-COS-Delivery-Id": String(deliveryId),
        "X-COS-Idempotency-Key": dedupKey,
        "X-COS-Signature-256": `sha256=${sig}`,
      },
      body: bodyJson,
      signal: AbortSignal.timeout(4000),
    });
    httpStatus = resp.status;
    if (resp.ok) status = "delivered";
    else errorMsg = `HTTP ${resp.status}`;
  } catch (err) {
    errorMsg = (err as Error).message.slice(0, 400);
  }

  const updated = (
    await db.query(
      `UPDATE enterprise_webhook_deliveries
       SET status=$2,
           attempt_count=CASE WHEN $5 THEN attempt_count + 1 ELSE attempt_count END,
           last_http_status=$3,
           last_error=$4,
           delivered_at=CASE WHEN $2='delivered' THEN clock_timestamp() ELSE delivered_at END
       WHERE id=$1
       RETURNING *`,
      [deliveryId, status, httpStatus, errorMsg, Boolean(existingDeliveryId)],
    )
  ).rows[0];
  return { deduplicated: false, delivery: updated };
}

@Injectable()
export class ArchivalGuard implements CanActivate {
  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest<
      IncomingMessage & {
        originalUrl?: string;
        url?: string;
        body?: Record<string, unknown>;
      }
    >();
    const method = (req.method ?? "GET").toUpperCase();
    if (["GET", "HEAD", "OPTIONS"].includes(method)) return true;
    const rawPath = String(req.originalUrl ?? req.url ?? "").split("?")[0];
    const match = rawPath.match(
      /^\/v1\/projects\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})(?:\/(.*))?$/i,
    );
    if (!match) return true;
    const projectId = match[1];
    const subPath = match[2] ?? "";
    const actor = await identity(req);
    const state = (
      await pool.query(
        `SELECT m.role,a.archived,a.reason FROM members m
       LEFT JOIN current_project_archive_state a ON a.project_id=m.project_id
       WHERE m.project_id=$1 AND m.user_id=$2 AND m.revoked_at IS NULL`,
        [projectId, actor.id],
      )
    ).rows[0];
    if (!state) throw new NotFoundException("Project unavailable.");
    if (state.role === "client_viewer")
      throw new ForbiddenException("This project membership is read-only.");
    if (
      subPath === "handover-packages/archive" &&
      req.body &&
      typeof req.body === "object" &&
      (req.body as { action?: string }).action === "restored_active"
    ) {
      return true;
    }
    if (state.archived) {
      throw new ConflictException(
        `Project is archived and read-only (${state.reason}). Restore project to active status to make changes.`,
      );
    }
    return true;
  }
}

@Controller("v1/projects/:p/handover-packages")
export class HandoverPackagesController {
  @Get()
  @Header("Cache-Control", "private, no-store")
  async list(@Req() req: IncomingMessage, @Param("p") p: string) {
    const user = await identity(req);
    return transaction(async (db) => {
      await db.query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ");
      const ac = await projectAccess(db, p, user.id);
      const packages = (
        await db.query(
          `SELECT hp.*, u.name AS compiler_name,
                  a.decision AS approval_decision, a.reason AS approval_reason,
                  a.actor AS approval_actor, au.name AS approver_name, a.recorded_at AS approved_at
           FROM handover_packages hp
           JOIN "user" u ON u.id = hp.actor
           LEFT JOIN handover_package_approvals a ON a.package_id = hp.id
           LEFT JOIN "user" au ON au.id = a.actor
           WHERE hp.project_id=$1 AND ($2 OR ${fieldReadablePackage})
           ORDER BY hp.code, hp.revision DESC`,
          [p, ac.role === "manager"],
        )
      ).rows;
      const archiveEvents = (
        await db.query(
          `SELECT e.id,e.project_id,e.revision,e.action,hp.id AS handover_package_id,
                  e.retention_until,e.reason,e.actor,e.recorded_at,u.name AS actor_name
           FROM project_archive_events e
           JOIN "user" u ON u.id = e.actor
           LEFT JOIN handover_packages hp ON (hp.project_id,hp.id)=(e.project_id,e.handover_package_id)
             AND ($2 OR ${fieldReadablePackage})
           WHERE e.project_id=$1
           ORDER BY e.revision DESC`,
          [p, ac.role === "manager"],
        )
      ).rows;
      const currentArchive = archiveEvents[0] ?? null;
      return {
        manager: ac.role === "manager",
        companyOwner: ac.owner_id === user.id,
        archived: currentArchive?.action === "archived",
        currentArchive,
        archiveEvents,
        packages,
      };
    });
  }

  @Post()
  async compile(
    @Req() req: IncomingMessage,
    @Param("p") p: string,
    @Body() raw: unknown,
  ) {
    const user = await identity(req);
    const v = compileSchema.parse(raw);
    return transaction(async (db) => {
      await lockMembership(db, p);
      const ac = await projectAccess(db, p, user.id, true);
      await assertCompanyEntitlement(db, ac.company_id, "handover");
      const op = await qualityOperation(
        db,
        "handover_packages",
        p,
        user.id,
        v.operation,
        v,
      );
      if (op.existing) return op.existing;

      const latestRevRow = (
        await db.query(
          "SELECT coalesce(max(revision),0)::int AS rev FROM handover_packages WHERE project_id=$1 AND code=$2",
          [p, v.code],
        )
      ).rows[0];
      const nextRev = Number(latestRevRow.rev) + 1;

      if (v.supersedesId) {
        const sup = (
          await db.query(
            "SELECT id FROM handover_packages WHERE project_id=$1 AND id=$2",
            [p, v.supersedesId],
          )
        ).rows[0];
        if (!sup) {
          throw new BadRequestException(
            "Unknown supersedesId handover package.",
          );
        }
      }

      // 1. Checklists + closures + latest item status
      const checklists = (
        await db.query(
          `SELECT l.id,l.reference,l.title,l.due_on::text,l.items,
                  c.id AS closure_id,c.reason AS closure_reason,c.recorded_at::text AS closed_at
           FROM handover_checklists l
           LEFT JOIN handover_checklist_closures c ON c.checklist_id = l.id
           WHERE l.project_id=$1 ORDER BY l.reference`,
          [p],
        )
      ).rows;

      // 2. Final inspection appointments + latest inspection + review
      const finalInspections = (
        await db.query(
          `SELECT a.id,a.reference,a.area,a.due_on::text,a.code AS template_code,a.template_revision,
                  c.id AS cancellation_id,q.id AS inspection_id,v.decision AS review_decision,v.reason AS review_reason
           FROM final_inspection_appointments a
           LEFT JOIN final_inspection_cancellations c ON c.appointment_id = a.id
           LEFT JOIN LATERAL (
             SELECT q.id FROM quality_inspections q
             WHERE q.final_appointment_id = a.id
               AND NOT EXISTS(SELECT 1 FROM quality_inspections nx WHERE nx.previous_id = q.id)
             LIMIT 1
           ) q ON true
           LEFT JOIN inspection_reviews v ON v.inspection_id = q.id
           WHERE a.project_id=$1 ORDER BY a.reference`,
          [p],
        )
      ).rows;

      // 3. Snag lists + closures + unresolved snag items
      const snagLists = (
        await db.query(
          `SELECT sl.id,sl.reference,sl.walked_on::text,sc.id AS closure_id,sc.reason AS closure_reason,sc.recorded_at::text AS closed_at,
                  (SELECT count(*)::int FROM snag_item_register sir WHERE sir.list_id=sl.id AND sir.status <> 'verified') AS open_items
           FROM snag_lists sl
           LEFT JOIN snag_closures sc ON sc.list_id = sl.id
           WHERE sl.project_id=$1 ORDER BY sl.reference`,
          [p],
        )
      ).rows;

      // 4. Warranties (latest revision per code)
      const warranties = (
        await db.query(
          `WITH latest AS (
             SELECT DISTINCT ON (code) code,revision,asset,issuer,issuer_reference,starts_on::text,ends_on::text,document_id,document_revision,archived,recorded_at::text
             FROM warranty_revisions WHERE project_id=$1 ORDER BY code,revision DESC
           ) SELECT * FROM latest ORDER BY code`,
          [p],
        )
      ).rows;

      // 5. Certificates + withdrawals (latest revision per code)
      const certificates = (
        await db.query(
          `WITH latest AS (
             SELECT DISTINCT ON (code) id,code,revision,title,issuer,certificate_number,scope,issued_on::text,expires_on::text,document_id,document_revision,recorded_at::text
             FROM handover_certificate_revisions WHERE project_id=$1 ORDER BY code,revision DESC
           )
           SELECT l.*, w.id AS withdrawal_id, w.reason AS withdrawal_reason, w.document_id AS withdrawal_document_id, w.document_revision AS withdrawal_document_revision
           FROM latest l
           LEFT JOIN handover_certificate_withdrawals w ON w.revision_id = l.id
           ORDER BY l.code`,
          [p],
        )
      ).rows;

      // 6. Pinned documents (all project audience latest revisions + referenced historical document revisions)
      const docPairs = new Map<
        string,
        { documentId: string; revision: number }
      >();
      const projLatestDocs = (
        await db.query(
          `SELECT d.id AS document_id, max(r.revision)::int AS revision
           FROM documents d JOIN document_revisions r ON r.document_id = d.id
           WHERE d.project_id=$1 AND ${fieldReadableDocument}
           GROUP BY d.id ORDER BY d.id`,
          [p],
        )
      ).rows;
      for (const d of projLatestDocs) {
        docPairs.set(`${d.document_id}:${d.revision}`, {
          documentId: String(d.document_id),
          revision: Number(d.revision),
        });
      }
      for (const w of warranties) {
        docPairs.set(`${w.document_id}:${w.document_revision}`, {
          documentId: String(w.document_id),
          revision: Number(w.document_revision),
        });
      }
      for (const c of certificates) {
        docPairs.set(`${c.document_id}:${c.document_revision}`, {
          documentId: String(c.document_id),
          revision: Number(c.document_revision),
        });
        if (c.withdrawal_document_id) {
          docPairs.set(
            `${c.withdrawal_document_id}:${c.withdrawal_document_revision}`,
            {
              documentId: String(c.withdrawal_document_id),
              revision: Number(c.withdrawal_document_revision),
            },
          );
        }
      }

      const documentRevisions: {
        documentId: string;
        name: string;
        revision: number;
        digest: string;
        mediaType: string;
      }[] = [];
      for (const pair of Array.from(docPairs.values()).sort((a, b) =>
        `${a.documentId}:${a.revision}`.localeCompare(
          `${b.documentId}:${b.revision}`,
        ),
      )) {
        const dr = (
          await db.query(
            `SELECT d.id,d.name,r.revision,r.digest,r.media_type
             FROM documents d JOIN document_revisions r ON r.document_id=d.id
             WHERE d.project_id=$1 AND d.id=$2 AND r.revision=$3`,
            [p, pair.documentId, pair.revision],
          )
        ).rows[0];
        if (dr) {
          documentRevisions.push({
            documentId: String(dr.id),
            name: String(dr.name),
            revision: Number(dr.revision),
            digest: String(dr.digest),
            mediaType: String(dr.media_type),
          });
        }
      }

      // 7. Collect unresolved items explicitly
      const unresolvedItems: {
        kind: string;
        reference: string;
        detail: string;
      }[] = [];
      for (const cl of checklists) {
        if (!cl.closure_id) {
          unresolvedItems.push({
            kind: "handover_checklist",
            reference: String(cl.reference),
            detail: `${cl.title} remains unclosed`,
          });
        }
      }
      for (const fi of finalInspections) {
        if (!fi.cancellation_id && fi.review_decision !== "approved") {
          unresolvedItems.push({
            kind: "final_inspection",
            reference: String(fi.reference),
            detail: fi.inspection_id
              ? `Final inspection status: ${fi.review_decision ?? "awaiting_review"}`
              : "Final inspection scheduled / not yet submitted",
          });
        }
      }
      for (const sl of snagLists) {
        if (!sl.closure_id || Number(sl.open_items) > 0) {
          unresolvedItems.push({
            kind: "snag_list",
            reference: String(sl.reference),
            detail: `${sl.open_items} unverified snag item(s)${sl.closure_id ? "" : "; list unclosed"}`,
          });
        }
      }
      for (const cert of certificates) {
        if (cert.withdrawal_id) {
          unresolvedItems.push({
            kind: "withdrawn_certificate",
            reference: String(cert.code),
            detail: `Certificate R${cert.revision} withdrawn: ${cert.withdrawal_reason}`,
          });
        }
      }

      const integrityManifest = {
        code: v.code,
        revision: nextRev,
        checklistCount: checklists.length,
        finalInspectionCount: finalInspections.length,
        snagListCount: snagLists.length,
        warrantyCount: warranties.length,
        certificateCount: certificates.length,
        documentRevisionDigests: documentRevisions.map((d) => ({
          documentId: d.documentId,
          revision: d.revision,
          digest: d.digest,
        })),
        unresolvedCount: unresolvedItems.length,
      };
      const manifestDigest = sha256Hex(
        stableJson({
          checklists,
          finalInspections,
          snagLists,
          warranties,
          certificates,
          documentRevisions,
          unresolvedItems,
          integrityManifest,
        }),
      );

      const row = (
        await db.query(
          `INSERT INTO handover_packages(
             project_id,code,revision,title,package_notes,
             checklist_snapshot,final_inspection_snapshot,snag_snapshot,warranty_snapshot,certificate_snapshot,
             document_revisions_snapshot,unresolved_items,integrity_manifest,manifest_digest,
             supersedes_id,actor,operation,fingerprint
           ) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18)
           RETURNING *`,
          [
            p,
            v.code,
            nextRev,
            v.title,
            v.packageNotes,
            JSON.stringify(checklists),
            JSON.stringify(finalInspections),
            JSON.stringify(snagLists),
            JSON.stringify(warranties),
            JSON.stringify(certificates),
            JSON.stringify(documentRevisions),
            JSON.stringify(unresolvedItems),
            JSON.stringify(integrityManifest),
            manifestDigest,
            v.supersedesId ?? null,
            user.id,
            v.operation,
            op.fingerprint,
          ],
        )
      ).rows[0];
      await audit(
        db,
        ac.company_id,
        p,
        user.id,
        "handover.package.compiled",
        row.id,
        nextRev,
      );
      await emitCompanyNotification(db, {
        companyId: ac.company_id,
        projectId: p,
        recipientIds: [ac.owner_id, user.id],
        category: "handover_package",
        severity: unresolvedItems.length > 0 ? "warning" : "info",
        title: `Handover package ${v.code} R${nextRev} compiled`,
        body: `Manifest SHA-256 ${manifestDigest.slice(0, 12)} (${unresolvedItems.length} unresolved item(s)).`,
        entityType: "handover_package",
        entityId: row.id,
        dedupKey: `handover.package.compiled:${row.id}`,
      });
      return row;
    });
  }

  @Post(":pkg/review")
  async review(
    @Req() req: IncomingMessage,
    @Param("p") p: string,
    @Param("pkg") pkgId: string,
    @Body() raw: unknown,
  ) {
    id.parse(pkgId);
    const user = await identity(req);
    const v = reviewPackageSchema.parse(raw);
    return transaction(async (db) => {
      await lockMembership(db, p);
      const ac = await projectAccess(db, p, user.id, true);
      const pkg = (
        await db.query(
          "SELECT * FROM handover_packages WHERE project_id=$1 AND id=$2 FOR UPDATE",
          [p, pkgId],
        )
      ).rows[0];
      if (!pkg) throw new NotFoundException("Handover package unavailable.");
      if (pkg.actor === user.id) {
        throw new ForbiddenException(
          "An independent second manager or company owner must review the compiled handover package.",
        );
      }
      if (pkg.manifest_digest !== v.expectedManifestDigest) {
        throw new ConflictException(
          "Manifest digest mismatch; reload package before approving.",
        );
      }
      const op = await qualityOperation(
        db,
        "handover_package_approvals",
        p,
        user.id,
        v.operation,
        { pkgId, ...v },
      );
      if (op.existing) return op.existing;
      if (
        v.decision === "approved" &&
        !(await verifyStoredManifest(db, pkg)).integrityVerified
      ) {
        throw new ConflictException(
          "Verify the package files and manifest before approval.",
        );
      }
      const row = (
        await db.query(
          `INSERT INTO handover_package_approvals(project_id,package_id,decision,reason,pinned_manifest_digest,actor,operation,fingerprint)
           VALUES($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *`,
          [
            p,
            pkgId,
            v.decision,
            v.reason,
            pkg.manifest_digest,
            user.id,
            v.operation,
            op.fingerprint,
          ],
        )
      ).rows[0];
      await audit(
        db,
        ac.company_id,
        p,
        user.id,
        `handover.package.${v.decision}`,
        pkgId,
        Number(pkg.revision),
      );
      return row;
    });
  }

  @Get(":pkg/manifest")
  @Header("Cache-Control", "private, no-store")
  async manifest(
    @Req() req: IncomingMessage,
    @Param("p") p: string,
    @Param("pkg") pkgId: string,
  ) {
    id.parse(pkgId);
    const user = await identity(req);
    return transaction(async (db) => {
      await db.query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ");
      const ac = await projectAccess(db, p, user.id);
      const pkg = (
        await db.query(
          `SELECT hp.*, a.decision AS approval_decision, a.reason AS approval_reason, a.actor AS approval_actor, a.recorded_at AS approved_at
           FROM handover_packages hp
           LEFT JOIN handover_package_approvals a ON a.package_id = hp.id
           WHERE hp.project_id=$1 AND hp.id=$2 AND ($3 OR ${fieldReadablePackage})`,
          [p, pkgId, ac.role === "manager"],
        )
      ).rows[0];
      if (!pkg) throw new NotFoundException("Handover package unavailable.");

      return {
        package: pkg,
        manifestDigest: pkg.manifest_digest,
        ...(await verifyStoredManifest(db, pkg)),
      };
    });
  }

  @Post("archive")
  async archive(
    @Req() req: IncomingMessage,
    @Param("p") p: string,
    @Body() raw: unknown,
  ) {
    const user = await identity(req);
    const v = archiveSchema.parse(raw);
    return transaction(async (db) => {
      await lockMembership(db, p);
      const ac = await projectAccess(db, p, user.id, true);
      if (v.action === "restored_active" && ac.owner_id !== user.id) {
        throw new ForbiddenException(
          "Only the company owner may restore an archived project to active state.",
        );
      }
      const op = await qualityOperation(
        db,
        "project_archive_events",
        p,
        user.id,
        v.operation,
        v,
      );
      if (op.existing)
        return (
          await db.query(
            "SELECT * FROM project_archive_events WHERE project_id=$1 AND id=$2 AND actor=$3",
            [p, op.existing.id, user.id],
          )
        ).rows[0];

      const prev = (
        await db.query(
          "SELECT revision,action FROM project_archive_events WHERE project_id=$1 ORDER BY revision DESC LIMIT 1",
          [p],
        )
      ).rows[0];
      await lockProjectCapacity(db, ac.company_id);
      const currentArchived = prev?.action === "archived";
      if (v.action === "archived" && currentArchived) {
        throw new ConflictException("Project is already archived.");
      }
      if (v.action === "restored_active" && !currentArchived) {
        throw new ConflictException("Project is already active.");
      }
      if (v.action === "restored_active")
        await checkProjectCapacity(db, ac.company_id);
      if (v.handoverPackageId) {
        const pkgOk = (
          await db.query(
            "SELECT 1 FROM handover_packages WHERE project_id=$1 AND id=$2",
            [p, v.handoverPackageId],
          )
        ).rowCount;
        if (!pkgOk)
          throw new BadRequestException(
            "Unknown handover package for archival.",
          );
      }
      const nextRev = Number(prev?.revision ?? 0) + 1;
      const row = (
        await db.query(
          `INSERT INTO project_archive_events(project_id,revision,action,handover_package_id,retention_until,reason,actor,operation,fingerprint)
           VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING *`,
          [
            p,
            nextRev,
            v.action,
            v.handoverPackageId ?? null,
            v.retentionUntil ?? null,
            v.reason,
            user.id,
            v.operation,
            op.fingerprint,
          ],
        )
      ).rows[0];
      await audit(
        db,
        ac.company_id,
        p,
        user.id,
        `project.${v.action}`,
        p,
        nextRev,
      );
      await emitCompanyNotification(db, {
        companyId: ac.company_id,
        projectId: p,
        recipientIds: [ac.owner_id, user.id],
        category: "archive",
        severity: v.action === "archived" ? "warning" : "info",
        title: `Project ${v.action === "archived" ? "archived (read-only)" : "restored to active"}`,
        body: v.reason,
        entityType: "project",
        entityId: p,
        dedupKey: `project.archive:${p}:${nextRev}`,
      });
      return row;
    });
  }
}

@Controller("v1/companies/:c/enterprise")
export class EnterpriseController {
  private async companyAccess(
    db: PoolClient,
    companyId: string,
    userId: string,
    ownerOnly: boolean,
  ) {
    id.parse(companyId);
    const co = (
      await db.query("SELECT id,name,owner_id FROM companies WHERE id=$1", [
        companyId,
      ])
    ).rows[0];
    if (!co) throw new NotFoundException("Organization unavailable.");
    const isOwner = co.owner_id === userId;
    if (ownerOnly && !isOwner) {
      throw new ForbiddenException(
        "Organization owner authorization required.",
      );
    }
    if (!isOwner) {
      const mem = (
        await db.query(
          `SELECT bool_or(m.role IN ('manager','engineer')) AS legacy_access
           FROM projects p JOIN members m ON m.project_id=p.id
           WHERE p.company_id=$1 AND m.user_id=$2 AND m.revoked_at IS NULL`,
          [companyId, userId],
        )
      ).rows[0].legacy_access;
      if (mem == null) throw new NotFoundException("Organization unavailable.");
      if (!mem) throw new ForbiddenException("Organization access required.");
    }
    return { company: co, isOwner };
  }

  @Get()
  @Header("Cache-Control", "private, no-store")
  async overview(@Req() req: IncomingMessage, @Param("c") c: string) {
    const user = await identity(req);
    return transaction(async (db) => {
      await db.query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ");
      const { company, isOwner } = await this.companyAccess(
        db,
        c,
        user.id,
        false,
      );
      const settings =
        (
          await db.query(
            "SELECT * FROM current_organization_settings WHERE company_id=$1",
            [c],
          )
        ).rows[0] ?? null;
      const entitlement =
        (
          await db.query(
            `SELECT *, ${verifiedRevision} AS verified, (expires_on < CURRENT_DATE OR effective_from > CURRENT_DATE OR status <> 'active') AS is_expired
           FROM current_organization_entitlements WHERE company_id=$1`,
            [c],
          )
        ).rows[0] ?? null;
      const masterData = (
        await db.query(
          `SELECT id,catalog,code,revision,label,description,active,metadata,reason,recorded_at::text
           FROM current_organization_master_data WHERE company_id=$1 ORDER BY catalog,code`,
          [c],
        )
      ).rows;
      const notifications = (
        await db.query(
          `SELECT n.*, (r.notification_id IS NOT NULL) AS is_read, r.read_at::text
           FROM enterprise_notifications n
           LEFT JOIN enterprise_notification_reads r ON r.notification_id = n.id
           LEFT JOIN members m ON m.project_id=n.project_id AND m.user_id=$2 AND m.revoked_at IS NULL
           WHERE n.company_id=$1 AND n.recipient_id=$2 AND (n.project_id IS NULL OR m.user_id IS NOT NULL)
             AND (m.role='manager' OR (
               (n.entity_type<>'document' OR EXISTS(SELECT 1 FROM documents d WHERE (d.project_id,d.id)=(n.project_id,n.entity_id) AND ${fieldReadableDocument}))
               AND (n.entity_type<>'site_instruction' OR EXISTS(SELECT 1 FROM site_instructions si WHERE (si.project_id,si.id)=(n.project_id,n.entity_id) AND si.recipient_id=$2))
               AND (n.entity_type<>'handover_package' OR EXISTS(SELECT 1 FROM handover_packages hp WHERE (hp.project_id,hp.id)=(n.project_id,n.entity_id) AND ${fieldReadablePackage}))
             ))
           ORDER BY n.created_at DESC, n.id LIMIT 100`,
          [c, user.id],
        )
      ).rows;
      const notifPreference =
        (
          await db.query(
            `SELECT revision,channels,events,muted,recorded_at::text
           FROM enterprise_notification_preferences
           WHERE company_id=$1 AND user_id=$2 ORDER BY revision DESC LIMIT 1`,
            [c, user.id],
          )
        ).rows[0] ?? null;
      const apiClients = isOwner
        ? (
            await db.query(
              `SELECT id,name,api_version,scopes,token_prefix,active,created_at::text,revoked_at::text
               FROM enterprise_api_clients WHERE company_id=$1 ORDER BY created_at DESC`,
              [c],
            )
          ).rows
        : [];
      const webhooks = isOwner
        ? (
            await db.query(
              `SELECT id,name,url,api_version,events,active,created_at::text
               FROM enterprise_webhook_endpoints WHERE company_id=$1 ORDER BY created_at DESC`,
              [c],
            )
          ).rows
        : [];
      const deliveries = isOwner
        ? (
            await db.query(
              `SELECT d.id,d.endpoint_id,w.name AS endpoint_name,d.event_type,d.dedup_key,d.signature_sha256,
                      d.attempt_count,d.status,d.last_http_status,d.last_error,d.created_at::text,d.delivered_at::text
               FROM enterprise_webhook_deliveries d
               JOIN enterprise_webhook_endpoints w ON w.id = d.endpoint_id
               WHERE d.company_id=$1 ORDER BY d.created_at DESC LIMIT 100`,
              [c],
            )
          ).rows
        : [];
      return {
        company,
        isOwner,
        settings,
        entitlement,
        needsPlanApproval: managedPlans() && !entitlement?.verified,
        masterData,
        notifications,
        notifPreference,
        apiClients,
        webhooks,
        deliveries,
      };
    });
  }

  @Post("settings")
  async saveSettings(
    @Req() req: IncomingMessage,
    @Param("c") c: string,
    @Body() raw: unknown,
  ) {
    const user = await identity(req);
    const v = orgSettingsSchema.parse(raw);
    return transaction(async (db) => {
      await this.companyAccess(db, c, user.id, true);
      await db.query("SELECT id FROM companies WHERE id=$1 FOR UPDATE", [c]);
      const fp = sha256Hex(JSON.stringify(v));
      const existing = (
        await db.query(
          "SELECT * FROM organization_settings_revisions WHERE company_id=$1 AND actor=$2 AND operation=$3",
          [c, user.id, v.operation],
        )
      ).rows[0];
      if (existing) {
        if (existing.fingerprint !== fp)
          throw new ConflictException("Conflicting operation replay.");
        return existing;
      }
      const prev = (
        await db.query(
          "SELECT revision AS rev, allow_external_exports, export_watermark FROM current_organization_settings WHERE company_id=$1",
          [c],
        )
      ).rows[0];
      const currentRevision = Number(prev?.rev ?? 0);
      if (
        v.expectedRevision !== undefined &&
        v.expectedRevision !== currentRevision
      ) {
        throw new ConflictException(
          "Organization settings changed. Refresh before saving.",
        );
      }
      const nextRev = currentRevision + 1;
      const row = (
        await db.query(
          `INSERT INTO organization_settings_revisions(
             company_id,revision,default_currency,timezone,code_prefix,fiscal_year_start_month,retention_days,export_watermark,allow_external_exports,reason,actor,operation,fingerprint
           ) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) RETURNING *`,
          [
            c,
            nextRev,
            v.defaultCurrency,
            v.timezone,
            v.codePrefix,
            v.fiscalYearStartMonth,
            v.retentionDays,
            v.exportWatermark ?? prev?.export_watermark ?? "",
            v.allowExternalExports ?? prev?.allow_external_exports ?? true,
            v.reason,
            user.id,
            v.operation,
            fp,
          ],
        )
      ).rows[0];
      await audit(
        db,
        c,
        null,
        user.id,
        "organization.settings.updated",
        row.id,
        nextRev,
      );
      return row;
    });
  }

  @Post("entitlements")
  async saveEntitlements(
    @Req() req: IncomingMessage,
    @Param("c") c: string,
    @Body() raw: unknown,
  ) {
    const user = await identity(req);
    const { vendorGrant, ...v } = entitlementSchema.parse(raw);
    return transaction(async (db) => {
      await this.companyAccess(db, c, user.id, true);
      const managed = managedPlans();
      if (managed && !authorizedPlan(c, v, vendorGrant))
        throw new ForbiddenException(
          "A valid vendor approval is required for this plan.",
        );
      await lockProjectCapacity(db, c);
      const fp = sha256Hex(JSON.stringify(v));
      const existing = (
        await db.query(
          "SELECT * FROM organization_entitlement_revisions WHERE company_id=$1 AND actor=$2 AND operation=$3",
          [c, user.id, v.operation],
        )
      ).rows[0];
      if (existing) {
        if (existing.fingerprint !== fp)
          throw new ConflictException("Conflicting operation replay.");
        return existing;
      }
      // The latest revision replaces the current grant immediately.
      // Do not inadvertently suspend access by installing a future or
      // already lapsed renewal. Keep exact replay above this date check.
      if (managed && v.status === "active") {
        const { rows } = await db.query(
          "SELECT CURRENT_DATE BETWEEN $1::date AND $2::date AS effective",
          [v.effectiveFrom, v.expiresOn],
        );
        if (!rows[0].effective)
          throw new ConflictException(
            "This plan is outside its validity dates. Apply it on or after its start date and before it expires. Your current plan has not changed.",
          );
      }
      await checkProjectCapacity(db, c, v.maxActiveProjects);
      const prev = (
        await db.query(
          "SELECT coalesce(max(revision),0)::int AS rev FROM organization_entitlement_revisions WHERE company_id=$1",
          [c],
        )
      ).rows[0];
      if (managed && vendorGrant?.expectedRevision !== prev.rev)
        throw new ConflictException(
          "The plan has changed. Request an updated approval.",
        );
      const nextRev = Number(prev.rev) + 1;
      const row = (
        await db.query(
          `INSERT INTO organization_entitlement_revisions(
             company_id,revision,plan_name,status,effective_from,expires_on,enabled_modules,max_active_projects,reason,actor,operation,fingerprint
           ) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) RETURNING *`,
          [
            c,
            nextRev,
            v.planName,
            v.status,
            v.effectiveFrom,
            v.expiresOn,
            v.enabledModules,
            v.maxActiveProjects,
            v.reason,
            user.id,
            v.operation,
            fp,
          ],
        )
      ).rows[0];
      await audit(
        db,
        c,
        null,
        user.id,
        "organization.entitlement.updated",
        row.id,
        nextRev,
        managed
          ? {
              authority: "vendor-v1",
              keyId: sha256Hex(process.env.COS_PLAN_PUBLIC_KEY!),
              signature: vendorGrant!.signature,
            }
          : { authority: "local" },
      );
      return row;
    });
  }

  @Post("master-data")
  async saveMasterData(
    @Req() req: IncomingMessage,
    @Param("c") c: string,
    @Body() raw: unknown,
  ) {
    const user = await identity(req);
    const v = masterDataSchema.parse(raw);
    return transaction(async (db) => {
      await this.companyAccess(db, c, user.id, true);
      const fp = sha256Hex(JSON.stringify(v));
      const existing = (
        await db.query(
          "SELECT * FROM organization_master_data_revisions WHERE company_id=$1 AND actor=$2 AND operation=$3",
          [c, user.id, v.operation],
        )
      ).rows[0];
      if (existing) {
        if (existing.fingerprint !== fp)
          throw new ConflictException("Conflicting operation replay.");
        return existing;
      }
      const prev = (
        await db.query(
          `SELECT coalesce(max(revision),0)::int AS rev FROM organization_master_data_revisions
           WHERE company_id=$1 AND catalog=$2 AND code=$3`,
          [c, v.catalog, v.code],
        )
      ).rows[0];
      if (Number(prev.rev) !== v.expectedRevision) {
        throw new ConflictException(
          "Stale master data revision; refresh and retry.",
        );
      }
      const nextRev = Number(prev.rev) + 1;
      const row = (
        await db.query(
          `INSERT INTO organization_master_data_revisions(
             company_id,catalog,code,revision,label,description,active,metadata,reason,actor,operation,fingerprint
           ) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) RETURNING *`,
          [
            c,
            v.catalog,
            v.code,
            nextRev,
            v.label,
            v.description,
            v.active,
            JSON.stringify(v.metadata),
            v.reason,
            user.id,
            v.operation,
            fp,
          ],
        )
      ).rows[0];
      await audit(
        db,
        c,
        null,
        user.id,
        `organization.master_data.${v.catalog}`,
        row.id,
        nextRev,
      );
      return row;
    });
  }

  @Post("notifications/preferences")
  async saveNotificationPreferences(
    @Req() req: IncomingMessage,
    @Param("c") c: string,
    @Body() raw: unknown,
  ) {
    const user = await identity(req);
    const v = notifPrefSchema.parse(raw);
    return transaction(async (db) => {
      await this.companyAccess(db, c, user.id, false);
      const fp = sha256Hex(JSON.stringify(v));
      const existing = (
        await db.query(
          "SELECT * FROM enterprise_notification_preferences WHERE company_id=$1 AND user_id=$2 AND operation=$3",
          [c, user.id, v.operation],
        )
      ).rows[0];
      if (existing) {
        if (existing.fingerprint !== fp)
          throw new ConflictException("Conflicting operation replay.");
        return existing;
      }
      const prev = (
        await db.query(
          "SELECT coalesce(max(revision),0)::int AS rev FROM enterprise_notification_preferences WHERE company_id=$1 AND user_id=$2",
          [c, user.id],
        )
      ).rows[0];
      const nextRev = Number(prev.rev) + 1;
      return (
        await db.query(
          `INSERT INTO enterprise_notification_preferences(company_id,user_id,revision,channels,events,muted,operation,fingerprint)
           VALUES($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *`,
          [c, user.id, nextRev, v.channels, v.events, v.muted, v.operation, fp],
        )
      ).rows[0];
    });
  }

  @Post("notifications/:nid/read")
  async markNotificationRead(
    @Req() req: IncomingMessage,
    @Param("c") c: string,
    @Param("nid") nid: string,
  ) {
    id.parse(nid);
    const user = await identity(req);
    return transaction(async (db) => {
      await this.companyAccess(db, c, user.id, false);
      const n = (
        await db.query(
          "SELECT id FROM enterprise_notifications WHERE id=$1 AND company_id=$2 AND recipient_id=$3",
          [nid, c, user.id],
        )
      ).rows[0];
      if (!n) throw new NotFoundException("Notification unavailable.");
      await db.query(
        `INSERT INTO enterprise_notification_reads(notification_id,user_id) VALUES($1,$2)
         ON CONFLICT(notification_id) DO NOTHING`,
        [nid, user.id],
      );
      return { id: nid, read: true };
    });
  }

  @Post("api-clients")
  async createApiClient(
    @Req() req: IncomingMessage,
    @Param("c") c: string,
    @Body() raw: unknown,
  ) {
    const user = await identity(req);
    const v = apiClientSchema.parse(raw);
    return transaction(async (db) => {
      await this.companyAccess(db, c, user.id, true);
      await assertCompanyEntitlement(db, c, "integrations");
      const fp = sha256Hex(JSON.stringify(v));
      const existing = (
        await db.query(
          "SELECT id,name,api_version,scopes,token_prefix,active,created_at::text FROM enterprise_api_clients WHERE company_id=$1 AND created_by=$2 AND operation=$3",
          [c, user.id, v.operation],
        )
      ).rows[0];
      if (existing) return existing;

      const plaintextKey = `cos_v1_${randomBytes(24).toString("hex")}`;
      const prefix = plaintextKey.slice(0, 14);
      const digest = sha256Hex(plaintextKey);
      const row = (
        await db.query(
          `INSERT INTO enterprise_api_clients(company_id,name,api_version,scopes,token_prefix,token_digest,created_by,operation,fingerprint)
           VALUES($1,$2,'v1',$3,$4,$5,$6,$7,$8)
           RETURNING id,name,api_version,scopes,token_prefix,active,created_at::text`,
          [c, v.name, v.scopes, prefix, digest, user.id, v.operation, fp],
        )
      ).rows[0];
      await audit(
        db,
        c,
        null,
        user.id,
        "enterprise.api_client.created",
        row.id,
      );
      return { ...row, plaintextKey };
    });
  }

  @Post("api-clients/:cid/revoke")
  async revokeApiClient(
    @Req() req: IncomingMessage,
    @Param("c") c: string,
    @Param("cid") cid: string,
  ) {
    id.parse(cid);
    const user = await identity(req);
    return transaction(async (db) => {
      await this.companyAccess(db, c, user.id, true);
      const row = (
        await db.query(
          `UPDATE enterprise_api_clients SET active=false, revoked_at=clock_timestamp(), revoked_by=$3
           WHERE id=$1 AND company_id=$2 RETURNING id,name,active,revoked_at::text`,
          [cid, c, user.id],
        )
      ).rows[0];
      if (!row) throw new NotFoundException("API client unavailable.");
      await audit(db, c, null, user.id, "enterprise.api_client.revoked", cid);
      return row;
    });
  }

  @Post("webhooks")
  async createWebhook(
    @Req() req: IncomingMessage,
    @Param("c") c: string,
    @Body() raw: unknown,
  ) {
    const user = await identity(req);
    const v = webhookCreateSchema.parse(raw);
    return transaction(async (db) => {
      await this.companyAccess(db, c, user.id, true);
      await assertCompanyEntitlement(db, c, "integrations");
      const fp = sha256Hex(
        JSON.stringify({ name: v.name, url: v.url, events: v.events }),
      );
      const existing = (
        await db.query(
          "SELECT id,name,url,api_version,events,active,created_at::text FROM enterprise_webhook_endpoints WHERE company_id=$1 AND created_by=$2 AND operation=$3",
          [c, user.id, v.operation],
        )
      ).rows[0];
      if (existing) return existing;
      const row = (
        await db.query(
          `INSERT INTO enterprise_webhook_endpoints(company_id,name,url,api_version,events,secret_hmac,created_by,operation,fingerprint)
           VALUES($1,$2,$3,'v1',$4,$5,$6,$7,$8)
           RETURNING id,name,url,api_version,events,active,created_at::text`,
          [c, v.name, v.url, v.events, v.secret, user.id, v.operation, fp],
        )
      ).rows[0];
      await audit(db, c, null, user.id, "enterprise.webhook.created", row.id);
      return row;
    });
  }

  @Post("webhooks/dispatch")
  async dispatchWebhook(
    @Req() req: IncomingMessage,
    @Param("c") c: string,
    @Body() raw: unknown,
  ) {
    const user = await identity(req);
    const v = webhookDispatchSchema.parse(raw);
    return transaction(async (db) => {
      await this.companyAccess(db, c, user.id, true);
      await assertCompanyEntitlement(db, c, "integrations");
      const endpoints = (
        await db.query(
          `SELECT * FROM enterprise_webhook_endpoints
           WHERE company_id=$1 AND active=true AND ($2::uuid IS NULL OR id=$2) AND $3 = ANY(events)`,
          [c, v.endpointId ?? null, v.eventType],
        )
      ).rows;
      const results = [];
      for (const ep of endpoints) {
        results.push(
          await sendSignedWebhookAttempt(
            db,
            ep,
            v.eventType,
            v.dedupKey,
            v.payload,
          ),
        );
      }
      return { dispatched: results.length, results };
    });
  }

  @Post("webhooks/deliveries/:did/retry")
  async retryWebhookDelivery(
    @Req() req: IncomingMessage,
    @Param("c") c: string,
    @Param("did") did: string,
  ) {
    id.parse(did);
    const user = await identity(req);
    return transaction(async (db) => {
      await this.companyAccess(db, c, user.id, true);
      const del = (
        await db.query(
          `SELECT d.*, w.url, w.secret_hmac, w.api_version
           FROM enterprise_webhook_deliveries d
           JOIN enterprise_webhook_endpoints w ON w.id = d.endpoint_id
           WHERE d.id=$1 AND d.company_id=$2`,
          [did, c],
        )
      ).rows[0];
      if (!del) throw new NotFoundException("Webhook delivery unavailable.");
      return sendSignedWebhookAttempt(
        db,
        {
          id: del.endpoint_id,
          company_id: del.company_id,
          url: del.url,
          secret_hmac: del.secret_hmac,
          api_version: del.api_version,
        },
        del.event_type,
        del.dedup_key,
        del.payload,
        del.id,
      );
    });
  }
}

@Controller("v1/external/v1")
export class ExternalIntegrationController {
  @Get("projects/:p/handover-summary")
  @Header("Cache-Control", "private, no-store")
  async handoverSummary(
    @Req() req: IncomingMessage,
    @Param("p") p: string,
    @Res({ passthrough: true }) res: ServerResponse,
  ) {
    id.parse(p);
    const rawKey = req.headers["x-api-key"];
    const apiKey = Array.isArray(rawKey) ? rawKey[0] : rawKey;
    if (!apiKey || !apiKey.startsWith("cos_v1_")) {
      throw new UnauthorizedException("Valid X-API-Key token required.");
    }
    const keyDigest = sha256Hex(apiKey);
    res.setHeader("X-COS-API-Version", "v1");

    return transaction(async (db) => {
      const client = (
        await db.query(
          `SELECT id,company_id,scopes,active,revoked_at
           FROM enterprise_api_clients WHERE token_digest=$1`,
          [keyDigest],
        )
      ).rows[0];
      if (!client || !client.active || client.revoked_at) {
        throw new UnauthorizedException("API key is invalid or revoked.");
      }
      const scopes: string[] = client.scopes ?? [];
      if (!scopes.includes("read:handover")) {
        throw new ForbiddenException(
          "Missing required 'read:handover' API scope.",
        );
      }
      await assertCompanyEntitlement(db, client.company_id, "integrations");
      await requireExternalExports(db, client.company_id);

      const proj = (
        await db.query(
          `SELECT p.id,p.name,p.company_id,coalesce(a.archived,false) AS archived,a.reason AS archive_reason
           FROM projects p LEFT JOIN current_project_archive_state a ON a.project_id = p.id
           WHERE p.id=$1 AND p.company_id=$2`,
          [p, client.company_id],
        )
      ).rows[0];
      if (!proj)
        throw new NotFoundException(
          "Project unavailable for this organization key.",
        );

      const settings =
        (
          await db.query(
            "SELECT retention_days,default_currency,timezone FROM current_organization_settings WHERE company_id=$1",
            [client.company_id],
          )
        ).rows[0] ?? null;
      const packages = (
        await db.query(
          `SELECT hp.id,hp.code,hp.revision,hp.title,hp.manifest_digest,hp.unresolved_items,hp.recorded_at::text,
                  ap.decision AS approval_decision,ap.recorded_at::text AS approved_at
           FROM handover_packages hp
           LEFT JOIN handover_package_approvals ap ON ap.package_id = hp.id
           WHERE hp.project_id=$1 AND ${fieldReadablePackage} ORDER BY hp.code,hp.revision DESC LIMIT 20`,
          [p],
        )
      ).rows;
      return {
        apiVersion: "v1",
        clientId: client.id,
        project: proj,
        organizationSettings: settings,
        handoverPackages: packages,
      };
    });
  }
}
