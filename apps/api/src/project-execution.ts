import { fieldReadableDocument } from "./document-visibility.ts";
import {
  BadRequestException,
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
  StreamableFile,
} from "@nestjs/common";
import type { IncomingMessage } from "node:http";
import type { PoolClient } from "pg";
import { z } from "zod";
import {
  id,
  report as reportContract,
} from "../../../packages/contracts/input.ts";
import {
  audit,
  identity,
  lockMembership,
  projectAccess,
  transaction,
} from "./access.ts";
import { qualityOperation } from "./quality-operation.ts";
import { readPhoto, saveDrawing } from "./storage.ts";

const boardColumns = z.enum([
  "backlog",
  "todo",
  "in_progress",
  "review",
  "blocked",
  "done",
]);
const priorities = z.enum(["low", "medium", "high", "critical"]);

const wbsSchema = z.strictObject({
  operation: id,
  parentId: id.nullable().default(null),
  code: z.string().trim().min(1).max(40).toUpperCase(),
  title: z.string().trim().min(1).max(180),
  locationId: id.nullable().default(null),
  packageId: id.nullable().default(null),
  costCode: z.string().trim().max(40).nullable().default(null),
  sortOrder: z.number().int().min(0).max(100000).default(0),
});

const subtaskSchema = z.strictObject({
  operation: id,
  taskId: id,
  title: z.string().trim().min(1).max(180),
  assignee: z.string().trim().min(1).max(128).nullable().default(null),
  dueOn: z.iso.date().nullable().default(null),
  sortOrder: z.number().int().min(0).max(100000).default(0),
});

const toggleSubtaskSchema = z.strictObject({
  completed: z.boolean(),
});

const kanbanSchema = z.strictObject({
  operation: id,
  taskId: id,
  toColumn: boardColumns,
  priority: priorities.default("medium"),
  wbsNodeId: id.nullable().default(null),
  reason: z.string().trim().max(500).default(""),
});

const issueSchema = z.strictObject({
  operation: id,
  code: z.string().trim().min(1).max(40).toUpperCase(),
  title: z.string().trim().min(1).max(180),
  description: z.string().trim().min(1).max(2000),
  category: z.enum([
    "site",
    "design",
    "commercial",
    "supply",
    "coordination",
    "safety",
  ]),
  severity: priorities,
  locationId: id,
  packageId: id,
  wbsNodeId: id.nullable().default(null),
  ownerId: z.string().trim().min(1).max(128).nullable().default(null),
  dueOn: z.iso.date().nullable().default(null),
  photo: reportContract.shape.photo.optional(),
});

const issueEventSchema = z.strictObject({
  operation: id,
  action: z.enum(["assigned", "in_progress", "resolved", "closed", "reopened"]),
  note: z.string().trim().min(1).max(2000),
  nextOwnerId: z.string().trim().min(1).max(128).nullable().default(null),
  photo: reportContract.shape.photo.optional(),
});

const siteInstructionSchema = z.strictObject({
  operation: id,
  code: z.string().trim().min(1).max(40).toUpperCase(),
  title: z.string().trim().min(1).max(180),
  body: z.string().trim().min(1).max(3000),
  issuedOn: z.iso.date(),
  locationId: id,
  packageId: id,
  wbsNodeId: id.nullable().default(null),
  documentId: id.nullable().default(null),
  documentRevision: z
    .number()
    .int()
    .positive()
    .max(2147483647)
    .nullable()
    .default(null),
  recipientId: z.string().trim().min(1).max(128),
});

const siteInstructionEventSchema = z.strictObject({
  operation: id,
  action: z.enum(["acknowledged", "completed", "cancelled"]),
  responseNote: z.string().trim().min(1).max(2000),
  photo: reportContract.shape.photo.optional(),
});

const workLogSchema = z.strictObject({
  operation: id,
  logDate: z.iso.date(),
  shift: z.enum(["day", "night", "extended"]).default("day"),
  locationId: id,
  packageId: id,
  wbsNodeId: id.nullable().default(null),
  weather: z.string().trim().min(1).max(80),
  crewCount: z.number().int().min(0).max(50000),
  equipmentCount: z.number().int().min(0).max(10000),
  summary: z.string().trim().min(1).max(2000),
  hindranceNotes: z.string().trim().max(2000).default(""),
  reportId: id.nullable().default(null),
});

const commentSchema = z.strictObject({
  operation: id,
  entityType: z.enum([
    "task",
    "issue",
    "site_instruction",
    "document",
    "wbs",
    "report",
  ]),
  entityId: id,
  parentCommentId: id.nullable().default(null),
  body: z.string().trim().min(1).max(2000),
  mentionedUserIds: z
    .array(z.string().trim().min(1).max(128))
    .max(25)
    .default([]),
});

async function assertEntityInProject(
  db: PoolClient,
  projectId: string,
  entityType: z.infer<typeof commentSchema>["entityType"],
  entityId: string,
  manager: boolean,
  userId: string,
) {
  const tableMap: Record<typeof entityType, string> = {
    task: "tasks",
    issue: "project_issues",
    site_instruction: "site_instructions",
    document: "documents",
    wbs: "wbs_nodes",
    report: "reports",
  };
  const condition =
    entityType === "document"
      ? ` AND ($3 OR ${fieldReadableDocument})`
      : entityType === "site_instruction"
        ? " AND ($3 OR d.recipient_id=$4)"
        : "";
  const args: (string | boolean)[] = [projectId, entityId];
  if (condition) args.push(manager);
  if (entityType === "site_instruction") args.push(userId);
  const found = await db.query(
    `SELECT 1 FROM ${tableMap[entityType]} d WHERE d.project_id=$1 AND d.id=$2${condition}`,
    args,
  );
  if (!found.rowCount) {
    throw new NotFoundException(
      `Target ${entityType} not found in this project.`,
    );
  }
}

async function emitNotification(
  db: PoolClient,
  companyId: string,
  projectId: string,
  recipientId: string,
  category: string,
  severity: "info" | "warning" | "critical",
  title: string,
  body: string,
  entityType: string,
  entityId: string,
  dedupKey: string,
) {
  await db.query(
    `INSERT INTO enterprise_notifications(company_id,project_id,recipient_id,category,severity,title,body,entity_type,entity_id,dedup_key)
     VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
     ON CONFLICT(company_id,recipient_id,dedup_key) DO NOTHING`,
    [
      companyId,
      projectId,
      recipientId,
      category,
      severity,
      title,
      body,
      entityType,
      entityId,
      dedupKey,
    ],
  );
}

@Controller("v1/projects/:p/execution")
export class ProjectExecutionController {
  @Get()
  @Header("Cache-Control", "private, no-store")
  async state(@Req() req: IncomingMessage, @Param("p") p: string) {
    const user = await identity(req);
    return transaction(async (db) => {
      const ac = await projectAccess(db, p, user.id);
      const isManager = ac.role === "manager";
      const { archived, project_date } = (
        await db.query(
          `SELECT coalesce(a.archived,false) AS archived,
            (CURRENT_TIMESTAMP AT TIME ZONE p.reporting_timezone)::date::text AS project_date
           FROM projects p LEFT JOIN current_project_archive_state a ON a.project_id=p.id
           WHERE p.id=$1`,
          [p],
        )
      ).rows[0];

      const wbsNodes = (
        await db.query(
          `SELECT w.*, u.name AS actor_name
           FROM wbs_nodes w JOIN "user" u ON u.id=w.actor
           WHERE w.project_id=$1 ORDER BY w.sort_order, w.code, w.id`,
          [p],
        )
      ).rows;

      const tasks = (
        await db.query(
          `SELECT t.id, t.name, t.assignee, u.name AS assignee_name, t.location_id, l.name AS location_name,
                  t.package_id, pk.name AS package_name, t.unit, t.planned::text, t.due::text,
                  COALESCE(b.board_column, 'todo') AS board_column,
                  COALESCE(b.priority, 'medium') AS priority,
                  b.wbs_node_id,
                  COALESCE((
                    SELECT sum(r.quantity) FROM reports r
                    JOIN reviews v ON v.report_id=r.id AND v.decision='approved'
                    LEFT JOIN replacements x ON x.previous_id=r.id
                    WHERE r.task_id=t.id AND x.previous_id IS NULL
                  ), 0)::text AS approved
           FROM tasks t
           JOIN "user" u ON u.id=t.assignee
           JOIN locations l ON (l.project_id,l.id)=(t.project_id,t.location_id)
           JOIN packages pk ON (pk.project_id,pk.id)=(t.project_id,t.package_id)
           LEFT JOIN task_board_states b ON (b.project_id,b.task_id)=(t.project_id,t.id)
           WHERE t.project_id=$1 AND ($2 OR t.assignee=$3)
           ORDER BY t.due, t.name, t.id`,
          [p, isManager, user.id],
        )
      ).rows;

      const subtasks = (
        await db.query(
          `SELECT s.*, u.name AS assignee_name
           FROM task_subtasks s LEFT JOIN "user" u ON u.id=s.assignee
           JOIN tasks t ON (t.project_id,t.id)=(s.project_id,s.task_id)
           WHERE s.project_id=$1 AND ($2 OR t.assignee=$3 OR s.assignee=$3)
           ORDER BY s.sort_order, s.created_at, s.id`,
          [p, isManager, user.id],
        )
      ).rows;

      const boardEvents = (
        await db.query(
          `SELECT e.*, u.name AS actor_name
           FROM task_board_events e JOIN "user" u ON u.id=e.actor
           WHERE e.project_id=$1 ORDER BY e.created_at DESC, e.id LIMIT 120`,
          [p],
        )
      ).rows;

      const issues = (
        await db.query(
          `SELECT i.*, l.name AS location_name, pk.name AS package_name,
                  u.name AS actor_name, ou.name AS owner_name, w.code AS wbs_code
           FROM project_issues i
           JOIN locations l ON (l.project_id,l.id)=(i.project_id,i.location_id)
           JOIN packages pk ON (pk.project_id,pk.id)=(i.project_id,i.package_id)
           JOIN "user" u ON u.id=i.actor
           LEFT JOIN "user" ou ON ou.id=i.owner_id
           LEFT JOIN wbs_nodes w ON (w.project_id,w.id)=(i.project_id,i.wbs_node_id)
           WHERE i.project_id=$1 ORDER BY i.number DESC`,
          [p],
        )
      ).rows;

      const issueEvents = (
        await db.query(
          `SELECT e.*, u.name AS actor_name
           FROM project_issue_events e JOIN "user" u ON u.id=e.actor
           WHERE e.project_id=$1 ORDER BY e.created_at DESC, e.id LIMIT 200`,
          [p],
        )
      ).rows;

      const siteInstructions = (
        await db.query(
          `SELECT s.id,s.project_id,s.number,s.code,s.title,s.body,s.issued_on,s.location_id,s.package_id,
                  s.wbs_node_id,s.recipient_id,s.status,s.actor,s.created_at,d.id AS document_id,
                  CASE WHEN d.id IS NOT NULL THEN s.document_revision END AS document_revision,
                  l.name AS location_name, pk.name AS package_name,
                  iu.name AS issuer_name, ru.name AS recipient_name, w.code AS wbs_code, d.name AS document_name
           FROM site_instructions s
           JOIN locations l ON (l.project_id,l.id)=(s.project_id,s.location_id)
           JOIN packages pk ON (pk.project_id,pk.id)=(s.project_id,s.package_id)
           JOIN "user" iu ON iu.id=s.actor
           JOIN "user" ru ON ru.id=s.recipient_id
           LEFT JOIN wbs_nodes w ON (w.project_id,w.id)=(s.project_id,s.wbs_node_id)
           LEFT JOIN documents d ON (d.project_id,d.id)=(s.project_id,s.document_id) AND ($2 OR ${fieldReadableDocument})
           WHERE s.project_id=$1 AND ($2 OR s.recipient_id=$3)
           ORDER BY s.number DESC`,
          [p, isManager, user.id],
        )
      ).rows;

      const instructionEvents = (
        await db.query(
          `SELECT e.*, u.name AS actor_name
           FROM site_instruction_events e JOIN "user" u ON u.id=e.actor
           JOIN site_instructions si ON (si.project_id,si.id)=(e.project_id,e.instruction_id)
           WHERE e.project_id=$1 AND ($2 OR si.recipient_id=$3) ORDER BY e.created_at DESC, e.id LIMIT 200`,
          [p, isManager, user.id],
        )
      ).rows;

      const workLogs = (
        await db.query(
          `SELECT w.*, w.log_date::text AS log_date, l.name AS location_name, pk.name AS package_name, u.name AS actor_name
           FROM daily_work_logs w
           JOIN locations l ON (l.project_id,l.id)=(w.project_id,w.location_id)
           JOIN packages pk ON (pk.project_id,pk.id)=(w.project_id,w.package_id)
           JOIN "user" u ON u.id=w.actor
           WHERE w.project_id=$1 ORDER BY w.log_date DESC, w.created_at DESC LIMIT 120`,
          [p],
        )
      ).rows;

      const comments = (
        await db.query(
          `SELECT c.*, u.name AS actor_name
           FROM entity_comments c JOIN "user" u ON u.id=c.actor
           WHERE c.project_id=$1 AND ($2 OR (
             (c.entity_type<>'document' OR EXISTS(SELECT 1 FROM documents d WHERE (d.project_id,d.id)=(c.project_id,c.entity_id) AND ${fieldReadableDocument}))
             AND (c.entity_type<>'site_instruction' OR EXISTS(SELECT 1 FROM site_instructions si WHERE (si.project_id,si.id)=(c.project_id,c.entity_id) AND si.recipient_id=$3))
           )) ORDER BY c.created_at ASC, c.id LIMIT 300`,
          [p, isManager, user.id],
        )
      ).rows;

      const members = (
        await db.query(
          `SELECT u.id, u.name, m.role
           FROM members m JOIN "user" u ON u.id=m.user_id
           WHERE m.project_id=$1 AND m.revoked_at IS NULL ORDER BY m.role DESC, u.name`,
          [p],
        )
      ).rows;

      const locations = (
        await db.query(
          `SELECT id, name FROM locations WHERE project_id=$1 ORDER BY name, id`,
          [p],
        )
      ).rows;
      const packages = (
        await db.query(
          `SELECT id, name FROM packages WHERE project_id=$1 ORDER BY name, id`,
          [p],
        )
      ).rows;
      const documents = (
        await db.query(
          `SELECT d.id, d.name, MAX(r.revision) AS revision
           FROM documents d JOIN document_revisions r ON r.document_id=d.id
           WHERE d.project_id=$1 AND d.audience='project' AND ($2 OR ${fieldReadableDocument})
           GROUP BY d.id, d.name ORDER BY d.name`,
          [p, isManager],
        )
      ).rows;
      const costCodes = (
        await db.query(
          `SELECT DISTINCT ON (code) code, name, active
           FROM cost_code_revisions WHERE project_id=$1 ORDER BY code, revision DESC`,
          [p],
        )
      ).rows.filter((c) => c.active);

      return {
        role: ac.role,
        archived,
        projectDate: project_date,
        wbsNodes,
        tasks,
        subtasks,
        boardEvents,
        issues,
        issueEvents,
        siteInstructions,
        instructionEvents,
        workLogs,
        comments,
        members,
        locations,
        packages,
        documents,
        costCodes,
      };
    });
  }

  @Get("graph")
  @Header("Cache-Control", "private, no-store")
  async graph(@Req() req: IncomingMessage, @Param("p") p: string) {
    const user = await identity(req);
    return transaction(async (db) => {
      await db.query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ");
      const ac = await projectAccess(db, p, user.id);
      const isManager = ac.role === "manager";
      const nodes: Array<{
        id: string;
        kind: string;
        code: string;
        label: string;
        status: string;
      }> = [];
      const edges: Array<{ from: string; to: string; relation: string }> = [];

      const proj = (
        await db.query(`SELECT id, name FROM projects WHERE id=$1`, [p])
      ).rows[0];
      if (proj) {
        nodes.push({
          id: `project:${proj.id}`,
          kind: "project",
          code: "PRJ",
          label: proj.name,
          status: "active",
        });
      }

      const locs = (
        await db.query(`SELECT id, name FROM locations WHERE project_id=$1`, [
          p,
        ])
      ).rows;
      for (const l of locs) {
        nodes.push({
          id: `location:${l.id}`,
          kind: "location",
          code: "LOC",
          label: l.name,
          status: "active",
        });
        edges.push({
          from: `project:${p}`,
          to: `location:${l.id}`,
          relation: "HAS_LOCATION",
        });
      }

      const pkgs = (
        await db.query(`SELECT id, name FROM packages WHERE project_id=$1`, [p])
      ).rows;
      for (const pk of pkgs) {
        nodes.push({
          id: `package:${pk.id}`,
          kind: "package",
          code: "PKG",
          label: pk.name,
          status: "active",
        });
        edges.push({
          from: `project:${p}`,
          to: `package:${pk.id}`,
          relation: "HAS_PACKAGE",
        });
      }

      const wbsRows = (
        await db.query(
          `SELECT id, parent_id, code, title, location_id, package_id, cost_code, active FROM wbs_nodes WHERE project_id=$1`,
          [p],
        )
      ).rows;
      for (const w of wbsRows) {
        nodes.push({
          id: `wbs:${w.id}`,
          kind: "wbs",
          code: w.code,
          label: w.title,
          status: w.active ? "active" : "inactive",
        });
        edges.push({
          from: w.parent_id ? `wbs:${w.parent_id}` : `project:${p}`,
          to: `wbs:${w.id}`,
          relation: w.parent_id ? "CHILD_WBS" : "HAS_WBS",
        });
        if (w.location_id)
          edges.push({
            from: `wbs:${w.id}`,
            to: `location:${w.location_id}`,
            relation: "SCOPED_TO_LOCATION",
          });
        if (w.package_id)
          edges.push({
            from: `wbs:${w.id}`,
            to: `package:${w.package_id}`,
            relation: "SCOPED_TO_PACKAGE",
          });
      }

      const taskRows = (
        await db.query(
          `SELECT t.id, t.name, t.assignee, t.location_id, t.package_id,
                  COALESCE(b.board_column,'todo') AS board_column, b.wbs_node_id
           FROM tasks t LEFT JOIN task_board_states b ON (b.project_id,b.task_id)=(t.project_id,t.id)
           WHERE t.project_id=$1 AND ($2 OR t.assignee=$3)`,
          [p, isManager, user.id],
        )
      ).rows;
      for (const t of taskRows) {
        nodes.push({
          id: `task:${t.id}`,
          kind: "task",
          code: "TSK",
          label: t.name,
          status: t.board_column,
        });
        edges.push({
          from: `task:${t.id}`,
          to: `location:${t.location_id}`,
          relation: "AT_LOCATION",
        });
        edges.push({
          from: `task:${t.id}`,
          to: `package:${t.package_id}`,
          relation: "IN_PACKAGE",
        });
        if (t.wbs_node_id)
          edges.push({
            from: `wbs:${t.wbs_node_id}`,
            to: `task:${t.id}`,
            relation: "CONTAINS_TASK",
          });
      }

      const subRows = (
        await db.query(
          `SELECT s.id, s.task_id, s.title, s.completed
           FROM task_subtasks s JOIN tasks t ON (t.project_id,t.id)=(s.project_id,s.task_id)
           WHERE s.project_id=$1 AND ($2 OR t.assignee=$3 OR s.assignee=$3)`,
          [p, isManager, user.id],
        )
      ).rows;
      for (const s of subRows) {
        nodes.push({
          id: `subtask:${s.id}`,
          kind: "subtask",
          code: "SUB",
          label: s.title,
          status: s.completed ? "done" : "open",
        });
        edges.push({
          from: `task:${s.task_id}`,
          to: `subtask:${s.id}`,
          relation: "HAS_SUBTASK",
        });
      }

      const actRows = (
        await db.query(
          `SELECT code, name, task_id, predecessors, dependency_links
           FROM current_activities WHERE project_id=$1`,
          [p],
        )
      ).rows;
      for (const a of actRows) {
        nodes.push({
          id: `activity:${a.code}`,
          kind: "activity",
          code: a.code,
          label: a.name,
          status: "scheduled",
        });
        if (a.task_id) {
          edges.push({
            from: `activity:${a.code}`,
            to: `task:${a.task_id}`,
            relation: "EXECUTES_TASK",
          });
        }
        const links = Array.isArray(a.dependency_links)
          ? a.dependency_links
          : [];
        const covered = new Set<string>();
        for (const link of links) {
          if (
            link &&
            typeof link.code === "string" &&
            typeof link.type === "string"
          ) {
            covered.add(link.code);
            edges.push({
              from: `activity:${link.code}`,
              to: `activity:${a.code}`,
              relation: `DEPENDS_${link.type}`,
            });
          }
        }
        if (Array.isArray(a.predecessors)) {
          for (const pred of a.predecessors) {
            if (typeof pred === "string" && !covered.has(pred)) {
              edges.push({
                from: `activity:${pred}`,
                to: `activity:${a.code}`,
                relation: "PRECEDES",
              });
            }
          }
        }
      }

      if (isManager) {
        const budgets = (
          await db.query(
            `SELECT pbp.id, pbp.currency, pbp.revision, pbr.decision
             FROM project_budget_proposals pbp
             LEFT JOIN project_budget_reviews pbr ON (pbr.project_id,pbr.proposal_id)=(pbp.project_id,pbp.id)
             WHERE pbp.project_id=$1 ORDER BY pbp.revision DESC LIMIT 5`,
            [p],
          )
        ).rows;
        for (const b of budgets) {
          nodes.push({
            id: `budget:${b.id}`,
            kind: "budget",
            code: `${b.currency}-R${b.revision}`,
            label: `Budget R${b.revision} (${b.currency})`,
            status: b.decision ?? "submitted",
          });
          edges.push({
            from: `project:${p}`,
            to: `budget:${b.id}`,
            relation: "BUDGET_FOR",
          });
        }

        const wos = (
          await db.query(
            `SELECT w.id, w.reference, w.package_id, d.decision
             FROM work_orders w LEFT JOIN work_order_decisions d ON d.order_id=w.id
             WHERE w.project_id=$1`,
            [p],
          )
        ).rows;
        for (const w of wos) {
          nodes.push({
            id: `work_order:${w.id}`,
            kind: "work_order",
            code: w.reference,
            label: w.reference,
            status: w.decision ?? "draft",
          });
          edges.push({
            from: `work_order:${w.id}`,
            to: `package:${w.package_id}`,
            relation: "CONTRACTS_PACKAGE",
          });
        }
      }

      const issueRows = (
        await db.query(
          `SELECT id, code, title, status, location_id, package_id, wbs_node_id
           FROM project_issues WHERE project_id=$1`,
          [p],
        )
      ).rows;
      for (const i of issueRows) {
        nodes.push({
          id: `issue:${i.id}`,
          kind: "issue",
          code: i.code,
          label: i.title,
          status: i.status,
        });
        edges.push({
          from: `issue:${i.id}`,
          to: `location:${i.location_id}`,
          relation: "AFFECTS_LOCATION",
        });
        edges.push({
          from: `issue:${i.id}`,
          to: `package:${i.package_id}`,
          relation: "AFFECTS_PACKAGE",
        });
        if (i.wbs_node_id)
          edges.push({
            from: `issue:${i.id}`,
            to: `wbs:${i.wbs_node_id}`,
            relation: "AFFECTS_WBS",
          });
      }

      const docRows = (
        await db.query(
          `SELECT d.id, d.name FROM documents d WHERE d.project_id=$1 AND d.audience='project' AND ($2 OR ${fieldReadableDocument})`,
          [p, isManager],
        )
      ).rows;
      const visibleDocumentIds = new Set(docRows.map((d) => d.id));
      for (const d of docRows) {
        nodes.push({
          id: `document:${d.id}`,
          kind: "document",
          code: "DOC",
          label: d.name,
          status: "issued",
        });
        edges.push({
          from: `project:${p}`,
          to: `document:${d.id}`,
          relation: "CONTAINS_DOCUMENT",
        });
      }

      const siRows = (
        await db.query(
          `SELECT id, code, title, status, location_id, package_id, wbs_node_id, document_id
           FROM site_instructions WHERE project_id=$1 AND ($2 OR recipient_id=$3)`,
          [p, isManager, user.id],
        )
      ).rows;
      for (const si of siRows) {
        nodes.push({
          id: `site_instruction:${si.id}`,
          kind: "site_instruction",
          code: si.code,
          label: si.title,
          status: si.status,
        });
        edges.push({
          from: `site_instruction:${si.id}`,
          to: `package:${si.package_id}`,
          relation: "DIRECTS_PACKAGE",
        });
        if (visibleDocumentIds.has(si.document_id))
          edges.push({
            from: `site_instruction:${si.id}`,
            to: `document:${si.document_id}`,
            relation: "REFERENCES_DOCUMENT",
          });
        if (si.wbs_node_id)
          edges.push({
            from: `site_instruction:${si.id}`,
            to: `wbs:${si.wbs_node_id}`,
            relation: "DIRECTS_WBS",
          });
      }

      const byKind: Record<string, number> = {};
      for (const n of nodes) byKind[n.kind] = (byKind[n.kind] ?? 0) + 1;

      return {
        generatedAt: new Date().toISOString(),
        summary: { nodeCount: nodes.length, edgeCount: edges.length, byKind },
        nodes,
        edges,
      };
    });
  }

  @Post("wbs")
  async createWbs(
    @Req() req: IncomingMessage,
    @Param("p") p: string,
    @Body() raw: unknown,
  ) {
    const user = await identity(req);
    const v = wbsSchema.parse(raw);
    return transaction(async (db) => {
      await lockMembership(db, p);
      const ac = await projectAccess(db, p, user.id, true);
      const op = await qualityOperation(
        db,
        "wbs_nodes",
        p,
        user.id,
        v.operation,
        v,
      );
      if (op.existing) return op.existing;
      if (v.parentId) {
        const ok = await db.query(
          `SELECT 1 FROM wbs_nodes WHERE project_id=$1 AND id=$2`,
          [p, v.parentId],
        );
        if (!ok.rowCount)
          throw new BadRequestException("Parent WBS node unavailable.");
      }
      const row = (
        await db.query(
          `INSERT INTO wbs_nodes(project_id,parent_id,code,title,location_id,package_id,cost_code,sort_order,actor,operation,fingerprint)
           VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING id,code,title`,
          [
            p,
            v.parentId,
            v.code,
            v.title,
            v.locationId,
            v.packageId,
            v.costCode,
            v.sortOrder,
            user.id,
            v.operation,
            op.fingerprint,
          ],
        )
      ).rows[0];
      await audit(db, ac.company_id, p, user.id, "wbs.created", row.id, 1, {
        code: row.code,
      });
      return row;
    });
  }

  @Post("subtasks")
  async createSubtask(
    @Req() req: IncomingMessage,
    @Param("p") p: string,
    @Body() raw: unknown,
  ) {
    const user = await identity(req);
    const v = subtaskSchema.parse(raw);
    return transaction(async (db) => {
      await lockMembership(db, p);
      const ac = await projectAccess(db, p, user.id, false);
      const op = await qualityOperation(
        db,
        "task_subtasks",
        p,
        user.id,
        v.operation,
        v,
      );
      if (op.existing) return op.existing;
      const taskRow = (
        await db.query(
          `SELECT id, assignee FROM tasks WHERE project_id=$1 AND id=$2`,
          [p, v.taskId],
        )
      ).rows[0];
      if (!taskRow) throw new NotFoundException("Task unavailable.");
      if (ac.role !== "manager" && taskRow.assignee !== user.id) {
        throw new ForbiddenException(
          "Only managers or the assigned engineer can add subtasks.",
        );
      }
      const row = (
        await db.query(
          `INSERT INTO task_subtasks(project_id,task_id,title,assignee,due_on,sort_order,actor,operation,fingerprint)
           VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id,task_id,title,completed`,
          [
            p,
            v.taskId,
            v.title,
            v.assignee,
            v.dueOn,
            v.sortOrder,
            user.id,
            v.operation,
            op.fingerprint,
          ],
        )
      ).rows[0];
      await audit(db, ac.company_id, p, user.id, "subtask.created", row.id);
      return row;
    });
  }

  @Post("subtasks/:sid/toggle")
  async toggleSubtask(
    @Req() req: IncomingMessage,
    @Param("p") p: string,
    @Param("sid") sid: string,
    @Body() raw: unknown,
  ) {
    id.parse(sid);
    const user = await identity(req);
    const v = toggleSubtaskSchema.parse(raw);
    return transaction(async (db) => {
      await lockMembership(db, p);
      const ac = await projectAccess(db, p, user.id, false);
      const sub = (
        await db.query(
          `SELECT s.id, s.assignee, t.assignee AS task_assignee
           FROM task_subtasks s JOIN tasks t ON (t.project_id,t.id)=(s.project_id,s.task_id)
           WHERE s.project_id=$1 AND s.id=$2`,
          [p, sid],
        )
      ).rows[0];
      if (!sub) throw new NotFoundException("Subtask unavailable.");
      if (
        ac.role !== "manager" &&
        sub.assignee !== user.id &&
        sub.task_assignee !== user.id
      ) {
        throw new ForbiddenException("Unauthorized to update this subtask.");
      }
      const row = (
        await db.query(
          `UPDATE task_subtasks
           SET completed=$3, completed_by=CASE WHEN $3 THEN $4 ELSE NULL END, completed_at=CASE WHEN $3 THEN clock_timestamp() ELSE NULL END
           WHERE project_id=$1 AND id=$2 RETURNING id, completed`,
          [p, sid, v.completed, user.id],
        )
      ).rows[0];
      await audit(
        db,
        ac.company_id,
        p,
        user.id,
        v.completed ? "subtask.completed" : "subtask.reopened",
        sid,
      );
      return row;
    });
  }

  @Post("kanban")
  async moveKanban(
    @Req() req: IncomingMessage,
    @Param("p") p: string,
    @Body() raw: unknown,
  ) {
    const user = await identity(req);
    const v = kanbanSchema.parse(raw);
    return transaction(async (db) => {
      await lockMembership(db, p);
      const ac = await projectAccess(db, p, user.id, false);
      const op = await qualityOperation(
        db,
        "task_board_events",
        p,
        user.id,
        v.operation,
        v,
      );
      if (op.existing) return op.existing;
      const t = (
        await db.query(
          `SELECT id, assignee FROM tasks WHERE project_id=$1 AND id=$2 FOR UPDATE`,
          [p, v.taskId],
        )
      ).rows[0];
      if (!t) throw new NotFoundException("Task unavailable.");
      if (ac.role !== "manager") {
        if (t.assignee !== user.id) {
          throw new ForbiddenException("Only the assignee can move this card.");
        }
        if (v.toColumn === "done" || v.toColumn === "backlog") {
          throw new ForbiddenException(
            "Manager authorization required to move cards to done or backlog.",
          );
        }
      }
      const prev = (
        await db.query(
          `SELECT board_column FROM task_board_states WHERE project_id=$1 AND task_id=$2 FOR UPDATE`,
          [p, v.taskId],
        )
      ).rows[0];
      const fromColumn = prev?.board_column ?? "todo";
      await db.query(
        `INSERT INTO task_board_states(project_id,task_id,board_column,priority,wbs_node_id,actor,updated_at)
         VALUES($1,$2,$3,$4,$5,$6,clock_timestamp())
         ON CONFLICT(project_id,task_id) DO UPDATE
         SET board_column=excluded.board_column, priority=excluded.priority, wbs_node_id=excluded.wbs_node_id,
             actor=excluded.actor, updated_at=clock_timestamp()`,
        [p, v.taskId, v.toColumn, v.priority, v.wbsNodeId, user.id],
      );
      const ev = (
        await db.query(
          `INSERT INTO task_board_events(project_id,task_id,from_column,to_column,priority,wbs_node_id,reason,actor,operation,fingerprint)
           VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING id`,
          [
            p,
            v.taskId,
            fromColumn,
            v.toColumn,
            v.priority,
            v.wbsNodeId,
            v.reason,
            user.id,
            v.operation,
            op.fingerprint,
          ],
        )
      ).rows[0];
      await audit(db, ac.company_id, p, user.id, "kanban.moved", v.taskId, 1, {
        from: fromColumn,
        to: v.toColumn,
      });
      return { id: ev.id, taskId: v.taskId, boardColumn: v.toColumn };
    });
  }

  @Post("issues")
  async createIssue(
    @Req() req: IncomingMessage,
    @Param("p") p: string,
    @Body() raw: unknown,
  ) {
    const user = await identity(req);
    const v = issueSchema.parse(raw);
    return transaction(async (db) => {
      await lockMembership(db, p);
      const ac = await projectAccess(db, p, user.id, false);
      const op = await qualityOperation(
        db,
        "project_issues",
        p,
        user.id,
        v.operation,
        v,
      );
      if (op.existing) return op.existing;
      const nextNo = (
        await db.query(
          `SELECT COALESCE(MAX(number), 0) + 1 AS n FROM project_issues WHERE project_id=$1`,
          [p],
        )
      ).rows[0].n;
      const photo = v.photo ? await saveDrawing(p, v.photo) : null;
      const row = (
        await db.query(
          `INSERT INTO project_issues(project_id,number,code,title,description,category,severity,location_id,package_id,wbs_node_id,owner_id,due_on,photo_key,photo_hash,status,actor,operation,fingerprint)
           VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,'open',$15,$16,$17)
           RETURNING id,number,code,status`,
          [
            p,
            nextNo,
            v.code,
            v.title,
            v.description,
            v.category,
            v.severity,
            v.locationId,
            v.packageId,
            v.wbsNodeId,
            v.ownerId,
            v.dueOn,
            photo?.key ?? null,
            photo?.hash ?? null,
            user.id,
            v.operation,
            op.fingerprint,
          ],
        )
      ).rows[0];
      await db.query(
        `INSERT INTO project_issue_events(project_id,issue_id,action,note,next_owner_id,photo_key,photo_hash,actor,operation,fingerprint)
         VALUES($1,$2,'opened',$3,$4,$5,$6,$7,$8,$9)`,
        [
          p,
          row.id,
          v.description,
          v.ownerId,
          photo?.key ?? null,
          photo?.hash ?? null,
          user.id,
          v.operation,
          op.fingerprint,
        ],
      );
      if (v.ownerId) {
        await emitNotification(
          db,
          ac.company_id,
          p,
          v.ownerId,
          "issue",
          v.severity === "critical" ? "critical" : "warning",
          `Issue ${row.code}: ${v.title}`,
          v.description,
          "issue",
          row.id,
          `issue.opened:${row.id}`,
        );
      }
      await audit(db, ac.company_id, p, user.id, "issue.opened", row.id, 1, {
        code: row.code,
      });
      return row;
    });
  }

  @Post("issues/:iid/events")
  async issueEvent(
    @Req() req: IncomingMessage,
    @Param("p") p: string,
    @Param("iid") iid: string,
    @Body() raw: unknown,
  ) {
    id.parse(iid);
    const user = await identity(req);
    const v = issueEventSchema.parse(raw);
    return transaction(async (db) => {
      await lockMembership(db, p);
      const ac = await projectAccess(db, p, user.id, false);
      const op = await qualityOperation(
        db,
        "project_issue_events",
        p,
        user.id,
        v.operation,
        v,
      );
      if (op.existing) return op.existing;
      const issue = (
        await db.query(
          `SELECT * FROM project_issues WHERE project_id=$1 AND id=$2 FOR UPDATE`,
          [p, iid],
        )
      ).rows[0];
      if (!issue) throw new NotFoundException("Issue unavailable.");
      const isManager = ac.role === "manager";
      if (!isManager && issue.owner_id !== user.id && issue.actor !== user.id) {
        throw new ForbiddenException(
          "Only the owner or a manager can update this issue.",
        );
      }
      if (!isManager && ["assigned", "closed", "reopened"].includes(v.action)) {
        throw new ForbiddenException(
          "Manager authority required to assign, close, or reopen issues.",
        );
      }
      if (issue.status === "closed" && v.action !== "reopened") {
        throw new ConflictException("Reopen a closed issue before updating.");
      }
      const nextStatusMap: Record<typeof v.action, string> = {
        assigned: issue.status === "closed" ? "open" : issue.status,
        in_progress: "in_progress",
        resolved: "resolved",
        closed: "closed",
        reopened: "open",
      };
      const nextStatus = nextStatusMap[v.action];
      const nextOwner = v.nextOwnerId ?? issue.owner_id;
      const photo = v.photo ? await saveDrawing(p, v.photo) : null;
      await db.query(
        `UPDATE project_issues SET status=$3, owner_id=$4 WHERE project_id=$1 AND id=$2`,
        [p, iid, nextStatus, nextOwner],
      );
      const ev = (
        await db.query(
          `INSERT INTO project_issue_events(project_id,issue_id,action,note,next_owner_id,photo_key,photo_hash,actor,operation,fingerprint)
           VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING id`,
          [
            p,
            iid,
            v.action,
            v.note,
            nextOwner,
            photo?.key ?? null,
            photo?.hash ?? null,
            user.id,
            v.operation,
            op.fingerprint,
          ],
        )
      ).rows[0];
      await audit(db, ac.company_id, p, user.id, `issue.${v.action}`, iid);
      return { id: ev.id, issueId: iid, status: nextStatus };
    });
  }

  @Get("issues/:iid/photo")
  async issuePhoto(
    @Req() req: IncomingMessage,
    @Param("p") p: string,
    @Param("iid") iid: string,
  ) {
    id.parse(iid);
    const user = await identity(req);
    const key = await transaction(async (db) => {
      await projectAccess(db, p, user.id, false);
      const row = (
        await db.query(
          `SELECT photo_key FROM project_issues WHERE project_id=$1 AND id=$2`,
          [p, iid],
        )
      ).rows[0];
      if (!row?.photo_key) throw new NotFoundException("Photo unavailable.");
      return row.photo_key as string;
    });
    const bytes = await readPhoto(key);
    return new StreamableFile(bytes, { type: "application/octet-stream" });
  }

  @Get("site-instructions/:sid/events/:eid/photo")
  async instructionEventPhoto(
    @Req() req: IncomingMessage,
    @Param("p") p: string,
    @Param("sid") sid: string,
    @Param("eid") eid: string,
  ) {
    id.parse(sid);
    id.parse(eid);
    const user = await identity(req);
    const key = await transaction(async (db) => {
      const ac = await projectAccess(db, p, user.id, false);
      const row = (
        await db.query(
          `SELECT e.photo_key FROM site_instruction_events e JOIN site_instructions si ON (si.project_id,si.id)=(e.project_id,e.instruction_id)
           WHERE e.project_id=$1 AND e.instruction_id=$2 AND e.id=$3 AND ($4 OR si.recipient_id=$5)`,
          [p, sid, eid, ac.role === "manager", user.id],
        )
      ).rows[0];
      if (!row?.photo_key) throw new NotFoundException("Photo unavailable.");
      return row.photo_key as string;
    });
    const bytes = await readPhoto(key);
    return new StreamableFile(bytes, { type: "application/octet-stream" });
  }

  @Post("site-instructions")
  async createSiteInstruction(
    @Req() req: IncomingMessage,
    @Param("p") p: string,
    @Body() raw: unknown,
  ) {
    const user = await identity(req);
    const v = siteInstructionSchema.parse(raw);
    if (Boolean(v.documentId) !== Boolean(v.documentRevision)) {
      throw new BadRequestException(
        "Specify both document ID and revision when linking evidence.",
      );
    }
    return transaction(async (db) => {
      await lockMembership(db, p);
      const ac = await projectAccess(db, p, user.id, true);
      const op = await qualityOperation(
        db,
        "site_instructions",
        p,
        user.id,
        v.operation,
        v,
      );
      if (op.existing) return op.existing;
      if (v.documentId && v.documentRevision) {
        const docOk = await db.query(
          `SELECT 1 FROM document_revisions r JOIN documents d ON (d.project_id,d.id)=(r.project_id,r.document_id)
           JOIN members m ON m.project_id=r.project_id AND m.user_id=$4 AND m.revoked_at IS NULL
           WHERE r.project_id=$1 AND r.document_id=$2 AND r.revision=$3 AND (m.role='manager' OR ${fieldReadableDocument})`,
          [p, v.documentId, v.documentRevision, v.recipientId],
        );
        if (!docOk.rowCount) {
          throw new BadRequestException(
            "Select a document revision available to the instruction recipient.",
          );
        }
      }
      const nextNo = (
        await db.query(
          `SELECT COALESCE(MAX(number), 0) + 1 AS n FROM site_instructions WHERE project_id=$1`,
          [p],
        )
      ).rows[0].n;
      const row = (
        await db.query(
          `INSERT INTO site_instructions(project_id,number,code,title,body,issued_on,location_id,package_id,wbs_node_id,document_id,document_revision,recipient_id,status,actor,operation,fingerprint)
           VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,'issued',$13,$14,$15)
           RETURNING id,number,code,status`,
          [
            p,
            nextNo,
            v.code,
            v.title,
            v.body,
            v.issuedOn,
            v.locationId,
            v.packageId,
            v.wbsNodeId,
            v.documentId,
            v.documentRevision,
            v.recipientId,
            user.id,
            v.operation,
            op.fingerprint,
          ],
        )
      ).rows[0];
      await db.query(
        `INSERT INTO site_instruction_events(project_id,instruction_id,action,response_note,actor,operation,fingerprint)
         VALUES($1,$2,'issued',$3,$4,$5,$6)`,
        [p, row.id, v.body, user.id, v.operation, op.fingerprint],
      );
      await emitNotification(
        db,
        ac.company_id,
        p,
        v.recipientId,
        "site_instruction",
        "warning",
        `Site instruction ${row.code}: ${v.title}`,
        v.body,
        "site_instruction",
        row.id,
        `site_instruction.issued:${row.id}`,
      );
      await audit(
        db,
        ac.company_id,
        p,
        user.id,
        "site_instruction.issued",
        row.id,
        1,
        { code: row.code },
      );
      return row;
    });
  }

  @Post("site-instructions/:sid/events")
  async siteInstructionEvent(
    @Req() req: IncomingMessage,
    @Param("p") p: string,
    @Param("sid") sid: string,
    @Body() raw: unknown,
  ) {
    id.parse(sid);
    const user = await identity(req);
    const v = siteInstructionEventSchema.parse(raw);
    return transaction(async (db) => {
      await lockMembership(db, p);
      const ac = await projectAccess(db, p, user.id, false);
      const op = await qualityOperation(
        db,
        "site_instruction_events",
        p,
        user.id,
        v.operation,
        v,
      );
      if (op.existing) return op.existing;
      const si = (
        await db.query(
          `SELECT * FROM site_instructions WHERE project_id=$1 AND id=$2 FOR UPDATE`,
          [p, sid],
        )
      ).rows[0];
      if (!si) throw new NotFoundException("Site instruction unavailable.");
      const isManager = ac.role === "manager";
      if (!isManager && si.recipient_id !== user.id) {
        throw new ForbiddenException(
          "Only the recipient or a manager can respond.",
        );
      }
      if (!isManager && v.action === "cancelled") {
        throw new ForbiddenException(
          "Only a manager can cancel a site instruction.",
        );
      }
      if (si.status === "cancelled") {
        throw new ConflictException(
          "Cancelled site instructions cannot transition.",
        );
      }
      const photo = v.photo ? await saveDrawing(p, v.photo) : null;
      await db.query(
        `UPDATE site_instructions SET status=$3 WHERE project_id=$1 AND id=$2`,
        [p, sid, v.action],
      );
      const ev = (
        await db.query(
          `INSERT INTO site_instruction_events(project_id,instruction_id,action,response_note,photo_key,photo_hash,actor,operation,fingerprint)
           VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id`,
          [
            p,
            sid,
            v.action,
            v.responseNote,
            photo?.key ?? null,
            photo?.hash ?? null,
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
        `site_instruction.${v.action}`,
        sid,
      );
      return { id: ev.id, instructionId: sid, status: v.action };
    });
  }

  @Post("work-logs")
  async createWorkLog(
    @Req() req: IncomingMessage,
    @Param("p") p: string,
    @Body() raw: unknown,
  ) {
    const user = await identity(req);
    const v = workLogSchema.parse(raw);
    return transaction(async (db) => {
      await lockMembership(db, p);
      const ac = await projectAccess(db, p, user.id, false);
      const op = await qualityOperation(
        db,
        "daily_work_logs",
        p,
        user.id,
        v.operation,
        v,
      );
      if (op.existing) return op.existing;
      const row = (
        await db.query(
          `INSERT INTO daily_work_logs(project_id,log_date,shift,location_id,package_id,wbs_node_id,weather,crew_count,equipment_count,summary,hindrance_notes,report_id,actor,operation,fingerprint)
           VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15) RETURNING id,log_date::text`,
          [
            p,
            v.logDate,
            v.shift,
            v.locationId,
            v.packageId,
            v.wbsNodeId,
            v.weather,
            v.crewCount,
            v.equipmentCount,
            v.summary,
            v.hindranceNotes,
            v.reportId,
            user.id,
            v.operation,
            op.fingerprint,
          ],
        )
      ).rows[0];
      await audit(db, ac.company_id, p, user.id, "work_log.created", row.id);
      return row;
    });
  }

  @Post("comments")
  async createComment(
    @Req() req: IncomingMessage,
    @Param("p") p: string,
    @Body() raw: unknown,
  ) {
    const user = await identity(req);
    const v = commentSchema.parse(raw);
    return transaction(async (db) => {
      await lockMembership(db, p);
      const ac = await projectAccess(db, p, user.id, false);
      await assertEntityInProject(
        db,
        p,
        v.entityType,
        v.entityId,
        ac.role === "manager",
        user.id,
      );
      const op = await qualityOperation(
        db,
        "entity_comments",
        p,
        user.id,
        v.operation,
        v,
      );
      if (op.existing) return op.existing;

      const validMentions = v.mentionedUserIds.length
        ? (
            await db.query(
              `SELECT user_id FROM members WHERE project_id=$1 AND revoked_at IS NULL AND user_id = ANY($2::text[])`,
              [p, v.mentionedUserIds],
            )
          ).rows.map((r) => r.user_id as string)
        : [];
      const row = (
        await db.query(
          `INSERT INTO entity_comments(project_id,entity_type,entity_id,parent_comment_id,body,mentioned_user_ids,actor,operation,fingerprint)
           VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id,created_at::text`,
          [
            p,
            v.entityType,
            v.entityId,
            v.parentCommentId,
            v.body,
            validMentions,
            user.id,
            v.operation,
            op.fingerprint,
          ],
        )
      ).rows[0];
      for (const mId of validMentions) {
        if (mId === user.id) continue;
        await emitNotification(
          db,
          ac.company_id,
          p,
          mId,
          "mention",
          "info",
          `Mention on ${v.entityType}`,
          v.body.slice(0, 220),
          v.entityType,
          v.entityId,
          `mention:${row.id}:${mId}`,
        );
      }
      await audit(
        db,
        ac.company_id,
        p,
        user.id,
        "collaboration.commented",
        row.id,
        1,
        { entityType: v.entityType },
      );
      return row;
    });
  }
}
