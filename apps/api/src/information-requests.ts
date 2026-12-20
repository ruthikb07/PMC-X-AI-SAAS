import {
  Body,
  Controller,
  Get,
  NotFoundException,
  Param,
  Post,
  Req,
} from "@nestjs/common";
import type { IncomingMessage } from "node:http";
import type { PoolClient } from "pg";
import { id } from "../../../packages/contracts/input.ts";
import {
  informationRequest,
  informationRequestEvent,
} from "../../../packages/contracts/information-requests.ts";
import {
  audit,
  identity,
  lockMembership,
  projectAccess,
  transaction,
} from "./access.ts";
import { qualityOperation } from "./quality-operation.ts";
import { fieldReadableDocument } from "./document-visibility.ts";

const visible = "r.project_id=$1 AND ($3 OR $2 IN (r.actor,r.responsible))";

// Filing changes take the same membership lock. Validate access before
// returning a replay receipt as well as before opening a new revision.
async function requireAttachmentAccess(
  db: PoolClient,
  project: string,
  manager: boolean,
  document?: string,
) {
  if (!document || manager) return;
  const result = await db.query(
    `SELECT 1 FROM documents d WHERE d.project_id=$1 AND d.id=$2 AND ${fieldReadableDocument}`,
    [project, document],
  );
  if (!result.rowCount) throw new NotFoundException("Drawing unavailable.");
}

@Controller("v1/projects/:p/rfis")
export class InformationRequestsController {
  @Get() async register(@Req() req: IncomingMessage, @Param("p") p: string) {
    const user = await identity(req);
    return transaction(async (db) => {
      await db.query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ");
      const access = await projectAccess(db, p, user.id),
        scope = [p, user.id, access.role === "manager"];
      const records = (
        await db.query(
          `SELECT r.id,r.reference,r.subject,r.question,r.cost_impact,r.schedule_impact,
    d.id document_id,CASE WHEN d.id IS NOT NULL THEN r.document_revision END document_revision,d.name document_name,r.due_on::text,r.recorded_at,r.revision,r.status,
    l.name location,k.name work_package,r.actor requester_id,u.name requester,a.name respondent,original.name original_respondent,r.response_due::text original_due,
    r.status NOT IN ('answered','closed') AND r.responsible=$2 can_answer,
    r.status NOT IN ('answered','closed') AND $3 can_assign,
    r.status='answered' AND r.last_actor<>$2 AND ($3 OR r.actor=$2) can_review
    FROM information_request_register r JOIN locations l ON l.id=r.location_id JOIN packages k ON k.id=r.package_id
    JOIN "user" u ON u.id=r.actor JOIN "user" a ON a.id=r.responsible JOIN "user" original ON original.id=r.respondent
    LEFT JOIN documents d ON d.project_id=r.project_id AND d.id=r.document_id AND ($3 OR ${fieldReadableDocument}) WHERE ${visible} ORDER BY r.due_on,r.reference`,
          scope,
        )
      ).rows;
      const events = (
        await db.query(
          `SELECT e.request_id,e.revision,e.action,e.note,e.response_due::text,e.recorded_at,u.name author,
    a.name respondent,d.id document_id,CASE WHEN d.id IS NOT NULL THEN e.document_revision END document_revision,d.name document_name FROM information_request_events e
    JOIN information_request_register r ON r.id=e.request_id JOIN "user" u ON u.id=e.actor
    LEFT JOIN "user" a ON a.id=e.respondent LEFT JOIN documents d ON d.project_id=r.project_id AND d.id=e.document_id AND ($3 OR ${fieldReadableDocument}) WHERE ${visible} ORDER BY e.request_id,e.revision`,
          scope,
        )
      ).rows;
      const options = async (sql: string) => (await db.query(sql, [p])).rows;
      return {
        records,
        events,
        viewer: user.id,
        locations: await options(
          "SELECT id,name FROM locations WHERE project_id=$1 ORDER BY name,id",
        ),
        packages: await options(
          "SELECT id,name FROM packages WHERE project_id=$1 ORDER BY name,id",
        ),
        members: await options(
          'SELECT u.id,u.name FROM members m JOIN "user" u ON u.id=m.user_id WHERE m.project_id=$1 AND m.revoked_at IS NULL ORDER BY u.name,u.id',
        ),
        documents:
          await options(`SELECT d.id,d.name,max(r.revision) revision FROM documents d JOIN document_revisions r ON r.document_id=d.id
    WHERE d.project_id=$1 AND ${access.role === "manager" ? "d.audience='project'" : fieldReadableDocument} GROUP BY d.id ORDER BY d.name,d.id`),
      };
    });
  }
  @Post() async request(
    @Req() req: IncomingMessage,
    @Param("p") p: string,
    @Body() raw: unknown,
  ) {
    const user = await identity(req),
      v = informationRequest.parse(raw);
    return transaction(async (db) => {
      await lockMembership(db, p);
      const ac = await projectAccess(db, p, user.id);
      await requireAttachmentAccess(
        db,
        p,
        ac.role === "manager",
        v.source?.document,
      );
      const op = await qualityOperation(
        db,
        "information_requests",
        p,
        user.id,
        v.operation,
        v,
      );
      if (op.existing) return op.existing;
      const row = (
        await db.query(
          `INSERT INTO information_requests(project_id,actor,respondent,response_due,reference,subject,question,location_id,package_id,
    cost_impact,schedule_impact,document_id,document_revision,operation,fingerprint)
    VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15) RETURNING id`,
          [
            p,
            user.id,
            v.respondent,
            v.responseDue,
            v.reference,
            v.subject,
            v.question,
            v.location,
            v.package,
            v.costImpact,
            v.scheduleImpact,
            v.source?.document,
            v.source?.revision,
            v.operation,
            op.fingerprint,
          ],
        )
      ).rows[0];
      await audit(db, ac.company_id, p, user.id, "rfi.opened", row.id);
      return row;
    });
  }
  @Post(":rfi/events") async event(
    @Req() req: IncomingMessage,
    @Param("p") p: string,
    @Param("rfi") rfi: string,
    @Body() raw: unknown,
  ) {
    const user = await identity(req),
      v = informationRequestEvent.parse(raw);
    id.parse(rfi);
    return transaction(async (db) => {
      await lockMembership(db, p);
      const ac = await projectAccess(db, p, user.id);
      if (
        !(
          await db.query(
            `SELECT id FROM information_request_register r WHERE ${visible} AND r.id=$4`,
            [p, user.id, ac.role === "manager", rfi],
          )
        ).rowCount
      )
        throw new NotFoundException("RFI unavailable.");
      if (v.action === "answered")
        await requireAttachmentAccess(
          db,
          p,
          ac.role === "manager",
          v.evidence?.document,
        );
      const op = await qualityOperation(
        db,
        "information_request_events",
        p,
        user.id,
        v.operation,
        [rfi, v],
      );
      if (op.existing) return op.existing;
      const row = (
        await db.query(
          `INSERT INTO information_request_events(project_id,actor,request_id,revision,action,note,respondent,response_due,
    document_id,document_revision,operation,fingerprint) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) RETURNING id`,
          [
            p,
            user.id,
            rfi,
            v.expectedRevision + 1,
            v.action,
            v.action === "answered" ? v.answer : v.reason,
            v.action === "reassigned" ? v.respondent : null,
            v.action === "reassigned" ? v.responseDue : null,
            v.action === "answered" ? v.evidence?.document : null,
            v.action === "answered" ? v.evidence?.revision : null,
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
        "rfi." + v.action,
        rfi,
        v.expectedRevision + 1,
      );
      return row;
    });
  }
}
