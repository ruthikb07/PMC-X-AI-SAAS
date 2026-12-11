import { hasCapability } from "../../../packages/contracts/roles.ts";
import {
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
import { id } from "../../../packages/contracts/input.ts";
import {
  snagList,
  snagItem,
  snagEvent,
  snagClosure,
} from "../../../packages/contracts/snag-lists.ts";
import { identity, projectCapability, transaction, audit } from "./access.ts";
import { qualityOperation } from "./quality-operation.ts";
import { readPhoto, saveDrawing } from "./storage.ts";

async function lockWalkdown(db: PoolClient, project: string, list: string) {
  const result = await db.query(
    "SELECT id FROM snag_lists WHERE project_id=$1 AND id=$2 FOR UPDATE",
    [project, list],
  );
  if (!result.rowCount) throw new NotFoundException("Walkdown unavailable.");
}

@Controller("v1/projects/:p/snag-lists")
export class SnagListsController {
  @Get() async register(@Req() req: IncomingMessage, @Param("p") p: string) {
    const user = await identity(req);
    return transaction(async (db) => {
      await db.query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ");
      const manager = hasCapability(
          (await projectCapability(db, p, user.id, "quality", true)).role,
          "quality",
        ),
        scope = [p, user.id, manager];
      const options = async (sql: string) =>
        manager ? (await db.query(sql, [p])).rows : [];
      const locations = await options(
        "SELECT id,name FROM locations WHERE project_id=$1 ORDER BY name,id",
      );
      const packages = await options(
        "SELECT id,name FROM packages WHERE project_id=$1 ORDER BY name,id",
      );
      const members = await options(
        'SELECT u.id,u.name FROM members m JOIN "user" u ON u.id=m.user_id WHERE m.project_id=$1 AND m.revoked_at IS NULL ORDER BY u.name,u.id',
      );
      const defects = await options(
        "SELECT id,title,location_id,package_id,observed_on::text FROM field_defects WHERE project_id=$1 ORDER BY observed_on DESC,title,id",
      );
      const documents = (
        await db.query(
          "SELECT d.id,d.name,r.revision FROM documents d JOIN document_revisions r ON r.document_id=d.id WHERE d.project_id=$1 AND d.audience='project' ORDER BY d.name,r.revision DESC",
          [p],
        )
      ).rows;
      const lists = (
        await db.query(
          `SELECT l.id,l.reference,l.location_id,z.name location,l.package_id,k.name work_package,l.walked_on::text,
    u.name author,v.name closed_by,c.recorded_at closed_at,c.reason close_reason FROM snag_lists l JOIN locations z ON z.id=l.location_id
    JOIN packages k ON k.id=l.package_id JOIN "user" u ON u.id=l.actor LEFT JOIN snag_closures c ON c.list_id=l.id LEFT JOIN "user" v ON v.id=c.actor
    WHERE l.project_id=$1 AND ($3 OR EXISTS(SELECT 1 FROM snag_item_register i WHERE i.list_id=l.id AND i.responsible=$2))
    ORDER BY (c.id IS NOT NULL),l.walked_on DESC,l.reference`,
          scope,
        )
      ).rows;
      const items = (
        await db.query(
          `SELECT i.id,i.list_id,d.id defect_id,d.title,d.severity,d.description,d.observed_on::text,d.photo_hash,i.instruction,
    o.name initial_owner,i.due_on::text initial_due,u.name owner,i.current_due::text due,i.status,i.revision,i.responsible=$2 mine,
    ($3 AND i.status='repaired' AND i.last_actor<>$2) can_review FROM snag_item_register i JOIN field_defects d ON d.id=i.defect_id
    JOIN "user" o ON o.id=i.assignee JOIN "user" u ON u.id=i.responsible WHERE i.project_id=$1 AND ($3 OR i.responsible=$2)
    ORDER BY i.current_due,d.title,i.id`,
          scope,
        )
      ).rows;
      const events = (
        await db.query(
          `SELECT e.item_id,e.revision,e.action,e.reason,e.recorded_at,u.name author,o.name owner,e.due_on::text due,
    e.document_id,e.document_revision,e.photo_hash,d.name document_name FROM snag_item_events e JOIN snag_item_register i ON i.id=e.item_id
    JOIN "user" u ON u.id=e.actor LEFT JOIN "user" o ON o.id=e.assignee LEFT JOIN documents d ON d.id=e.document_id
    WHERE i.project_id=$1 AND ($3 OR i.responsible=$2) ORDER BY e.item_id,e.revision`,
          scope,
        )
      ).rows;
      return {
        manager,
        locations,
        packages,
        members,
        defects,
        documents,
        lists,
        items,
        events,
      };
    });
  }
  @Post() async create(
    @Req() req: IncomingMessage,
    @Param("p") p: string,
    @Body() raw: unknown,
  ) {
    const u = await identity(req),
      v = snagList.parse(raw);
    return transaction(async (db) => {
      const ac = await projectCapability(db, p, u.id, "quality");
      const op = await qualityOperation(
        db,
        "snag_lists",
        p,
        u.id,
        v.operation,
        v,
      );
      if (op.existing) return op.existing;
      const row = (
        await db.query(
          `INSERT INTO snag_lists(project_id,reference,location_id,package_id,walked_on,offset_minutes,actor,operation,fingerprint)
   VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id`,
          [
            p,
            v.reference,
            v.location,
            v.package,
            v.day,
            v.offsetMinutes,
            u.id,
            v.operation,
            op.fingerprint,
          ],
        )
      ).rows[0];
      await audit(db, ac.company_id, p, u.id, "snag_list.opened", row.id);
      return row;
    });
  }
  @Post(":list/items") async attach(
    @Req() req: IncomingMessage,
    @Param("p") p: string,
    @Param("list") list: string,
    @Body() raw: unknown,
  ) {
    const u = await identity(req),
      v = snagItem.parse(raw);
    id.parse(list);
    return transaction(async (db) => {
      const ac = await projectCapability(db, p, u.id, "quality");
      await lockWalkdown(db, p, list);
      const op = await qualityOperation(
        db,
        "snag_items",
        p,
        u.id,
        v.operation,
        [list, v],
      );
      if (op.existing) return op.existing;
      const row = (
        await db.query(
          `INSERT INTO snag_items(project_id,list_id,defect_id,assignee,due_on,instruction,actor,operation,fingerprint)
   VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id`,
          [
            p,
            list,
            v.defect,
            v.assignee,
            v.due,
            v.instruction,
            u.id,
            v.operation,
            op.fingerprint,
          ],
        )
      ).rows[0];
      await audit(db, ac.company_id, p, u.id, "snag_item.added", row.id, 1, {
        list,
      });
      return row;
    });
  }
  @Post("items/:item/events") async event(
    @Req() req: IncomingMessage,
    @Param("p") p: string,
    @Param("item") item: string,
    @Body() raw: unknown,
  ) {
    const u = await identity(req),
      v = snagEvent.parse(raw);
    id.parse(item);
    return transaction(async (db) => {
      const ac = await projectCapability(
        db,
        p,
        u.id,
        "quality",
        v.action === "repaired",
      );
      const locked = await db.query(
        "SELECT l.id FROM snag_lists l JOIN snag_items i ON i.list_id=l.id WHERE i.project_id=$1 AND i.id=$2 FOR UPDATE OF l",
        [p, item],
      );
      if (!locked.rowCount) throw new NotFoundException();
      const s = (
        await db.query(
          "SELECT responsible,last_actor,status,revision FROM snag_item_register WHERE project_id=$1 AND id=$2",
          [p, item],
        )
      ).rows[0];
      if (!hasCapability(ac.role, "quality") && s.responsible !== u.id)
        throw new NotFoundException();
      const op = await qualityOperation(
        db,
        "snag_item_events",
        p,
        u.id,
        v.operation,
        [item, v],
      );
      if (op.existing) return op.existing;
      if (
        s.revision !== v.expectedRevision ||
        s.status === "verified" ||
        (s.status === "repaired") !==
          ["verified", "returned"].includes(v.action)
      )
        throw new ConflictException(
          "Refresh the item before recording its next decision.",
        );
      if (v.action === "repaired" && u.id !== s.responsible)
        throw new ForbiddenException(
          "Only the assigned owner can record this repair.",
        );
      if (s.status === "repaired" && u.id === s.last_actor)
        throw new ForbiddenException(
          "A different manager must inspect the repair.",
        );
      const file = "photo" in v ? await saveDrawing(p, v.photo) : null;
      const row = (
        await db.query(
          `INSERT INTO snag_item_events(project_id,item_id,revision,action,reason,assignee,due_on,document_id,document_revision,actor,operation,fingerprint,photo_key,photo_hash)
    VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14) RETURNING id`,
          [
            p,
            item,
            s.revision + 1,
            v.action,
            v.reason,
            v.action === "assigned" ? v.assignee : null,
            v.action === "assigned" ? v.due : null,
            "document" in v ? v.document : null,
            "documentRevision" in v ? v.documentRevision : null,
            u.id,
            v.operation,
            op.fingerprint,
            file?.key,
            file?.hash,
          ],
        )
      ).rows[0];
      await audit(
        db,
        ac.company_id,
        p,
        u.id,
        "snag_item." + v.action,
        item,
        s.revision + 1,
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
    const u = await identity(req),
      v = snagClosure.parse(raw);
    id.parse(list);
    return transaction(async (db) => {
      const ac = await projectCapability(db, p, u.id, "quality");
      await lockWalkdown(db, p, list);
      const op = await qualityOperation(
        db,
        "snag_closures",
        p,
        u.id,
        v.operation,
        [list, v],
      );
      if (op.existing) return op.existing;
      const row = (
        await db.query(
          "INSERT INTO snag_closures(project_id,list_id,item_count,reason,actor,operation,fingerprint) VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING id",
          [p, list, v.itemCount, v.reason, u.id, v.operation, op.fingerprint],
        )
      ).rows[0];
      await audit(db, ac.company_id, p, u.id, "snag_list.closed", list);
      return row;
    });
  }
  @Get(["items/:item/photo", "items/:item/events/:revision/photo"])
  @Header("Cache-Control", "private, no-store")
  async original(
    @Req() req: IncomingMessage,
    @Param("p") p: string,
    @Param("item") item: string,
    @Param("revision") revision?: string,
  ) {
    const u = await identity(req);
    id.parse(item);
    if (
      revision !== undefined &&
      (!/^[1-9][0-9]{0,9}$/.test(revision) || Number(revision) > 2147483647)
    )
      throw new NotFoundException();
    const key = await transaction(async (db) => {
      const ac = await projectCapability(db, p, u.id, "quality", true);
      const row = (
        await db.query(
          `SELECT CASE WHEN $5::integer IS NULL THEN d.photo_key ELSE e.photo_key END photo_key FROM snag_item_register i
           JOIN field_defects d ON d.id=i.defect_id LEFT JOIN snag_item_events e ON e.item_id=i.id AND e.revision=$5
           WHERE i.project_id=$1 AND i.id=$2 AND ($3 OR i.responsible=$4)`,
          [p, item, hasCapability(ac.role, "quality"), u.id, revision ?? null],
        )
      ).rows[0];
      if (!row?.photo_key) throw new NotFoundException();
      return row.photo_key as string;
    });
    return new StreamableFile(await readPhoto(key), {
      type: key.endsWith(".png") ? "image/png" : "image/jpeg",
    });
  }
}
