import { hasCapability } from "../../../packages/contracts/roles.ts";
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
  permitAuthority,
  permitRequest,
  permitDecision,
} from "../../../packages/contracts/work-permits.ts";
import {
  audit,
  identity,
  lockMembership,
  projectCapability,
  transaction,
} from "./access.ts";
import { qualityOperation } from "./quality-operation.ts";
import {
  checkFilingAccess,
  fieldReadableDocument,
} from "./document-visibility.ts";

const visible = `w.project_id=$1 AND ($3 OR $2 IN (w.actor,w.holder,w.issuer)
 OR EXISTS(SELECT 1 FROM current_permit_issuers a WHERE a.project_id=w.project_id AND a.member_id=$2 AND a.permit_type=w.permit_type))`;

async function record(
  req: IncomingMessage,
  p: string,
  write: (
    db: PoolClient,
    actor: string,
    company: string,
    quality: boolean,
    manager: boolean,
  ) => Promise<unknown>,
) {
  const user = await identity(req);
  return transaction(async (db) => {
    await lockMembership(db, p);
    const access = await projectCapability(db, p, user.id, "quality", true);
    return write(
      db,
      user.id,
      access.company_id,
      hasCapability(access.role, "quality"),
      access.role === "manager",
    );
  });
}

@Controller("v1/projects/:p/work-permits")
export class WorkPermitsController {
  @Get() async register(@Req() req: IncomingMessage, @Param("p") p: string) {
    const user = await identity(req);
    return transaction(async (db) => {
      await db.query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ");
      const access = await projectCapability(db, p, user.id, "quality", true),
        scope = [
          p,
          user.id,
          hasCapability(access.role, "quality"),
          access.role === "manager",
        ];
      const options = async (sql: string) => (await db.query(sql, [p])).rows;
      const permits = (
        await db.query(
          `SELECT w.id,w.reference,w.permit_type,w.work,w.hazards,w.controls,w.valid_from,w.valid_until,
    w.status,w.revision,d.id document_id,CASE WHEN d.id IS NOT NULL THEN w.document_revision END document_revision,d.name document_name,l.name location,k.name work_package,
    requester.name requester,holder.name holder,issuer.name issuer,permit_actions(w,$2) actions
    FROM work_permit_register w JOIN "user" requester ON requester.id=w.actor JOIN "user" holder ON holder.id=w.holder
    LEFT JOIN "user" issuer ON issuer.id=w.issuer JOIN locations l ON l.id=w.location_id JOIN packages k ON k.id=w.package_id
    LEFT JOIN documents d ON d.id=w.document_id AND ($4 OR ${fieldReadableDocument}) WHERE ${visible} ORDER BY w.recorded_at DESC,w.id`,
          scope,
        )
      ).rows;
      const decisions = (
        await db.query(
          `SELECT e.permit_id,e.revision,e.action,e.finding,e.recorded_at,u.name author,
    d.id document_id,CASE WHEN d.id IS NOT NULL THEN e.document_revision END document_revision,d.name document_name,a.revision appointment_revision FROM permit_decisions e
    JOIN work_permit_register w ON w.id=e.permit_id JOIN "user" u ON u.id=e.actor LEFT JOIN documents d ON d.id=e.document_id AND ($4 OR ${fieldReadableDocument})
    LEFT JOIN permit_appointments a ON a.id=e.appointment_id WHERE ${visible} ORDER BY e.permit_id,e.revision`,
          scope,
        )
      ).rows;
      const appointments =
        await options(`SELECT a.member_id,u.name member,a.permit_type,a.revision,(c.id IS NOT NULL) active,
    a.reason,a.recorded_at FROM latest_permit_appointments a JOIN "user" u ON u.id=a.member_id
    LEFT JOIN current_permit_issuers c ON c.id=a.id WHERE a.project_id=$1 ORDER BY a.permit_type,u.name`);
      return {
        asOf: (await db.query("SELECT transaction_timestamp() AS checked"))
          .rows[0].checked,
        owner: access.owner_id === user.id,
        permits,
        decisions,
        appointments,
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
  @Post("appointments") appoint(
    @Req() req: IncomingMessage,
    @Param("p") p: string,
    @Body() raw: unknown,
  ) {
    const v = permitAuthority.parse(raw);
    return record(req, p, async (db, actor, company) => {
      const op = await qualityOperation(
        db,
        "permit_appointments",
        p,
        actor,
        v.operation,
        v,
      );
      if (op.existing) return op.existing;
      const row = (
        await db.query(
          `INSERT INTO permit_appointments(project_id,actor,member_id,permit_type,revision,active,reason,operation,fingerprint)
    VALUES($1,$2,$3,lower($4),$5,$6,$7,$8,$9) RETURNING id`,
          [
            p,
            actor,
            v.member,
            v.permitType,
            v.expectedRevision + 1,
            v.active,
            v.reason,
            v.operation,
            op.fingerprint,
          ],
        )
      ).rows[0];
      await audit(
        db,
        company,
        p,
        actor,
        v.active ? "permit_issuer.appointed" : "permit_issuer.revoked",
        row.id,
        v.expectedRevision + 1,
      );
      return row;
    });
  }
  @Post() request(
    @Req() req: IncomingMessage,
    @Param("p") p: string,
    @Body() raw: unknown,
  ) {
    const v = permitRequest.parse(raw);
    return record(req, p, async (db, actor, company, _quality, manager) => {
      await checkFilingAccess(db, p, manager, [v.document]);
      const op = await qualityOperation(
        db,
        "work_permits",
        p,
        actor,
        v.operation,
        v,
      );
      if (op.existing) return op.existing;
      const row = (
        await db.query(
          `INSERT INTO work_permits(project_id,actor,reference,permit_type,location_id,package_id,holder,work,hazards,controls,
    valid_from,valid_until,document_id,document_revision,operation,fingerprint) VALUES($1,$2,$3,lower($4),$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16) RETURNING id`,
          [
            p,
            actor,
            v.reference,
            v.permitType,
            v.location,
            v.package,
            v.holder,
            v.work,
            v.hazards,
            v.controls,
            v.validFrom,
            v.validUntil,
            v.document,
            v.documentRevision,
            v.operation,
            op.fingerprint,
          ],
        )
      ).rows[0];
      await audit(db, company, p, actor, "permit.requested", row.id);
      return row;
    });
  }
  @Post(":permit/decisions") decide(
    @Req() req: IncomingMessage,
    @Param("p") p: string,
    @Param("permit") permit: string,
    @Body() raw: unknown,
  ) {
    const v = permitDecision.parse(raw);
    id.parse(permit);
    return record(req, p, async (db, actor, company, quality, manager) => {
      const scoped = await db.query(
        `SELECT w.id FROM work_permit_register w WHERE ${visible} AND w.id=$4`,
        [p, actor, quality, permit],
      );
      if (!scoped.rowCount) throw new NotFoundException("Permit unavailable.");
      if (v.action === "issued")
        await checkFilingAccess(db, p, manager, [v.document]);
      const op = await qualityOperation(
        db,
        "permit_decisions",
        p,
        actor,
        v.operation,
        [permit, v],
      );
      if (op.existing) return op.existing;
      const row = (
        await db.query(
          `INSERT INTO permit_decisions(project_id,permit_id,revision,action,finding,actor,document_id,document_revision,operation,fingerprint)
    VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING id`,
          [
            p,
            permit,
            v.expectedRevision + 1,
            v.action,
            v.finding,
            actor,
            v.action === "issued" ? v.document : null,
            v.action === "issued" ? v.documentRevision : null,
            v.operation,
            op.fingerprint,
          ],
        )
      ).rows[0];
      await audit(
        db,
        company,
        p,
        actor,
        "permit." + v.action,
        permit,
        v.expectedRevision + 1,
      );
      return row;
    });
  }
}
