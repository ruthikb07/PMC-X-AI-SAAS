import { hasCapability } from "../../../packages/contracts/roles.ts";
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
import { id } from "../../../packages/contracts/input.ts";
import {
  correctivePlan,
  correctiveEvent,
} from "../../../packages/contracts/corrective-actions.ts";
import { audit, identity, projectCapability, transaction } from "./access.ts";
import { qualityOperation } from "./quality-operation.ts";

@Controller("v1/projects/:p/corrective-actions")
export class CorrectiveActionsController {
  @Get() async read(@Req() req: IncomingMessage, @Param("p") p: string) {
    const user = await identity(req);
    return transaction(async (db) => {
      await db.query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ");
      const manager = hasCapability(
        (await projectCapability(db, p, user.id, "quality", true)).role,
        "quality",
      );
      const cases = manager
        ? (
            await db.query(
              `SELECT n.id,n.reference,f.finding FROM nonconformances n
    JOIN nonconformance_case_sources f ON f.case_id=n.id WHERE n.project_id=$1 ORDER BY n.reference,n.id`,
              [p],
            )
          ).rows
        : [];
      const members = manager
        ? (
            await db.query(
              'SELECT u.id,u.name FROM members m JOIN "user" u ON u.id=m.user_id WHERE m.project_id=$1 AND m.revoked_at IS NULL ORDER BY u.name,u.id',
              [p],
            )
          ).rows
        : [];
      const documents = (
        await db.query(
          "SELECT d.id,d.name,r.revision FROM documents d JOIN document_revisions r ON r.document_id=d.id WHERE d.project_id=$1 AND d.audience='project' ORDER BY d.name,r.revision DESC",
          [p],
        )
      ).rows;
      const plans = (
        await db.query(
          `SELECT a.id,a.reference,n.reference case_reference,f.finding,a.cause,a.remedy,a.criterion,
    o.name responsible_name,a.current_due::text,i.name initial_owner,a.due_on::text initial_due,u.name planner,
    a.responsible=$2 mine, ($3 AND a.status='implemented' AND a.last_actor<>$2) can_review,a.status,a.revision
    FROM corrective_action_register a JOIN nonconformances n ON n.id=a.case_id
    JOIN nonconformance_case_sources f ON f.case_id=n.id JOIN "user" o ON o.id=a.responsible
    JOIN "user" i ON i.id=a.assignee JOIN "user" u ON u.id=a.actor
    WHERE a.project_id=$1 AND ($3 OR a.responsible=$2) ORDER BY (a.status='effective'),a.current_due,a.reference`,
          [p, user.id, manager],
        )
      ).rows;
      const events = (
        await db.query(
          `SELECT e.plan_id,e.revision,e.action,e.reason,u.name author,e.recorded_at,
    o.name responsible_name,e.due_on::text,e.document_id,e.document_revision,d.name document_name
    FROM corrective_action_events e JOIN corrective_action_register a ON a.id=e.plan_id
    JOIN "user" u ON u.id=e.actor LEFT JOIN "user" o ON o.id=e.assignee LEFT JOIN documents d ON d.id=e.document_id
    WHERE a.project_id=$1 AND ($3 OR a.responsible=$2) ORDER BY e.plan_id,e.revision`,
          [p, user.id, manager],
        )
      ).rows;
      return { manager, cases, members, documents, plans, events };
    });
  }
  @Post() async create(
    @Req() req: IncomingMessage,
    @Param("p") p: string,
    @Body() raw: unknown,
  ) {
    const user = await identity(req),
      v = correctivePlan.parse(raw);
    return transaction(async (db) => {
      const ac = await projectCapability(db, p, user.id, "quality");
      const { existing, fingerprint } = await qualityOperation(
        db,
        "corrective_actions",
        p,
        user.id,
        v.operation,
        v,
      );
      if (existing) return existing;
      const plan = (
        await db.query(
          `INSERT INTO corrective_actions(project_id,case_id,reference,cause,remedy,criterion,assignee,due_on,actor,operation,fingerprint)
   VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING id`,
          [
            p,
            v.case,
            v.reference,
            v.cause,
            v.remedy,
            v.criterion,
            v.assignee,
            v.due,
            user.id,
            v.operation,
            fingerprint,
          ],
        )
      ).rows[0];
      await audit(
        db,
        ac.company_id,
        p,
        user.id,
        "corrective_action.planned",
        plan.id,
      );
      return plan;
    });
  }
  @Post(":plan/events") async update(
    @Req() req: IncomingMessage,
    @Param("p") p: string,
    @Param("plan") plan: string,
    @Body() raw: unknown,
  ) {
    const user = await identity(req),
      v = correctiveEvent.parse(raw);
    id.parse(plan);
    return transaction(async (db) => {
      const ac = await projectCapability(
        db,
        p,
        user.id,
        "quality",
        v.action === "implemented",
      );
      await db.query(
        "SELECT id FROM corrective_actions WHERE project_id=$1 AND id=$2 FOR UPDATE",
        [p, plan],
      );
      const current = (
        await db.query(
          "SELECT revision,status,responsible,last_actor FROM corrective_action_register WHERE project_id=$1 AND id=$2",
          [p, plan],
        )
      ).rows[0];
      if (
        !current ||
        (!hasCapability(ac.role, "quality") && current.responsible !== user.id)
      )
        throw new NotFoundException();
      const { existing, fingerprint } = await qualityOperation(
        db,
        "corrective_action_events",
        p,
        user.id,
        v.operation,
        [plan, v],
      );
      if (existing) return existing;
      const review = v.action === "returned" || v.action === "effective";
      if (
        current.revision !== v.expectedRevision ||
        current.status === "effective" ||
        (current.status === "implemented") !== review
      )
        throw new ConflictException(
          "The action changed. Refresh before recording the next decision.",
        );
      if (v.action === "implemented" && current.responsible !== user.id)
        throw new ForbiddenException(
          "Only the action owner can record implementation.",
        );
      if (review && current.last_actor === user.id)
        throw new ForbiddenException(
          "A different manager must review effectiveness.",
        );
      const row = (
        await db.query(
          `INSERT INTO corrective_action_events(project_id,plan_id,revision,action,reason,assignee,due_on,document_id,document_revision,actor,operation,fingerprint)
    VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) RETURNING id`,
          [
            p,
            plan,
            current.revision + 1,
            v.action,
            v.reason,
            v.action === "assigned" ? v.assignee : null,
            v.action === "assigned" ? v.due : null,
            "document" in v ? v.document : null,
            "documentRevision" in v ? v.documentRevision : null,
            user.id,
            v.operation,
            fingerprint,
          ],
        )
      ).rows[0];
      await audit(
        db,
        ac.company_id,
        p,
        user.id,
        "corrective_action." + v.action,
        plan,
        current.revision + 1,
      );
      return row;
    });
  }
}
