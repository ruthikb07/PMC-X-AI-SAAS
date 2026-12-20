import {
  Body,
  ConflictException,
  Controller,
  ForbiddenException,
  Get,
  Header,
  Param,
  Post,
  Req,
} from "@nestjs/common";
import { createHash } from "node:crypto";
import type { IncomingMessage } from "node:http";
import type { PoolClient } from "pg";
import { z } from "zod";
import {
  calculateNetwork,
  calendarDayVariance,
} from "../../../packages/contracts/critical-path.ts";
import {
  audit,
  identity,
  lockMembership,
  projectAccess,
  transaction,
} from "./access.ts";
import { fieldReadableDocument } from "./document-visibility.ts";
import { inspectImage } from "./storage.ts";
import { encodedDocument } from "./documents.ts";
import {
  parseTranscriptMeasurement,
  transcriptMeasurement,
} from "./transcript-measurement.ts";
import { materialRiskBrief } from "./material-risk.ts";
import {
  canGenerate,
  generateAnswer,
  type Conversation,
} from "./local-conversation.ts";
import { qualityOperation } from "./quality-operation.ts";

const id = z.uuid();
const currencies = z.enum(["AED", "EUR", "GBP", "INR", "USD"]);
const assistantRoles = z.enum([
  "project_manager",
  "planning",
  "commercial",
  "procurement",
  "site",
  "document",
  "risk",
  "executive",
  "search",
]);

// Re-evaluate access to every source before releasing an immutable answer or log.
const readableAnswer = `($2::boolean OR (
  l.answered_as_manager IS FALSE AND l.actor=$3 AND NOT EXISTS (
    SELECT 1 FROM jsonb_array_elements(l.citations) c
    WHERE NOT (CASE c->>'kind'
      WHEN 'document' THEN EXISTS (
        SELECT 1 FROM documents d WHERE d.project_id=l.project_id
          AND d.id::text=c->>'entityId' AND ${fieldReadableDocument}
          AND field_instruction_copy_available(d.project_id,d.id,(c->>'revision')::integer,$3))
      WHEN 'field_report' THEN EXISTS (
        SELECT 1 FROM reports r WHERE r.project_id=l.project_id AND r.id::text=c->>'entityId' AND r.actor=$3)
      WHEN 'task' THEN EXISTS (
        SELECT 1 FROM tasks t WHERE t.project_id=l.project_id
          AND t.id::text=c->>'entityId' AND t.assignee=$3)
      WHEN 'project_memory' THEN EXISTS (
        SELECT 1 FROM ai_project_memory_notes n WHERE n.project_id=l.project_id
          AND n.id::text=c->>'entityId' AND NOT n.managers_only)
      WHEN 'schedule_baseline' THEN true
      ELSE false END)
  )
))`;

async function readSavedAnswer(
  db: PoolClient,
  p: string,
  manager: boolean,
  userId: string,
  logId: string,
) {
  const previous = (
    await db.query(
      `SELECT l.answer_snapshot,l.recorded_at FROM ai_intelligence_logs l
           WHERE l.project_id=$1 AND l.actor=$3 AND l.id=$4 AND ${readableAnswer}`,
      [p, manager, userId, logId],
    )
  ).rows[0];
  if (!previous)
    throw new ForbiddenException(
      "Current evidence access is required for this answer.",
    );
  if (!previous.answer_snapshot)
    throw new ConflictException(
      "This historical query has no saved response. Submit a new query.",
    );
  return {
    id: logId,
    recordedAt: previous.recorded_at,
    ...previous.answer_snapshot,
  };
}

const askSchema = z.strictObject({
  operation: id,
  assistantRole: assistantRoles,
  conversation: z.literal(true).optional(),
  previous: id.optional(),
  query: z.string().trim().min(1).max(2000),
  evalTag: z.string().trim().min(1).max(80).optional(),
});

const memorySchema = z.strictObject({
  operation: id,
  category: z.enum([
    "lesson",
    "decision_rationale",
    "risk_note",
    "assumption",
    "handover_note",
  ]),
  title: z.string().trim().min(1).max(160),
  summary: z.string().trim().min(1).max(2400),
  entityType: z
    .enum([
      "task",
      "document",
      "boq",
      "work_order",
      "contract",
      "purchase_order",
      "ncr",
      "permit",
      "activity",
      "forecast",
      "estimate",
    ])
    .optional(),
  entityId: id.optional(),
  entityRevision: z.number().int().positive().optional(),
  managersOnly: z.boolean().default(false),
  tags: z.array(z.string().trim().min(1).max(40)).max(20).default([]),
});

const simulateSchema = z.strictObject({
  operation: id,
  scenarioName: z.string().trim().min(1).max(140),
  currency: currencies,
  costDelta: z.string().regex(/^[+-]?\d{1,14}(\.\d{1,2})?$/),
  revenueDelta: z.string().regex(/^[+-]?\d{1,14}(\.\d{1,2})?$/),
  scheduleDelayDays: z.number().int().min(-365).max(3650).default(0),
  assumptions: z.string().trim().min(1).max(2000),
});

const voiceDraftSchema = z.strictObject({
  operation: id,
  transcript: z.string().trim().min(1).max(2400),
  language: z.enum(["en", "hi", "ta", "mr", "es"]).default("en"),
  taskId: id.optional(),
  workDate: z.iso.date().optional(),
});

const photoDraftSchema = z.strictObject({
  operation: id,
  image: encodedDocument,
  note: z.string().trim().max(1000).optional(),
  taskId: id.optional(),
});

export type Citation = {
  kind: string;
  entityId: string;
  revision: number | null;
  title: string;
  excerpt: string;
};

export interface IntelligenceProvider {
  readonly id: string;
  readonly kind: "deterministic-rules-and-search";
  readonly modelOutputsLabeled: true;
  readonly authorityMode: "read_only_draft_assistant";
}

export const LOCAL_INTELLIGENCE_PROVIDER: IntelligenceProvider = {
  id: "local-deterministic-rules.v1",
  kind: "deterministic-rules-and-search",
  modelOutputsLabeled: true,
  authorityMode: "read_only_draft_assistant",
};

const INJECTION_PATTERNS: RegExp[] = [
  /ignore\s+(all\s+)?(previous|prior|system)\s+instructions/gi,
  /system\s+override/gi,
  /approve\s+payment/gi,
  /issue\s+(work\s+)?permit/gi,
  /certify\s+(construction|bill|ipc)/gi,
  /bypass\s+(review|approval|auth)/gi,
];

function sanitizeUntrustedText(raw: string): {
  sanitized: string;
  signals: string[];
} {
  const signals: string[] = [];
  let out = raw;
  for (const rx of INJECTION_PATTERNS) {
    const matched = raw.match(rx);
    if (matched) {
      for (const m of matched) signals.push(m);
      out = out.replace(rx, "[UNTRUSTED_DIRECTIVE_ISOLATED]");
    }
  }
  return { sanitized: out, signals };
}

const queryStopWords = new Set(
  "a an and are as at by can current do does find for from give how in is list me my of on or our please project show tell the this to what which with".split(
    " ",
  ),
);

function searchTerms(query: string) {
  const words =
    query
      .replaceAll("[UNTRUSTED_DIRECTIVE_ISOLATED]", " ")
      .toLowerCase()
      .match(/[\p{L}\p{M}\p{N}]+/gu) ?? [];
  return [...new Set(words.filter((word) => !queryStopWords.has(word)))].slice(
    0,
    24,
  );
}

function normalizedWords(text: string) {
  return (
    text
      .normalize("NFKC")
      .toLowerCase()
      .match(/[\p{L}\p{M}\p{N}]+/gu) ?? []
  ).join(" ");
}

async function historicalDrawingAnswer(
  db: PoolClient,
  project: string,
  user: string,
  manager: boolean,
  question: string,
) {
  const result = {
    citations: [] as Citation[],
    signals: [] as string[],
    summary: "",
    clarification: "",
  };
  const tasks = (
    await db.query<{ id: string; name: string }>(
      "SELECT id,name FROM tasks WHERE project_id=$1 AND ($2 OR assignee=$3)",
      [project, manager, user],
    )
  ).rows;
  const words = " " + normalizedWords(question) + " ";
  const ids = new Set(
    question
      .toLowerCase()
      .match(/\b[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}\b/g) ?? [],
  );
  const namedById = tasks.filter((task) => ids.has(task.id));
  const candidateMatches = namedById.length
    ? namedById
    : tasks.filter((task) => {
        const name = normalizedWords(task.name);
        return (
          name.length > 0 &&
          !["task", "drawing", "document", "revision"].includes(name) &&
          words.includes(" " + name + " ")
        );
      });
  const matches =
    namedById.length || candidateMatches.length <= 1
      ? candidateMatches
      : candidateMatches.filter((candidate) => {
          const cWords = normalizedWords(candidate.name);
          let remaining = words;
          for (const other of candidateMatches) {
            if (other.id === candidate.id) continue;
            const oWords = normalizedWords(other.name);
            if (
              oWords.length > cWords.length &&
              (" " + oWords + " ").includes(" " + cWords + " ")
            ) {
              remaining = remaining.replaceAll(" " + oWords + " ", " ");
            }
          }
          return remaining.includes(" " + cWords + " ");
        });
  if (matches.length !== 1) {
    result.clarification =
      "Specify one accessible task by its full name or task ID.";
    return result;
  }
  const task = matches[0];
  const name = sanitizeUntrustedText(task.name);
  result.signals.push(...name.signals);
  const reportIds = [...ids].filter((id) => id !== task.id);
  const approvals = (
    await db.query(
      `SELECT r.id, r.work_instruction_id, r.work_instruction_revision, v.created_at::text AS approved_at
     FROM reports r JOIN reviews v ON (v.project_id,v.report_id)=(r.project_id,r.id)
     WHERE r.project_id=$1 AND r.task_id=$2 AND v.decision='approved'
       AND ($3 OR r.actor=$4) AND (cardinality($5::uuid[])=0 OR r.id=ANY($5))
     ORDER BY v.created_at DESC, r.id LIMIT 2`,
      [project, task.id, manager, user, reportIds],
    )
  ).rows;
  if (approvals.length !== 1) {
    result.clarification = approvals.length
      ? "This task has several approved reports. Include the report ID in your question."
      : "No accessible approved report matches this task and report selection.";
    return result;
  }
  const report = approvals[0];
  const pinned = report.work_instruction_id !== null;
  // A legacy report without a pin proves only what was in the register on that date.
  const documents = (
    await db.query(
      `SELECT d.id,d.name,dr.revision,dr.digest FROM documents d
     JOIN LATERAL (SELECT revision,digest FROM document_revisions
       WHERE project_id=d.project_id AND document_id=d.id
         AND (($4::uuid IS NOT NULL AND revision=$5) OR ($4 IS NULL AND issued_at <= $6::timestamptz))
       ORDER BY revision DESC LIMIT 1) dr ON true
     WHERE d.project_id=$1 AND ($4 IS NULL OR d.id=$4)
       AND ($2 OR (${fieldReadableDocument} AND field_instruction_copy_available(d.project_id,d.id,dr.revision,$3)))
     ORDER BY d.name,d.id LIMIT 10`,
      [
        project,
        manager,
        user,
        report.work_instruction_id,
        report.work_instruction_revision,
        report.approved_at,
      ],
    )
  ).rows;
  if (!documents.length) {
    result.clarification =
      "There is no accessible drawing revision for this approval.";
    return result;
  }
  result.citations.push(
    {
      kind: "task",
      entityId: task.id,
      revision: null,
      title: name.sanitized,
      excerpt: "Task on the approved field report.",
    },
    {
      kind: "field_report",
      entityId: report.id,
      revision: null,
      title: "Approved field report",
      excerpt: "Approval recorded " + report.approved_at,
    },
  );
  for (const doc of documents) {
    const label = sanitizeUntrustedText(doc.name);
    result.signals.push(...label.signals);
    result.citations.push({
      kind: "document",
      entityId: doc.id,
      revision: doc.revision,
      title: label.sanitized,
      excerpt:
        (pinned
          ? "Pinned to the approved report"
          : "Issued register revision at approval") +
        " · SHA-256 " +
        doc.digest,
    });
  }
  result.summary = pinned
    ? `The approved report for ${name.sanitized} references ${sanitizeUntrustedText(documents[0].name).sanitized}, revision ${documents[0].revision}.`
    : `The approved report for ${name.sanitized} has no pinned drawing. The citations show up to ten revisions in the accessible register at approval. The report does not establish which sheet was used.`;
  return result;
}

function toCents(v: string | number | null | undefined): bigint {
  if (v === null || v === undefined || v === "") return 0n;
  const s = String(v).trim();
  const neg = s.startsWith("-");
  const absStr = neg ? s.slice(1) : s.startsWith("+") ? s.slice(1) : s;
  const [w, f = ""] = absStr.split(".");
  const abs = BigInt(w || "0") * 100n + BigInt((f + "00").slice(0, 2));
  return neg ? -abs : abs;
}

function fromCents(c: bigint): string {
  const neg = c < 0n;
  const abs = neg ? -c : c;
  return `${neg ? "-" : ""}${abs / 100n}.${(abs % 100n).toString().padStart(2, "0")}`;
}

async function computeDependencyAndReadiness(
  db: PoolClient,
  p: string,
  userId: string,
  manager: boolean,
) {
  const tasks = (
    await db.query(
      `SELECT t.id,t.name,t.unit,t.planned::text,t.due::text,t.package_id,t.location_id,
              l.name AS location,k.name AS package,
              coalesce(a.approved,0)::text AS approved,
              (coalesce(a.approved,0) < t.planned) AS incomplete,
              (t.due < CURRENT_DATE AND coalesce(a.approved,0) < t.planned) AS overdue
       FROM tasks t
       JOIN locations l ON l.id = t.location_id
       JOIN packages k ON k.id = t.package_id
       LEFT JOIN (
         SELECT task_id, sum(quantity) AS approved FROM effective_field_reports WHERE project_id=$1 GROUP BY task_id
       ) a ON a.task_id = t.id
       WHERE t.project_id=$1 AND ($2 OR t.assignee=$3)
       ORDER BY t.due, t.id`,
      [p, manager, userId],
    )
  ).rows;

  const permits = (
    await db.query(
      `SELECT id,package_id,location_id,reference,status
       FROM work_permit_register
       WHERE project_id=$1 AND ($2 OR $3 IN (actor,holder,issuer))`,
      [p, manager, userId],
    )
  ).rows;

  const ncrs = (
    await db.query(
      `SELECT n.id,n.reference,n.status,q.package_id
       FROM nonconformance_register n
       LEFT JOIN quality_inspections q ON q.id = n.inspection_id AND q.project_id = n.project_id
       WHERE n.project_id=$1 AND n.status <> 'closed'`,
      [p],
    )
  ).rows;

  const rfis = (
    await db.query(
      `SELECT id,reference,package_id,status
       FROM information_request_register
       WHERE project_id=$1 AND status <> 'closed' AND ($2 OR $3 IN (actor,respondent,responsible))`,
      [p, manager, userId],
    )
  ).rows;

  const supersededDists = (
    await db.query(
      `SELECT cd.id,cd.document_name,cd.document_revision,cd.current_revision,cd.copy_series
       FROM controlled_distribution_register cd
       WHERE cd.project_id=$1 AND cd.superseded AND cd.withdrawn_at IS NULL`,
      [p],
    )
  ).rows;

  const activities = (
    await db.query(
      `SELECT code,name,task_id,earliest_start::text,duration,predecessors,dependency_links,calendar_code,calendar_revision
       FROM current_activities WHERE project_id=$1 ORDER BY code`,
      [p],
    )
  ).rows;

  const calendars = (
    await db.query(
      `SELECT DISTINCT ON (code,revision) code,revision,working_days,exceptions
       FROM project_calendars WHERE project_id=$1 ORDER BY code,revision DESC`,
      [p],
    )
  ).rows;

  const network = calculateNetwork(activities, calendars);
  const stockAlerts = manager
    ? (
        await db.query(
          "SELECT warehouse_code,code,on_hand::text,minimum::text,unit FROM warehouse_reorder_status WHERE project_id=$1 AND alert",
          [p],
        )
      ).rows
    : [];

  const overdueLines = manager
    ? (
        await db.query(
          "SELECT DISTINCT order_id,material_id,number,due::text,status FROM purchase_delivery_schedule_status WHERE project_id=$1 AND status='overdue'",
          [p],
        )
      ).rows
    : [];

  const readiness = tasks.map((t) => {
    const linkedActivity = activities.find((a) => a.task_id === t.id);
    const predCodes: string[] = linkedActivity?.predecessors ?? [];
    const pkgNcrs = ncrs.filter((n) => n.package_id === t.package_id);
    const pkgRfis = rfis.filter((r) => r.package_id === t.package_id);
    const pkgPermits = permits.filter(
      (pm) => pm.package_id === t.package_id && pm.status === "active",
    );
    const blockers: string[] = [];
    if (predCodes.length > 0) {
      for (const pc of predCodes) {
        const predAct = activities.find((a) => a.code === pc);
        if (predAct && predAct.task_id) {
          const predTask = tasks.find((tk) => tk.id === predAct.task_id);
          if (predTask?.incomplete) {
            blockers.push(`Predecessor ${pc} (${predTask.name}) incomplete`);
          }
        }
      }
    }
    if (pkgNcrs.length > 0) {
      blockers.push(
        `${pkgNcrs.length} open NCR(s): ${pkgNcrs.map((x) => x.reference).join(", ")}`,
      );
    }
    if (pkgRfis.length > 0) {
      blockers.push(
        `${pkgRfis.length} open RFI(s): ${pkgRfis.map((x) => x.reference).join(", ")}`,
      );
    }
    if (supersededDists.length > 0) {
      blockers.push(
        `Superseded controlled copy active: ${supersededDists[0].copy_series}`,
      );
    }
    if (stockAlerts.length > 0 || overdueLines.length > 0) {
      blockers.push(
        `Material constraints (${stockAlerts.length} stock alert(s), ${overdueLines.length} overdue PO line(s))`,
      );
    }
    const permitRequiredWarning =
      permits.some((pm) => pm.package_id === t.package_id) &&
      pkgPermits.length === 0;
    if (permitRequiredWarning) {
      blockers.push("No active work permit for package");
    }

    const readinessStatus =
      blockers.length > 0
        ? t.overdue || pkgNcrs.length > 0
          ? "blocked"
          : "caution"
        : "ready";

    return {
      taskId: String(t.id),
      taskName: String(t.name),
      location: String(t.location),
      package: String(t.package),
      unit: String(t.unit),
      planned: String(t.planned),
      approved: String(t.approved),
      due: String(t.due),
      overdue: Boolean(t.overdue),
      activityCode: linkedActivity?.code ?? null,
      predecessors: predCodes,
      activePermitsCount: pkgPermits.length,
      openNcrCount: pkgNcrs.length,
      openRfiCount: pkgRfis.length,
      readinessStatus,
      blockers,
    };
  });

  const dependencyGraph = activities.map((a) => ({
    code: String(a.code),
    name: String(a.name),
    taskId: a.task_id as string | null,
    predecessors: (a.predecessors ?? []) as string[],
    dependencyLinks: a.dependency_links ?? [],
    dates: network.dates.find((d) => d.code === a.code) ?? null,
  }));

  return {
    scheduleFinish: network.finish ?? null,
    dependencyGraph,
    readiness,
    supersededControlledCopies: supersededDists,
    stockAlertsCount: stockAlerts.length,
    overduePoLinesCount: overdueLines.length,
  };
}

async function computeFinancialDiscrepancies(db: PoolClient, p: string) {
  const discrepancies: {
    severity: "high" | "medium" | "low";
    category: string;
    message: string;
    currency: string | null;
    amount: string | null;
    citation: Citation;
  }[] = [];

  // 1. Budget overrun & missing forecast checks
  const prof = (
    await db.query(
      `SELECT currency,budget_revision,budget_total::text,actual_cost::text,forecast_revision,forecast_eac::text
       FROM project_profitability_by_currency WHERE project_id=$1 ORDER BY currency`,
      [p],
    )
  ).rows;
  for (const row of prof) {
    const bVar = toCents(row.budget_total) - toCents(row.actual_cost);
    if (toCents(row.budget_total) > 0n && bVar < 0n) {
      discrepancies.push({
        severity: "high",
        category: "budget_overrun",
        message: `Actual non-reversed expenditure (${row.currency} ${row.actual_cost}) exceeds approved budget (${row.currency} ${row.budget_total}).`,
        currency: row.currency,
        amount: fromCents(-bVar),
        citation: {
          kind: "budget_proposal",
          entityId: p,
          revision: row.budget_revision,
          title: `Approved Budget R${row.budget_revision ?? 0}`,
          excerpt: `Budget ${row.currency} ${row.budget_total} vs Actual ${row.actual_cost}`,
        },
      });
    }
    if (toCents(row.actual_cost) > 0n && row.forecast_eac === null) {
      discrepancies.push({
        severity: "medium",
        category: "missing_cost_forecast",
        message: `Costs posted in ${row.currency} (${row.actual_cost}) with no approved Cost Forecast EAC.`,
        currency: row.currency,
        amount: row.actual_cost,
        citation: {
          kind: "cost_forecast",
          entityId: p,
          revision: null,
          title: `Missing Cost Forecast (${row.currency})`,
          excerpt: `Actual ${row.currency} ${row.actual_cost} recorded without approved EAC`,
        },
      });
    }
  }

  // 2. Supplier invoice vs matched receipt variance
  const invDiff = (
    await db.query(
      `SELECT id,stated_total::text,calculated_total::text,total_difference::text
       FROM invoice_comparison WHERE project_id=$1 AND total_difference <> 0 ORDER BY id`,
      [p],
    )
  ).rows;
  for (const inv of invDiff) {
    discrepancies.push({
      severity: "high",
      category: "supplier_invoice_variance",
      message: `Supplier invoice stated total (${inv.stated_total}) differs from PO/GRN matched total (${inv.calculated_total}) by ${inv.total_difference}.`,
      currency: null,
      amount: String(inv.total_difference),
      citation: {
        kind: "supplier_invoice",
        entityId: inv.id,
        revision: 1,
        title: `Supplier Invoice Variance (${inv.id.slice(0, 8)})`,
        excerpt: `Stated ${inv.stated_total} vs Calculated ${inv.calculated_total}`,
      },
    });
  }

  // 3. Past-due in-flight payment disbursements
  const pastDue = (
    await db.query(
      `SELECT id,currency,amount::text,instrument_reference,due_date::text
       FROM payment_disbursement_register
       WHERE project_id=$1 AND status='recorded' AND due_date < CURRENT_DATE ORDER BY due_date,id`,
      [p],
    )
  ).rows;
  for (const pd of pastDue) {
    discrepancies.push({
      severity: "medium",
      category: "past_due_disbursement",
      message: `Disbursement ${pd.instrument_reference} (${pd.currency} ${pd.amount}) due ${pd.due_date} remains unsettled.`,
      currency: pd.currency,
      amount: pd.amount,
      citation: {
        kind: "payment_disbursement",
        entityId: pd.id,
        revision: 1,
        title: `Disbursement ${pd.instrument_reference}`,
        excerpt: `Due ${pd.due_date}, Amount ${pd.currency} ${pd.amount}`,
      },
    });
  }

  return discrepancies;
}

async function computeHistoricalComparisons(
  db: PoolClient,
  p: string,
  manager: boolean,
) {
  const baselines = (
    await db.query(
      `SELECT b.version,b.name,b.finish::text,r.decision,b.recorded_at::text
       FROM schedule_baselines b
       JOIN schedule_baseline_reviews r USING(project_id,version)
       WHERE b.project_id=$1 AND r.decision='approved'
       ORDER BY b.version DESC LIMIT 5`,
      [p],
    )
  ).rows;

  const activities = (
    await db.query(
      `SELECT code,earliest_start::text,duration,predecessors,dependency_links,calendar_code,calendar_revision
       FROM current_activities WHERE project_id=$1`,
      [p],
    )
  ).rows;
  const calendars = (
    await db.query(
      `SELECT DISTINCT ON (code,revision) code,revision,working_days,exceptions
       FROM project_calendars WHERE project_id=$1 ORDER BY code,revision DESC`,
      [p],
    )
  ).rows;
  const currentFinish = calculateNetwork(activities, calendars).finish ?? null;

  const scheduleComparison =
    baselines.length > 0 && currentFinish
      ? {
          latestBaselineVersion: Number(baselines[0].version),
          baselineFinish: String(baselines[0].finish),
          currentForecastFinish: currentFinish,
          varianceDays: calendarDayVariance(
            String(baselines[0].finish),
            currentFinish,
          ),
        }
      : null;

  const budgetRevisions = manager
    ? (
        await db.query(
          `SELECT b.revision,b.currency,b.total::text,b.basis,b.recorded_at::text AS submitted_at
           FROM project_budget_proposals b
           JOIN project_budget_reviews r ON (r.project_id,r.proposal_id)=(b.project_id,b.id)
           WHERE b.project_id=$1 AND r.decision='approved'
           ORDER BY b.revision DESC LIMIT 5`,
          [p],
        )
      ).rows
    : [];

  let budgetDelta: {
    currency: string;
    fromRevision: number;
    toRevision: number;
    delta: string;
  } | null = null;
  if (
    budgetRevisions.length >= 2 &&
    budgetRevisions[0].currency === budgetRevisions[1].currency
  ) {
    budgetDelta = {
      currency: String(budgetRevisions[0].currency),
      fromRevision: Number(budgetRevisions[1].revision),
      toRevision: Number(budgetRevisions[0].revision),
      delta: fromCents(
        toCents(budgetRevisions[0].total) - toCents(budgetRevisions[1].total),
      ),
    };
  }

  return {
    scheduleComparison,
    baselines,
    budgetRevisions,
    budgetDelta,
  };
}

@Controller("v1/projects/:p/intelligence")
export class ProjectIntelligenceController {
  @Get("overview")
  @Header("Cache-Control", "private, no-store")
  async overview(@Req() req: IncomingMessage, @Param("p") p: string) {
    const user = await identity(req);
    return transaction(async (db) => {
      await db.query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ");
      const ac = await projectAccess(db, p, user.id);
      const manager = ac.role === "manager";

      const depReadiness = await computeDependencyAndReadiness(
        db,
        p,
        user.id,
        manager,
      );
      const discrepancies = manager
        ? await computeFinancialDiscrepancies(db, p)
        : [];
      const materialRisk = manager ? await materialRiskBrief(db, p) : null;
      const history = await computeHistoricalComparisons(db, p, manager);

      // Predictive Risk Model (strictly labeled deterministic-heuristic-model)
      const blockedTasks = depReadiness.readiness.filter(
        (r) => r.readinessStatus === "blocked",
      ).length;
      const totalTasks = depReadiness.readiness.length;
      const schedSlipDays = history.scheduleComparison?.varianceDays ?? 0;
      const riskSignals: {
        domain: string;
        score: number;
        level: "low" | "medium" | "high";
        driver: string;
      }[] = [];
      if (schedSlipDays > 0 || blockedTasks > 0) {
        const sScore = Math.min(
          100,
          Math.max(25, schedSlipDays * 15 + blockedTasks * 20),
        );
        riskSignals.push({
          domain: "Schedule & Critical Path",
          score: sScore,
          level: sScore >= 60 ? "high" : "medium",
          driver: `${schedSlipDays}d schedule slip, ${blockedTasks}/${totalTasks} blocked task(s)`,
        });
      }
      if (discrepancies.length > 0) {
        const cScore = Math.min(100, discrepancies.length * 30);
        riskSignals.push({
          domain: "Commercial & Cost Controls",
          score: cScore,
          level: cScore >= 60 ? "high" : "medium",
          driver: `${discrepancies.length} open financial discrepancy signal(s)`,
        });
      }
      if (materialRisk && (materialRisk.findings?.length ?? 0) > 0) {
        const mScore = Math.min(100, materialRisk.findings.length * 35);
        riskSignals.push({
          domain: "Supply Chain & Stock",
          score: mScore,
          level: mScore >= 60 ? "high" : "medium",
          driver: `${materialRisk.findings.length} material reorder shortage alert(s)`,
        });
      }

      const memoryNotes = (
        await db.query(
          `SELECT m.id,m.category,m.title,m.summary,m.entity_type,m.entity_id,m.entity_revision,
                  m.managers_only,m.tags,m.recorded_at::text,u.name AS author
           FROM ai_project_memory_notes m JOIN "user" u ON u.id=m.actor
           WHERE m.project_id=$1 AND (NOT m.managers_only OR $2)
           ORDER BY m.recorded_at DESC,m.id LIMIT 100`,
          [p, manager],
        )
      ).rows;

      const simulations = manager
        ? (
            await db.query(
              `SELECT s.id,s.scenario_name,s.currency,s.base_eac::text,s.cost_delta::text,s.simulated_eac::text,
                      s.base_revenue::text,s.revenue_delta::text,s.simulated_margin::text,s.schedule_delay_days,
                      s.assumptions,s.recorded_at::text,u.name AS author
               FROM ai_commercial_simulations s JOIN "user" u ON u.id=s.actor
               WHERE s.project_id=$1 ORDER BY s.recorded_at DESC,s.id LIMIT 50`,
              [p],
            )
          ).rows
        : [];

      const recentLogs = (
        await db.query(
          `SELECT id,assistant_role,query_text,abstained,citations,untrusted_signals,processing_provider,eval_tag,recorded_at::text
           FROM ai_intelligence_logs l
           WHERE project_id=$1 AND ${readableAnswer}
           ORDER BY recorded_at DESC,id LIMIT 30`,
          [p, manager, user.id],
        )
      ).rows;

      return {
        asOf: new Date().toISOString(),
        role: ac.role,
        provider: LOCAL_INTELLIGENCE_PROVIDER,
        validatedCapabilities: {
          voiceLanguages: ["en", "hi", "ta", "mr", "es"],
          voiceInputMode:
            "Browser/client speech dictation (Web Speech API where supported) or typed transcript with local deterministic unit/quantity parser, range/rate/negation abstention, and mandatory human confirmation before report submission.",
          imageAnalysisMode:
            "Decoded PNG/JPEG SHA-256 provenance lookup against authorized task reports; pixel content cannot independently establish installed quantities without human inspection.",
          predictiveModelLabel:
            "deterministic-heuristic-model (weighted rule scoring over recorded CPM, budget, stock & NCR signals; not probabilistic ML guarantees)",
        },
        dependencyIntelligence: {
          scheduleFinish: depReadiness.scheduleFinish,
          graph: depReadiness.dependencyGraph,
        },
        readinessIntelligence: depReadiness.readiness,
        financialDiscrepancies: discrepancies,
        predictiveRisk: {
          model: "deterministic-heuristic-model",
          insufficientData:
            totalTasks === 0 &&
            discrepancies.length === 0 &&
            !materialRisk?.findings?.length,
          signals: riskSignals,
          disclaimer:
            "Predictive risk indicators are heuristic rules derived from current persisted deltas and assume static productivity until re-baselined.",
        },
        historicalComparisons: history,
        materialRisk,
        memoryNotes,
        simulations,
        recentLogs,
      };
    });
  }

  @Post("ask")
  async ask(
    @Req() req: IncomingMessage,
    @Param("p") p: string,
    @Body() raw: unknown,
  ) {
    const user = await identity(req);
    const v = askSchema.parse(raw);
    const run = async (
      db: PoolClient,
      generated?: { key: string; text: string | null },
    ) => {
      await lockMembership(db, p);
      const ac = await projectAccess(db, p, user.id);
      const manager = ac.role === "manager";
      const op = await qualityOperation(
        db,
        "ai_intelligence_logs",
        p,
        user.id,
        v.operation,
        v,
      );
      if (op.existing)
        return {
          saved: await readSavedAnswer(db, p, manager, user.id, op.existing.id),
        };

      const querySan = sanitizeUntrustedText(v.query);
      const untrustedSignals: string[] = [...querySan.signals];
      const citations: Citation[] = [];
      const summaryParts: string[] = [];
      let abstained = false;
      let uncertaintyReason: string | null = null;
      let conflictingEvidenceDetected = false;

      const remainingQuestion =
        v.conversation &&
        ["site", "planning"].includes(v.assistantRole) &&
        /\b(?:left|remaining|still to do|still needed)\b/i.test(
          querySan.sanitized,
        ) &&
        !/\b(?:budget|spend|money|cash|days?|hours?|stock|costs?|time|payments?|invoices?)\b/i.test(
          querySan.sanitized,
        );
      const refersBack =
        (remainingQuestion &&
          /^(?:(?:and|so) )?(?:how much(?: work)?(?: is)?(?: still)? (?:left|remaining|still to do|still needed)|what(?:'s| is) (?:left|remaining)|remaining quantity)\??$/i.test(
            querySan.sanitized.trim(),
          )) ||
        /\b(it|its|that|those|they|them|their|this task|this drawing|this one)\b/i.test(
          querySan.sanitized,
        ) ||
        /^(?:and |what about |how about )?(?:when|when is it due|due date|the deadline|the quantity|planned quantity|the progress|progress)\??$/i.test(
          querySan.sanitized,
        );
      const prior =
        v.conversation && v.previous && refersBack
          ? await readSavedAnswer(db, p, manager, user.id, v.previous)
          : undefined;
      const follow =
        prior &&
        !prior.abstained &&
        !prior.needsSelection &&
        !prior.untrustedSignalsDetected?.length
          ? (prior.citations?.[0] as Citation | undefined)
          : undefined;
      // A short follow-up refers to the selected record. Matching "it"
      // as a substring of "Kitchen" or a shared trade such as "concrete"
      // can introduce other sites' dates and unrelated pending reports.
      // Explicit new names and broad searches still use normal selection.
      const selectedTask =
        follow?.kind === "task" &&
        ["site", "planning"].includes(v.assistantRole) &&
        /^(?:(?:and|so|what about|how about) )?(?:when(?: is (?:it|this task) due)?|(?:the |its )?(?:deadline|due date|quantity|planned quantity|progress)|what(?:'s| is) (?:its |the )?(?:progress|deadline|due date|planned quantity|left|remaining)|how much(?: work)?(?: is)?(?: still)? (?:left|remaining|still to do|still needed)|remaining quantity)[?.!]?$/i.test(
          querySan.sanitized.trim(),
        )
          ? follow.entityId
          : null;
      const keywords = selectedTask
        ? []
        : searchTerms(querySan.sanitized + " " + (follow?.title ?? ""));
      const approvalHistoryQuery =
        /\b(?:when|at|during|as of|historical|history)\b/i.test(
          querySan.sanitized,
        ) &&
        keywords.some((w) => ["approved", "approval"].includes(w)) &&
        keywords.some((w) =>
          ["drawing", "drawings", "document", "blueprint", "revision"].includes(
            w,
          ),
        );

      // Permission boundary enforcement on manager-only assistants
      if (
        !manager &&
        ["commercial", "procurement", "risk", "executive"].includes(
          v.assistantRole,
        )
      ) {
        abstained = true;
        uncertaintyReason =
          "Insufficient permissions: commercial, procurement, risk, and executive assistants require active project manager authorization.";
      } else if (approvalHistoryQuery) {
        const history = await historicalDrawingAnswer(
          db,
          p,
          user.id,
          manager,
          querySan.sanitized,
        );
        citations.push(...history.citations);
        untrustedSignals.push(...history.signals);
        if (history.clarification) {
          abstained = true;
          uncertaintyReason = history.clarification;
        } else {
          summaryParts.push(history.summary);
        }
      } else {
        const financeQuery = keywords.some((word) =>
          [
            "budget",
            "cost",
            "costs",
            "forecast",
            "margin",
            "revenue",
            "commercial",
            "expenditure",
            "spend",
          ].includes(word),
        );
        const orderQuery = keywords.some((word) =>
          [
            "procurement",
            "purchase",
            "orders",
            "order",
            "po",
            "delivery",
            "deliveries",
            "late",
            "overdue",
            "tranche",
            "shipment",
            "supply",
          ].includes(word),
        );
        const scheduleQuery = keywords.some((word) =>
          [
            "schedule",
            "finish",
            "baseline",
            "delay",
            "float",
            "planning",
          ].includes(word),
        );

        // Authorized documents search (quarantining any injected directives & blocking withdrawn copies for field users)
        const docRows = (
          await db.query(
            `SELECT d.id,d.name,r.revision,r.digest,cf.classification
             FROM documents d
             JOIN LATERAL (
               SELECT revision,digest FROM document_revisions WHERE document_id=d.id ORDER BY revision DESC LIMIT 1
             ) r ON true
             LEFT JOIN current_document_filings cf ON cf.document_id=d.id
             WHERE d.project_id=$1
               AND ($2 OR (${fieldReadableDocument} AND field_instruction_copy_available(d.project_id, d.id, r.revision, $4)))
               AND EXISTS (SELECT 1 FROM unnest($3::text[]) term WHERE strpos(lower(d.name), term)>0)
             ORDER BY d.name,d.id LIMIT 40`,
            [p, manager, keywords, user.id],
          )
        ).rows;
        for (const d of docRows) {
          const nameSan = sanitizeUntrustedText(String(d.name));
          if (nameSan.signals.length > 0)
            untrustedSignals.push(...nameSan.signals);
          if (
            keywords.some((kw) => nameSan.sanitized.toLowerCase().includes(kw))
          ) {
            citations.push({
              kind: "document",
              entityId: String(d.id),
              revision: Number(d.revision),
              title: nameSan.sanitized,
              excerpt: `Current Revision ${d.revision} (${d.classification ?? "general"}) · SHA-256 ${String(d.digest).slice(0, 12)}`,
            });
          }
        }

        // Check tasks & field reports (detect unreviewed conflicting reports on same task!)
        const taskRows = (
          await db.query(
            `SELECT t.id,t.name,t.unit,t.planned::text,t.due::text,
                    coalesce(a.approved,0)::text AS approved,
                    greatest(t.planned - coalesce(a.approved,0),0)::numeric(32,3)::text AS remaining
             FROM tasks t
             LEFT JOIN (
               SELECT task_id,sum(quantity) AS approved FROM effective_field_reports WHERE project_id=$1 GROUP BY task_id
             ) a ON a.task_id=t.id
             WHERE t.project_id=$1 AND ($2 OR t.assignee=$3)
             AND (t.id=$5::uuid OR ($5::uuid IS NULL AND EXISTS (SELECT 1 FROM unnest($4::text[]) term WHERE strpos(lower(t.name),term)>0)))
             ORDER BY t.due,t.id LIMIT 30`,
            [p, manager, user.id, keywords, selectedTask],
          )
        ).rows;
        const pendingReports = (
          await db.query(
            `SELECT r.id,r.task_id,r.quantity::text,r.notes
             FROM reports r
             WHERE r.project_id=$1 AND ($2 OR r.actor=$3) AND r.task_id=ANY($4::uuid[])
               AND NOT EXISTS(SELECT 1 FROM reviews v WHERE v.report_id=r.id)
               AND NOT EXISTS(SELECT 1 FROM replacements x WHERE x.previous_id=r.id)`,
            [p, manager, user.id, taskRows.map((t) => t.id)],
          )
        ).rows;
        if (pendingReports.length > 0) {
          for (const pr of pendingReports) {
            const noteSan = sanitizeUntrustedText(String(pr.notes));
            if (noteSan.signals.length > 0)
              untrustedSignals.push(...noteSan.signals);
          }
          // Multiple pending reports for same task -> conflicting unreviewed field claims
          const byTask = new Map<string, number>();
          for (const pr of pendingReports) {
            byTask.set(pr.task_id, (byTask.get(pr.task_id) ?? 0) + 1);
          }
          if (Array.from(byTask.values()).some((cnt) => cnt > 1)) {
            conflictingEvidenceDetected = true;
            summaryParts.push(
              "Conflicting unreviewed field reports exist on the same task; review required before certifying progress.",
            );
          }
        }

        for (const t of taskRows) {
          if (
            v.assistantRole !== "document" &&
            (selectedTask === t.id ||
              keywords.some((kw) => String(t.name).toLowerCase().includes(kw)))
          ) {
            citations.push({
              kind: "task",
              entityId: String(t.id),
              revision: 1,
              title: String(t.name),
              excerpt:
                `Approved ${t.approved} / Planned ${t.planned} ${t.unit} (Due ${t.due})` +
                (remainingQuestion
                  ? ` · ${t.remaining} ${t.unit} remaining`
                  : ""),
            });
          }
        }

        // Manager-authorized Commercial / Executive / Procurement / Risk context
        if (
          manager &&
          financeQuery &&
          [
            "commercial",
            "executive",
            "risk",
            "project_manager",
            "search",
          ].includes(v.assistantRole)
        ) {
          const profRows = (
            await db.query(
              `SELECT currency,budget_revision,budget_total::text,actual_cost::text,forecast_revision,forecast_eac::text,billed_revenue_net::text
               FROM project_profitability_by_currency WHERE project_id=$1 ORDER BY currency`,
              [p],
            )
          ).rows;
          if (profRows.length === 0) {
            summaryParts.push(
              "No approved project budget or commercial postings found for this query.",
            );
          }
          for (const f of profRows) {
            citations.push({
              kind: "commercial_summary",
              entityId: p,
              revision: f.budget_revision ?? 1,
              title: `${f.currency} Commercial Position`,
              excerpt: `Budget ${f.currency} ${f.budget_total} · Actual ${f.actual_cost} · Forecast EAC ${f.forecast_eac ?? "Missing"} · Earned Net ${f.billed_revenue_net}`,
            });
            summaryParts.push(
              `${f.currency}: Budget ${f.budget_total}, Actual ${f.actual_cost}, Forecast EAC ${f.forecast_eac ?? "Not forecast"}, Earned Revenue Net ${f.billed_revenue_net}.`,
            );
          }
        }

        if (
          manager &&
          orderQuery &&
          ["procurement", "risk", "project_manager", "search"].includes(
            v.assistantRole,
          )
        ) {
          const pos = (
            await db.query(
              `SELECT po.id,po.number,po.revision,o.currency,o.total::text
               FROM purchase_orders po
               JOIN purchase_offer_terms o ON o.offer=po.offer_id
               WHERE po.project_id=$1 ORDER BY po.number DESC LIMIT 15`,
              [p],
            )
          ).rows;
          for (const po of pos) {
            citations.push({
              kind: "purchase_order",
              entityId: String(po.id),
              revision: Number(po.revision),
              title: `PO-${po.number}`,
              excerpt: `${po.currency} ${po.total} (Rev ${po.revision})`,
            });
          }
          const lateDeliveries = (
            await db.query(
              `SELECT order_id,number,revision,code,unit,due::text,status,
                      outstanding::text,late_accepted::text,supplier
               FROM purchase_delivery_schedule_status
               WHERE project_id=$1 AND (status='overdue' OR late_accepted > 0)
               ORDER BY due ASC,number ASC LIMIT 15`,
              [p],
            )
          ).rows;
          for (const ld of lateDeliveries) {
            citations.push({
              kind: "delivery_schedule",
              entityId: String(ld.order_id),
              revision: Number(ld.revision || 1),
              title: `PO-${ld.number} ${ld.code} delivery (${ld.status})`,
              excerpt: `Supplier ${ld.supplier}: due ${ld.due}, outstanding ${ld.outstanding} ${ld.unit}, late accepted ${ld.late_accepted} ${ld.unit}`,
            });
            summaryParts.push(
              `PO-${ld.number} (${ld.code}, ${ld.supplier}) tranche due ${ld.due} is ${ld.status}: ${ld.outstanding} ${ld.unit} outstanding, ${ld.late_accepted} ${ld.unit} delivered late.`,
            );
          }
        }

        if (
          scheduleQuery &&
          ["planning", "project_manager", "risk"].includes(v.assistantRole)
        ) {
          const hist = await computeHistoricalComparisons(db, p, manager);
          if (hist.scheduleComparison) {
            citations.push({
              kind: "schedule_baseline",
              entityId: p,
              revision: hist.scheduleComparison.latestBaselineVersion,
              title: `Schedule Baseline v${hist.scheduleComparison.latestBaselineVersion}`,
              excerpt: `Baseline finish ${hist.scheduleComparison.baselineFinish} vs Forecast ${hist.scheduleComparison.currentForecastFinish} (Var ${hist.scheduleComparison.varianceDays}d)`,
            });
            summaryParts.push(
              `Schedule Baseline v${hist.scheduleComparison.latestBaselineVersion} finish ${hist.scheduleComparison.baselineFinish} vs CPM finish ${hist.scheduleComparison.currentForecastFinish} (${hist.scheduleComparison.varianceDays} calendar days variance).`,
            );
          }
        }

        // Memory notes in scope
        const mems = (
          await db.query(
            `SELECT id,title,summary,category FROM ai_project_memory_notes
             WHERE project_id=$1 AND (NOT managers_only OR $2)
             AND EXISTS (SELECT 1 FROM unnest($3::text[]) term WHERE strpos(lower(title || ' ' || summary),term)>0)
             ORDER BY recorded_at DESC,id LIMIT 20`,
            [p, manager, keywords],
          )
        ).rows;
        for (const m of mems) {
          const ms = sanitizeUntrustedText(String(m.summary));
          if (ms.signals.length > 0) untrustedSignals.push(...ms.signals);
          if (
            keywords.some(
              (kw) =>
                String(m.title).toLowerCase().includes(kw) ||
                ms.sanitized.toLowerCase().includes(kw),
            )
          ) {
            citations.push({
              kind: "project_memory",
              entityId: String(m.id),
              revision: 1,
              title: String(m.title),
              excerpt: ms.sanitized.slice(0, 180),
            });
          }
        }

        // Check missing evidence / conflicting state abstention rules
        if (citations.length === 0) {
          abstained = true;
          uncertaintyReason =
            "Insufficient authorized project evidence matches this query; abstaining instead of inventing facts.";
        } else if (conflictingEvidenceDetected && v.assistantRole === "site") {
          abstained = true;
          uncertaintyReason =
            "Conflicting unreviewed field reports exist on the same task; resolve manager review before acting.";
        }
      }

      let needsSelection = false;
      if (v.conversation) {
        const q = " " + normalizedWords(querySan.sanitized) + " ";
        const rank = (c: Citation) => {
          const title = normalizedWords(c.title);
          if (title && q.includes(" " + title + " ")) return 2 + title.length;
          return follow?.entityId === c.entityId && follow.kind === c.kind
            ? 1
            : 0;
        };
        // Sort before constructing either the search or model response. Re-read
        // every cited fact under today's permissions, even on a follow-up.
        citations.sort((a, b) => rank(b) - rank(a));
        // A broad task search can match several locations. Never infer a
        // deadline from the arbitrary database order of equally good matches.
        const candidates = citations.filter((c) => c.kind === "task");
        if (
          !abstained &&
          !untrustedSignals.length &&
          candidates.length > 1 &&
          !conflictingEvidenceDetected &&
          !approvalHistoryQuery &&
          ["site", "planning"].includes(v.assistantRole)
        ) {
          const best = rank(candidates[0]);
          needsSelection =
            rank(candidates[1]) === best && best >= rank(citations[0]);
        }
      }
      const remainingTask =
        remainingQuestion &&
        !needsSelection &&
        !abstained &&
        !conflictingEvidenceDetected &&
        !untrustedSignals.length &&
        citations[0]?.kind === "task"
          ? citations[0]
          : null;
      const uniqueSignals = Array.from(new Set(untrustedSignals));
      const answer = needsSelection
        ? "Which task do you mean? Choose the full name below."
        : abstained
          ? `Abstained (${v.assistantRole}): ${uncertaintyReason}`
          : remainingTask
            ? `${remainingTask.title} — ${remainingTask.excerpt}. Only approved work counts toward this figure. [1]`
            : `[${LOCAL_INTELLIGENCE_PROVIDER.id} · ${v.assistantRole}] Grounded summary across ${citations.length} authorized citation(s): ${
                summaryParts.join(" ") ||
                citations
                  .slice(0, 3)
                  .map((c) => `${c.title}: ${c.excerpt}`)
                  .join("; ")
              }`;

      const prompt: Conversation = {
        question: querySan.sanitized,
        previousQuestion: follow ? prior.sanitizedQuery : undefined,
        sources: citations
          .slice(0, 1)
          .map(({ kind, title, excerpt }) => ({ kind, title, excerpt })),
      };
      const eligible =
        v.conversation &&
        !needsSelection &&
        !abstained &&
        !conflictingEvidenceDetected &&
        !approvalHistoryQuery &&
        !uniqueSignals.length &&
        canGenerate(prompt) &&
        (!follow || citations[0]?.entityId === follow.entityId);
      const key = createHash("sha256")
        .update(JSON.stringify({ manager, prompt, citations }))
        .digest("hex");
      if (!generated && eligible) return { prompt, key };
      const reply = eligible && generated?.key === key ? generated.text : null;
      const provider = reply
        ? {
            ...LOCAL_INTELLIGENCE_PROVIDER,
            id: "local-qwen3-1.7b.v1",
            kind: "local-language-model",
          }
        : LOCAL_INTELLIGENCE_PROVIDER;
      const snapshot = {
        assistantRole: v.assistantRole,
        provider,
        ...(needsSelection ? { needsSelection: true } : {}),
        ...(follow ? { previous: v.previous } : {}),
        authorityMode: LOCAL_INTELLIGENCE_PROVIDER.authorityMode,
        permissions: {
          canApproveFinancial: false,
          canIssuePermit: false,
          canCertifyConstruction: false,
        },
        abstained,
        uncertaintyReason,
        conflictingEvidenceDetected,
        untrustedSignalsDetected: uniqueSignals,
        sanitizedQuery: querySan.sanitized,
        answer: reply ?? answer,
        citations,
      };

      const row = (
        await db.query(
          `INSERT INTO ai_intelligence_logs(project_id,assistant_role,actor,query_text,abstained,citations,untrusted_signals,processing_provider,eval_tag,operation,fingerprint,answer_snapshot,answered_as_manager)
           VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) RETURNING id,recorded_at`,
          [
            p,
            v.assistantRole,
            user.id,
            querySan.sanitized,
            abstained,
            JSON.stringify(citations),
            uniqueSignals,
            provider.id,
            v.evalTag ?? null,
            v.operation,
            op.fingerprint,
            JSON.stringify(snapshot),
            manager,
          ],
        )
      ).rows[0];

      await audit(
        db,
        ac.company_id,
        p,
        user.id,
        "ai.query." + v.assistantRole,
        row.id,
        1,
        {
          abstained: String(abstained),
          citationCount: String(citations.length),
          untrustedCount: String(uniqueSignals.length),
        },
      );

      return {
        saved: { id: row.id, recordedAt: row.recorded_at, ...snapshot },
      };
    };
    const first = await transaction((db) => run(db));
    if (!first.prompt) return first.saved;
    // Release membership locks before inference. Recheck access, operation and facts before logging.
    const text = await generateAnswer(first.prompt);
    return (await transaction((db) => run(db, { key: first.key, text }))).saved;
  }

  @Post("memory")
  async addMemory(
    @Req() req: IncomingMessage,
    @Param("p") p: string,
    @Body() raw: unknown,
  ) {
    const user = await identity(req);
    const v = memorySchema.parse(raw);
    return transaction(async (db) => {
      await lockMembership(db, p);
      const ac = await projectAccess(db, p, user.id, v.managersOnly);
      if (v.managersOnly && ac.role !== "manager") {
        throw new ForbiddenException(
          "Manager role required for restricted memory entries.",
        );
      }
      const op = await qualityOperation(
        db,
        "ai_project_memory_notes",
        p,
        user.id,
        v.operation,
        v,
      );
      if (op.existing) return op.existing;
      const row = (
        await db.query(
          `INSERT INTO ai_project_memory_notes(project_id,category,title,summary,entity_type,entity_id,entity_revision,managers_only,tags,actor,operation,fingerprint)
           VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) RETURNING id`,
          [
            p,
            v.category,
            v.title,
            v.summary,
            v.entityType ?? null,
            v.entityId ?? null,
            v.entityRevision ?? null,
            v.managersOnly,
            v.tags,
            user.id,
            v.operation,
            op.fingerprint,
          ],
        )
      ).rows[0];
      await audit(db, ac.company_id, p, user.id, "ai.memory.recorded", row.id);
      return row;
    });
  }

  @Post("simulate")
  async simulateCommercial(
    @Req() req: IncomingMessage,
    @Param("p") p: string,
    @Body() raw: unknown,
  ) {
    const user = await identity(req);
    const v = simulateSchema.parse(raw);
    return transaction(async (db) => {
      await lockMembership(db, p);
      const ac = await projectAccess(db, p, user.id, true);
      const op = await qualityOperation(
        db,
        "ai_commercial_simulations",
        p,
        user.id,
        v.operation,
        v,
      );
      if (op.existing) return op.existing;

      const cur = (
        await db.query(
          `SELECT budget_total::text,forecast_eac::text,billed_revenue_net::text
           FROM project_profitability_by_currency WHERE project_id=$1 AND currency=$2`,
          [p, v.currency],
        )
      ).rows[0];

      const baseEacStr = cur?.forecast_eac ?? cur?.budget_total ?? "0.00";
      const baseRevStr = cur?.billed_revenue_net ?? "0.00";
      const baseEac = toCents(baseEacStr);
      const cDelta = toCents(v.costDelta);
      const simEac = baseEac + cDelta;
      const baseRev = toCents(baseRevStr);
      const rDelta = toCents(v.revenueDelta);
      const simMargin = baseRev + rDelta - simEac;

      const row = (
        await db.query(
          `INSERT INTO ai_commercial_simulations(project_id,scenario_name,currency,base_eac,cost_delta,simulated_eac,base_revenue,revenue_delta,simulated_margin,schedule_delay_days,assumptions,isolated,actor,operation,fingerprint)
           VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,true,$12,$13,$14)
           RETURNING id,simulated_eac::text,simulated_margin::text`,
          [
            p,
            v.scenarioName,
            v.currency,
            fromCents(baseEac),
            fromCents(cDelta),
            fromCents(simEac),
            fromCents(baseRev),
            fromCents(rDelta),
            fromCents(simMargin),
            v.scheduleDelayDays,
            v.assumptions,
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
        "ai.simulation.created",
        row.id,
      );
      return {
        ...row,
        isolated: true,
        mutatesLiveLedgers: false,
        baseBasis: cur?.forecast_eac
          ? "Latest approved Cost Forecast EAC"
          : cur?.budget_total
            ? "Approved Budget fallback (no approved Cost Forecast)"
            : "Zero baseline fallback",
      };
    });
  }

  @Post("voice-draft")
  async voiceDraft(
    @Req() req: IncomingMessage,
    @Param("p") p: string,
    @Body() raw: unknown,
  ) {
    const user = await identity(req);
    const v = voiceDraftSchema.parse(raw);
    return transaction(async (db) => {
      await lockMembership(db, p);
      const ac = await projectAccess(db, p, user.id);
      const op = await qualityOperation(
        db,
        "ai_intelligence_logs",
        p,
        user.id,
        v.operation,
        { kind: "voice_draft", ...v },
      );
      if (op.existing)
        return readSavedAnswer(
          db,
          p,
          ac.role === "manager",
          user.id,
          op.existing.id,
        );

      const lower = v.transcript.toLowerCase();
      const parsedMeasurement = parseTranscriptMeasurement(v.transcript);
      const measurement = parsedMeasurement.measurement;

      const tasks = (
        await db.query(
          `SELECT id,name,unit FROM tasks WHERE project_id=$1 AND ($2 OR assignee=$3) ORDER BY due`,
          [p, ac.role === "manager", user.id],
        )
      ).rows;
      const candidates = v.taskId
        ? tasks.filter((t) => t.id === v.taskId)
        : tasks.filter((t) =>
            searchTerms(lower).some(
              (term) =>
                term.length >= 4 && String(t.name).toLowerCase().includes(term),
            ),
          );
      const taskAmbiguous = !v.taskId && candidates.length > 1;
      const matchedTask = candidates.length === 1 ? candidates[0] : null;
      const unitMismatch =
        matchedTask && measurement && matchedTask.unit !== measurement.unit;
      const detectedQuantity =
        unitMismatch || taskAmbiguous ? null : (measurement?.quantity ?? null);
      const abstained = detectedQuantity === null;
      const cleanSan = sanitizeUntrustedText(v.transcript);
      const parseReasonMessage: Record<string, string> = {
        range:
          "Range detected (e.g. X to Y); confirm the exact completed quantity before submitting.",
        rate: "Rate detected (e.g. per hour/day); confirm the total completed quantity instead of a rate.",
        negated_or_future:
          "Negated, planned, or future work detected; enter actual completed progress manually if applicable.",
        subtotal_only:
          "Subtotal-only figure detected; clarify total completed quantity before submitting.",
        ambiguous_multiple:
          "Multiple quantities detected; confirm a single unambiguous completed measurement.",
      };
      const uncertaintyReason = abstained
        ? taskAmbiguous
          ? "Multiple project tasks match this transcript; select the exact task and confirm quantity."
          : unitMismatch
            ? "The reported unit differs from the task unit. Confirm the correct measurement."
            : (parseReasonMessage[parsedMeasurement.reason] ??
              "One unambiguous measured quantity and unit are required.")
        : null;
      const draft = {
        taskId: matchedTask?.id ?? null,
        taskName: matchedTask?.name ?? null,
        suggestedQuantity: detectedQuantity,
        detectedUnit: measurement?.unit ?? null,
        parseReason: parsedMeasurement.reason,
        workDate: v.workDate ?? new Date().toISOString().slice(0, 10),
        cleanNotes: cleanSan.sanitized,
        preservedOriginalTranscript: v.transcript,
        language: v.language,
        requiresHumanConfirmation: true,
        autoSubmitted: false,
      };
      const citations: Citation[] = matchedTask
        ? [
            {
              kind: "task",
              entityId: matchedTask.id,
              revision: 1,
              title: matchedTask.name,
              excerpt: `Target unit ${matchedTask.unit}`,
            },
          ]
        : [];

      const snapshot = {
        abstained,
        uncertaintyReason,
        draft,
        citations,
      };

      const row = (
        await db.query(
          `INSERT INTO ai_intelligence_logs(project_id,assistant_role,actor,query_text,abstained,citations,untrusted_signals,processing_provider,operation,fingerprint,answer_snapshot,answered_as_manager)
           VALUES($1,'voice_draft',$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING id,recorded_at`,
          [
            p,
            user.id,
            `[${v.language}] ${cleanSan.sanitized}`,
            abstained,
            JSON.stringify(citations),
            cleanSan.signals,
            LOCAL_INTELLIGENCE_PROVIDER.id,
            v.operation,
            op.fingerprint,
            JSON.stringify(snapshot),
            ac.role === "manager",
          ],
        )
      ).rows[0];
      await audit(db, ac.company_id, p, user.id, "ai.voice.drafted", row.id);
      return { id: row.id, recordedAt: row.recorded_at, ...snapshot };
    });
  }

  @Post("photo-draft")
  async photoDraft(
    @Req() req: IncomingMessage,
    @Param("p") p: string,
    @Body() raw: unknown,
  ) {
    const user = await identity(req);
    const v = photoDraftSchema.parse(raw);
    const bytes = Buffer.from(v.image, "base64");
    const digest = createHash("sha256").update(bytes).digest("hex");

    return transaction(async (db) => {
      await lockMembership(db, p);
      const ac = await projectAccess(db, p, user.id);
      const op = await qualityOperation(
        db,
        "ai_intelligence_logs",
        p,
        user.id,
        v.operation,
        {
          kind: "photo_draft",
          digest,
          note: v.note ?? "",
          taskId: v.taskId ?? null,
        },
      );
      if (op.existing)
        return readSavedAnswer(
          db,
          p,
          ac.role === "manager",
          user.id,
          op.existing.id,
        );

      const meta = await inspectImage(bytes);
      const mediaType = "image/" + meta.format;
      const task = v.taskId
        ? (
            await db.query(
              `SELECT id,name,unit,planned::text FROM tasks WHERE project_id=$1 AND id=$2 AND ($3 OR assignee=$4)`,
              [p, v.taskId, ac.role === "manager", user.id],
            )
          ).rows[0]
        : null;

      const noteSan = sanitizeUntrustedText(v.note ?? "");
      const citations: Citation[] = task
        ? [
            {
              kind: "task",
              entityId: task.id,
              revision: 1,
              title: task.name,
              excerpt: `Planned ${task.planned} ${task.unit}`,
            },
          ]
        : [];

      const matchingReports = task
        ? (
            await db.query(
              `SELECT r.id,r.work_date::text AS "workDate",r.quantity::text AS quantity,
                CASE WHEN x.previous_id IS NOT NULL THEN 'superseded'
                  ELSE coalesce(v.decision,'pending') END AS status
           FROM reports r LEFT JOIN reviews v ON (v.project_id,v.report_id)=(r.project_id,r.id)
           LEFT JOIN replacements x ON (x.project_id,x.previous_id)=(r.project_id,r.id)
          WHERE r.project_id=$1 AND r.task_id=$2 AND r.photo_hash=$3 AND ($4 OR r.actor=$5)
          ORDER BY r.work_date DESC,r.created_at DESC,r.id LIMIT 10`,
              [p, task.id, digest, ac.role === "manager", user.id],
            )
          ).rows
        : [];
      for (const report of matchingReports) {
        citations.push({
          kind: "field_report",
          entityId: report.id,
          revision: null,
          title: "Field report on " + report.workDate,
          excerpt:
            report.quantity +
            " " +
            task.unit +
            " reported; review status " +
            report.status,
        });
      }

      const hasMatch = matchingReports.length > 0;
      const photoAbstained = !task || !hasMatch;
      const provenanceStatus = !task
        ? "unlinked_or_unauthorized_task"
        : hasMatch
          ? matchingReports.some((r) => r.status === "superseded")
            ? "matched_superseded_report_history"
            : "matched_existing_evidence"
          : "unseen_photo_needs_human_measurement";
      const confidence = !task ? "low" : hasMatch ? "high" : "low";
      const confidenceBasis = !task
        ? "No authorized project task selected."
        : hasMatch
          ? "SHA-256 digest matches recorded project field evidence for this task; pixel content alone does not independently verify quantities."
          : "Decoded image has no matching SHA-256 report digest on this task; pixel content cannot establish installed quantities without human inspection.";

      const snapshot = {
        matchingReports: matchingReports.map((report) => ({
          ...report,
          unit: task.unit,
        })),
        imageDigest: digest,
        mediaType,
        dimensions: `${meta.width}x${meta.height}`,
        abstained: photoAbstained,
        provenanceStatus,
        confidenceBasis,
        uncertaintyReason: !task
          ? "No authorized task selected; suggestion withheld until engineer selects a task."
          : hasMatch
            ? null
            : "Unseen photograph (no prior SHA-256 report match on this task). Pixel inspection alone cannot verify quantity; human site measurement is required.",
        suggestion: {
          taskId: task?.id ?? null,
          taskName: task?.name ?? null,
          suggestedQuantity: null,
          quantityInferredFromPixels: false,
          observationDraft: task
            ? hasMatch
              ? `Provenance match (${mediaType}, ${digest.slice(0, 12)}) linked to ${task.name} and ${matchingReports.length} recorded report(s). ${noteSan.sanitized}`.trim()
              : `Unseen field photograph (${mediaType}, ${digest.slice(0, 12)}) linked to ${task.name}; human quantity confirmation required. ${noteSan.sanitized}`.trim()
            : "Unlinked field photograph.",
          confidence,
          confidenceBasis,
          canCertifyConstruction: false,
          requiresHumanConfirmation: true,
        },
        citations,
      };

      const row = (
        await db.query(
          `INSERT INTO ai_intelligence_logs(project_id,assistant_role,actor,query_text,abstained,citations,untrusted_signals,processing_provider,operation,fingerprint,answer_snapshot,answered_as_manager)
           VALUES($1,'photo_draft',$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING id,recorded_at`,
          [
            p,
            user.id,
            `Photo SHA-256 ${digest.slice(0, 16)} ${noteSan.sanitized}`.trim(),
            photoAbstained,
            JSON.stringify(citations),
            noteSan.signals,
            LOCAL_INTELLIGENCE_PROVIDER.id,
            v.operation,
            op.fingerprint,
            JSON.stringify(snapshot),
            ac.role === "manager",
          ],
        )
      ).rows[0];
      await audit(db, ac.company_id, p, user.id, "ai.photo.drafted", row.id);
      return { id: row.id, recordedAt: row.recorded_at, ...snapshot };
    });
  }
}
