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
import { createHash } from "node:crypto";
import type { IncomingMessage } from "node:http";
import type { PoolClient } from "pg";
import { id } from "../../../packages/contracts/input.ts";
import {
  caseEvent,
  openCase,
} from "../../../packages/contracts/nonconformances.ts";
import { audit, identity, projectAccess, transaction } from "./access.ts";

async function operation(
  db: PoolClient,
  table: "nonconformances" | "nonconformance_events",
  p: string,
  user: string,
  key: string,
  body: unknown,
) {
  await db.query("SELECT pg_advisory_xact_lock(hashtextextended($1,46))", [
    p + user + key,
  ]);
  const fingerprint = createHash("sha256")
    .update(JSON.stringify(body))
    .digest("hex");
  const old = (
    await db.query(
      "SELECT id,fingerprint FROM " +
        table +
        " WHERE project_id=$1 AND actor=$2 AND operation=$3",
      [p, user, key],
    )
  ).rows[0];
  if (old && old.fingerprint !== fingerprint)
    throw new ConflictException("This retry changed its original content.");
  return { existing: old ? { id: old.id } : null, fingerprint };
}

@Controller("v1/projects/:p/nonconformances")
export class NonconformancesController {
  @Get() async register(@Req() req: IncomingMessage, @Param("p") p: string) {
    const user = await identity(req);
    return transaction(async (db) => {
      await db.query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ");
      const ac = await projectAccess(db, p, user.id),
        manager = ac.role === "manager";
      const sources = manager
        ? (
            await db.query(
              `SELECT f.kind,f.source_id,f.item,f.label,f.finding,f.observed_on::text FROM nonconformance_sources f
   WHERE f.project_id=$1 AND NOT EXISTS(SELECT 1 FROM nonconformance_case_sources n WHERE
   (n.project_id,n.kind,n.source_id,n.item)=(f.project_id,f.kind,f.source_id,f.item)) ORDER BY f.observed_on DESC,f.label,f.source_id,f.item`,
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
      const records = (
        await db.query(
          `SELECT n.id,n.reference,n.description,n.revision,n.status,n.current_due::text,u.name responsible_name,n.responsible=$2 mine,
   n.status='submitted' AND n.last_actor<>$2 AND $3 can_review,o.name author,initial.name initial_responsible,n.due_on::text initial_due,
   f.kind,f.source_id,f.label,f.item,f.finding,f.observed_on::text,
   CASE WHEN f.kind='inspection' AND ($3 OR f.observer=$2) THEN '/inspections/'||f.source_id||'/photo'
        WHEN f.kind='defect' THEN '/defects/'||f.source_id||'/photo'
        WHEN f.kind='laboratory' THEN '/documents/'||r.document_id||'/'||r.document_revision END source_path
   FROM nonconformance_register n JOIN nonconformance_case_sources f ON f.case_id=n.id LEFT JOIN material_lab_results r ON r.id=n.lab_result_id
   JOIN "user" u ON u.id=n.responsible JOIN "user" o ON o.id=n.actor JOIN "user" initial ON initial.id=n.assignee
   WHERE n.project_id=$1 AND ($3 OR n.responsible=$2) ORDER BY (n.status='closed'),n.current_due,n.reference`,
          [p, user.id, manager],
        )
      ).rows;
      const events = (
        await db.query(
          `SELECT e.case_id,e.revision,e.action,e.reason,e.recorded_at,u.name author,a.name responsible_name,e.due_on::text,
   e.document_id,e.document_revision,d.name document_name FROM nonconformance_events e JOIN nonconformance_register n ON n.id=e.case_id
   JOIN "user" u ON u.id=e.actor LEFT JOIN "user" a ON a.id=e.assignee LEFT JOIN documents d ON d.id=e.document_id
   WHERE n.project_id=$1 AND ($3 OR n.responsible=$2) ORDER BY n.id,e.revision`,
          [p, user.id, manager],
        )
      ).rows;
      return { manager, sources, members, documents, records, events };
    });
  }
  @Post() async open(
    @Req() req: IncomingMessage,
    @Param("p") p: string,
    @Body() raw: unknown,
  ) {
    const user = await identity(req),
      v = openCase.parse(raw);
    return transaction(async (db) => {
      const ac = await projectAccess(db, p, user.id, true);
      const { existing, fingerprint } = await operation(
        db,
        "nonconformances",
        p,
        user.id,
        v.operation,
        v,
      );
      if (existing) return existing;
      const inspected = v.source.kind === "inspection" ? v.source : null;
      const row = (
        await db.query(
          "INSERT INTO nonconformances(project_id,reference,inspection_id,item,lab_result_id,description,assignee,due_on,actor,operation,fingerprint,defect_id) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) RETURNING id",
          [
            p,
            v.reference,
            inspected?.id,
            inspected?.item,
            v.source.kind === "laboratory" ? v.source.id : null,
            v.description,
            v.assignee,
            v.due,
            user.id,
            v.operation,
            fingerprint,
            v.source.kind === "defect" ? v.source.id : null,
          ],
        )
      ).rows[0];
      await audit(
        db,
        ac.company_id,
        p,
        user.id,
        "nonconformance.opened",
        row.id,
      );
      return row;
    });
  }
  @Post(":n/events") async transition(
    @Req() req: IncomingMessage,
    @Param("p") p: string,
    @Param("n") n: string,
    @Body() raw: unknown,
  ) {
    const user = await identity(req),
      v = caseEvent.parse(raw);
    id.parse(n);
    return transaction(async (db) => {
      const ac = await projectAccess(db, p, user.id, v.action !== "submitted");
      if (
        !(
          await db.query(
            "SELECT id FROM nonconformances WHERE project_id=$1 AND id=$2 FOR UPDATE",
            [p, n],
          )
        ).rowCount
      )
        throw new NotFoundException();
      const c = (
        await db.query(
          "SELECT responsible,revision,status,last_actor FROM nonconformance_register WHERE project_id=$1 AND id=$2",
          [p, n],
        )
      ).rows[0];
      if (ac.role !== "manager" && c.responsible !== user.id)
        throw new NotFoundException();
      const { existing, fingerprint } = await operation(
        db,
        "nonconformance_events",
        p,
        user.id,
        v.operation,
        [n, v],
      );
      if (existing) return existing;
      if (
        v.expectedRevision !== c.revision ||
        c.status === "closed" ||
        (c.status === "submitted") !==
          (v.action === "closed" || v.action === "returned")
      )
        throw new ConflictException(
          "The case changed. Refresh before recording a disposition.",
        );
      if (v.action === "submitted" && c.responsible !== user.id)
        throw new ForbiddenException(
          "Only the responsible person can submit the disposition.",
        );
      if (
        (v.action === "closed" || v.action === "returned") &&
        c.last_actor === user.id
      )
        throw new ForbiddenException(
          "A different manager must review the submitted evidence.",
        );
      const assignment = v.action === "assigned" ? v : null,
        submission = v.action === "submitted" ? v : null;
      const row = (
        await db.query(
          "INSERT INTO nonconformance_events(project_id,case_id,revision,action,reason,assignee,due_on,document_id,document_revision,actor,operation,fingerprint) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) RETURNING id",
          [
            p,
            n,
            c.revision + 1,
            v.action,
            v.reason,
            assignment?.assignee,
            assignment?.due,
            submission?.document,
            submission?.documentRevision,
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
        "nonconformance." + v.action,
        n,
        c.revision + 1,
      );
      return row;
    });
  }
}
