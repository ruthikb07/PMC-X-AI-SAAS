import {
  Body,
  Controller,
  Get,
  Header,
  NotFoundException,
  Param,
  Post,
  Query,
  Req,
} from "@nestjs/common";
import type { IncomingMessage } from "node:http";
import { z } from "zod";
import { identity, projectAccess, transaction } from "./access.ts";
const sequence = z
  .string()
  .regex(/^[1-9][0-9]{0,18}$/)
  .refine((s) => BigInt(s) <= 9223372036854775807n);
const list = z.strictObject({
  before: sequence.optional(),
  unread: z.enum(["true", "false"]).default("false"),
  includeOverdue: z.enum(["true", "false"]).default("false"),
  limit: z.coerce.number().int().min(1).max(100).default(30),
});
@Controller("v1/projects/:p/workflow-inbox")
export class WorkflowInboxController {
  @Get()
  @Header("Cache-Control", "private, no-store")
  async list(
    @Req() req: IncomingMessage,
    @Param("p") p: string,
    @Query() raw: unknown,
  ) {
    const user = await identity(req),
      query = list.parse(raw);
    return transaction(async (db) => {
      await projectAccess(db, p, user.id, true);
      const items = (
        await db.query(
          `SELECT n.id,n.candidate_id,c.name,c.audience,c.attempt,n.step,n.event,n.delivered_at,n.due_at,r.read_at,
    (n.event='assigned' AND v.next_reviewer=n.recipient AND v.reviewed_steps+1=n.step AND NOT EXISTS(
      SELECT 1 FROM document_candidates later WHERE later.project_id=c.project_id AND later.name=c.name AND later.audience=c.audience AND later.attempt>c.attempt)) IS TRUE AS actionable
    FROM document_review_notifications n JOIN document_candidates c ON c.id=n.candidate_id
    JOIN document_review_progress v ON v.id=c.id LEFT JOIN document_review_receipts r ON r.notification_id=n.id
    WHERE n.project_id=$1 AND n.recipient=$2 AND ($3::bigint IS NULL OR n.id<$3) AND (NOT $4 OR r.read_at IS NULL)
    AND ($6 OR n.event<>'overdue') ORDER BY n.id DESC LIMIT $5`,
          [
            p,
            user.id,
            query.before ?? null,
            query.unread === "true",
            query.limit + 1,
            query.includeOverdue === "true",
          ],
        )
      ).rows;
      const more = items.length > query.limit;
      if (more) items.pop();
      return { items, next: more ? items.at(-1)?.id : null };
    });
  }
  @Post(":n/read")
  async read(
    @Req() req: IncomingMessage,
    @Param("p") p: string,
    @Param("n") n: string,
    @Body() body: unknown,
  ) {
    const user = await identity(req);
    sequence.parse(n);
    z.strictObject({}).parse(body);
    return transaction(async (db) => {
      await projectAccess(db, p, user.id, true);
      await db.query(
        `INSERT INTO document_review_receipts(project_id,recipient,notification_id)
    SELECT project_id,recipient,id FROM document_review_notifications WHERE project_id=$1 AND recipient=$2 AND id=$3 ON CONFLICT DO NOTHING`,
        [p, user.id, n],
      );
      const receipt = (
        await db.query(
          "SELECT notification_id,read_at FROM document_review_receipts WHERE project_id=$1 AND recipient=$2 AND notification_id=$3",
          [p, user.id, n],
        )
      ).rows[0];
      if (!receipt) throw new NotFoundException("Notification unavailable.");
      return receipt;
    });
  }
}
