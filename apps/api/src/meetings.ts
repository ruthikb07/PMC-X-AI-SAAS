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
import { id } from "../../../packages/contracts/input.ts";
import {
  issueMeeting,
  followMeetingAction,
  type MeetingRegister,
} from "../../../packages/contracts/meetings.ts";
import {
  identity,
  projectAccess,
  transaction,
  lockMembership,
  audit,
} from "./access.ts";
import { qualityOperation } from "./quality-operation.ts";

@Controller("v1/projects/:p/meetings")
export class MeetingsController {
  @Get() async read(
    @Req() req: IncomingMessage,
    @Param("p") p: string,
  ): Promise<MeetingRegister> {
    const u = await identity(req);
    return transaction(async (db) => {
      await db.query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ");
      const ac = await projectAccess(db, p, u.id),
        manager = ac.role === "manager";
      const rows = async (sql: string) => (await db.query(sql, [p])).rows;
      return {
        viewer: u.id,
        manager,
        members: manager
          ? await rows(
              'SELECT u.id,u.name FROM members m JOIN "user" u ON u.id=m.user_id WHERE m.project_id=$1 AND m.revoked_at IS NULL ORDER BY u.name,u.id',
            )
          : [],
        meetings: await rows(
          "SELECT id,reference,title,held_on::text,minutes,decisions,issued_at,issuer FROM meeting_minutes WHERE project_id=$1 ORDER BY held_on DESC,issued_at DESC,id",
        ),
        attendees: await rows(
          "SELECT meeting_id,member_id,name FROM meeting_attendees WHERE project_id=$1 ORDER BY meeting_id,name,member_id",
        ),
        actions: await rows(
          "SELECT id,meeting_id,position,description,original_owner,original_name,original_due::text,owner,owner_name,due::text,revision,closed FROM meeting_action_register WHERE project_id=$1 ORDER BY meeting_id,position",
        ),
        events: await rows(
          "SELECT action_id,revision,kind,actor_name,note,recorded_at,owner_name,due::text FROM meeting_action_events WHERE project_id=$1 ORDER BY action_id,revision",
        ),
      };
    });
  }
  @Post() async issue(
    @Req() req: IncomingMessage,
    @Param("p") p: string,
    @Body() raw: unknown,
  ) {
    const u = await identity(req),
      v = issueMeeting.parse(raw);
    return transaction(async (db) => {
      await lockMembership(db, p);
      const ac = await projectAccess(db, p, u.id, true),
        op = await qualityOperation(
          db,
          "meeting_minutes",
          p,
          u.id,
          v.operation,
          v,
        );
      if (op.existing) return op.existing;
      const meeting = (
        await db.query(
          "INSERT INTO meeting_minutes(project_id,actor,reference,title,held_on,minutes,decisions,attendee_count,action_count,operation,fingerprint) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING id",
          [
            p,
            u.id,
            v.reference,
            v.title,
            v.heldOn,
            v.minutes,
            v.decisions,
            v.attendees.length,
            v.actions.length,
            v.operation,
            op.fingerprint,
          ],
        )
      ).rows[0];
      await db.query(
        "INSERT INTO meeting_attendees(project_id,meeting_id,member_id) SELECT $1,$2,person FROM unnest($3::text[]) person",
        [p, meeting.id, v.attendees],
      );
      for (const [index, a] of v.actions.entries())
        await db.query(
          "INSERT INTO meeting_actions(project_id,meeting_id,position,description,original_owner,original_due) VALUES($1,$2,$3,$4,$5,$6)",
          [p, meeting.id, index + 1, a.description, a.owner, a.due],
        );
      await audit(db, ac.company_id, p, u.id, "meeting.issued", meeting.id);
      return meeting;
    });
  }
  @Post("actions/:action/events") async follow(
    @Req() req: IncomingMessage,
    @Param("p") p: string,
    @Param("action") action: string,
    @Body() raw: unknown,
  ) {
    const u = await identity(req),
      v = followMeetingAction.parse(raw);
    id.parse(action);
    return transaction(async (db) => {
      await lockMembership(db, p);
      const ac = await projectAccess(
        db,
        p,
        u.id,
        v.kind === "reassign" || v.kind === "reopen",
      );
      if (
        !(
          await db.query(
            "SELECT id FROM meeting_actions WHERE project_id=$1 AND id=$2 FOR UPDATE",
            [p, action],
          )
        ).rowCount
      )
        throw new NotFoundException("Action unavailable.");
      const op = await qualityOperation(
        db,
        "meeting_action_events",
        p,
        u.id,
        v.operation,
        [action, v],
      );
      if (op.existing) return op.existing;
      const row = (
        await db.query(
          "INSERT INTO meeting_action_events(project_id,action_id,actor,revision,kind,note,owner,due,operation,fingerprint) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING id",
          [
            p,
            action,
            u.id,
            v.expectedRevision + 1,
            v.kind,
            v.note,
            v.kind === "reassign" ? v.owner : null,
            v.kind === "reassign" ? v.due : null,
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
        "meeting.action." + v.kind,
        action,
        v.expectedRevision + 1,
      );
      return row;
    });
  }
}
