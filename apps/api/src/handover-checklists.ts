import { Body, Controller, Get, Param, Post, Req } from "@nestjs/common";
import type { IncomingMessage } from "node:http";
import { z } from "zod";
import { identity, transaction, projectAccess, audit } from "./access.ts";
import { qualityOperation } from "./quality-operation.ts";

const reason = z.string().trim().min(1).max(2000);
const create = z.strictObject({
  operation: z.uuid(),
  reference: z.string().trim().min(1).max(80),
  title: z.string().trim().min(1).max(160),
  due: z.iso.date(),
  package: z.uuid(),
  items: z.array(z.string().trim().min(1).max(240)).min(1).max(40),
});
const action = {
  operation: z.uuid(),
  item: z.int().min(1).max(40),
  expectedRevision: z.int().min(0).max(2147483646),
  reason,
};
const event = z.union([
  z.strictObject({
    ...action,
    action: z.literal("submitted"),
    document: z.uuid(),
    documentRevision: z.int().positive(),
  }),
  z.strictObject({
    ...action,
    action: z.enum(["returned", "verified", "reopened"]),
  }),
]);
const close = z.strictObject({ operation: z.uuid(), reason });
@Controller("v1/projects/:p/handover-checklists")
export class HandoverChecklistsController {
  @Get() async register(@Req() req: IncomingMessage, @Param("p") p: string) {
    const user = await identity(req);
    return transaction(async (db) => {
      await db.query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ");
      const access = await projectAccess(db, p, user.id);
      const lists = (
        await db.query(
          `SELECT l.id,l.reference,l.title,l.due_on::text,l.items,k.name AS package,u.name AS issuer,l.issued_at,
        c.reason AS closure_reason,c.recorded_at AS closed_at,reviewer.name AS closed_by FROM handover_checklists l
        JOIN packages k ON k.id=l.package_id JOIN "user" u ON u.id=l.actor LEFT JOIN handover_checklist_closures c ON c.checklist_id=l.id
        LEFT JOIN "user" reviewer ON reviewer.id=c.actor WHERE l.project_id=$1 ORDER BY l.due_on,l.reference`,
          [p],
        )
      ).rows;
      const events = (
        await db.query(
          `SELECT e.checklist_id,e.item_number,e.revision,e.action,e.reason,e.actor,u.name AS author,e.recorded_at,
        e.document_id,e.document_revision,d.name AS document_name,
        EXISTS(SELECT 1 FROM document_revisions r WHERE r.document_id=e.document_id AND r.revision>e.document_revision) AS superseded
        FROM handover_check_events e JOIN "user" u ON u.id=e.actor LEFT JOIN documents d ON d.id=e.document_id
        WHERE e.project_id=$1 ORDER BY e.checklist_id,e.item_number,e.revision DESC`,
          [p],
        )
      ).rows;
      const documents = (
        await db.query(
          `SELECT d.id,d.name,max(r.revision) AS revision FROM documents d JOIN document_revisions r ON r.document_id=d.id
        WHERE d.project_id=$1 AND d.audience='project' GROUP BY d.id ORDER BY d.name,d.id`,
          [p],
        )
      ).rows;
      return {
        manager: access.role === "manager",
        viewer: user.id,
        lists,
        events,
        documents,
      };
    });
  }
  @Post() async issue(
    @Req() req: IncomingMessage,
    @Param("p") p: string,
    @Body() raw: unknown,
  ) {
    const user = await identity(req),
      v = create.parse(raw);
    return transaction(async (db) => {
      const access = await projectAccess(db, p, user.id, true);
      const op = await qualityOperation(
        db,
        "handover_checklists",
        p,
        user.id,
        v.operation,
        v,
      );
      if (op.existing) return op.existing;
      const row = (
        await db.query(
          `INSERT INTO handover_checklists(project_id,reference,package_id,title,due_on,items,actor,operation,fingerprint)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id`,
          [
            p,
            v.reference,
            v.package,
            v.title,
            v.due,
            v.items,
            user.id,
            v.operation,
            op.fingerprint,
          ],
        )
      ).rows[0];
      await audit(
        db,
        access.company_id,
        p,
        user.id,
        "handover.checklist.issued",
        row.id,
      );
      return row;
    });
  }
  @Post(":list/items") async record(
    @Req() req: IncomingMessage,
    @Param("p") p: string,
    @Param("list") list: string,
    @Body() raw: unknown,
  ) {
    const user = await identity(req),
      v = event.parse(raw);
    z.uuid().parse(list);
    return transaction(async (db) => {
      const access = await projectAccess(
        db,
        p,
        user.id,
        v.action !== "submitted",
      );
      const op = await qualityOperation(
        db,
        "handover_check_events",
        p,
        user.id,
        v.operation,
        [list, v],
      );
      if (op.existing) return op.existing;
      const rev = v.expectedRevision + 1;
      const row = (
        await db.query(
          `INSERT INTO handover_check_events(project_id,checklist_id,item_number,revision,action,reason,document_id,
        document_revision,actor,operation,fingerprint) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING id`,
          [
            p,
            list,
            v.item,
            rev,
            v.action,
            v.reason,
            v.action === "submitted" ? v.document : null,
            v.action === "submitted" ? v.documentRevision : null,
            user.id,
            v.operation,
            op.fingerprint,
          ],
        )
      ).rows[0];
      await audit(
        db,
        access.company_id,
        p,
        user.id,
        "handover.check." + v.action,
        row.id,
        rev,
        { checklist: list, item: String(v.item) },
      );
      return row;
    });
  }
  @Post(":list/close") async close(
    @Req() req: IncomingMessage,
    @Param("p") p: string,
    @Param("list") list: string,
    @Body() raw: unknown,
  ) {
    const user = await identity(req),
      v = close.parse(raw);
    z.uuid().parse(list);
    return transaction(async (db) => {
      const access = await projectAccess(db, p, user.id, true);
      const op = await qualityOperation(
        db,
        "handover_checklist_closures",
        p,
        user.id,
        v.operation,
        [list, v],
      );
      if (op.existing) return op.existing;
      const row = (
        await db.query(
          `INSERT INTO handover_checklist_closures(project_id,checklist_id,reason,actor,operation,fingerprint)
        VALUES($1,$2,$3,$4,$5,$6) RETURNING id`,
          [p, list, v.reason, user.id, v.operation, op.fingerprint],
        )
      ).rows[0];
      await audit(
        db,
        access.company_id,
        p,
        user.id,
        "handover.checklist.closed",
        list,
      );
      return row;
    });
  }
}
