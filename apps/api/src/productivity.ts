import { Controller, Get, Param, Query, Req } from "@nestjs/common";
import type { IncomingMessage } from "node:http";
import { identity, projectAccess, transaction } from "./access.ts";
import { update } from "./schedule-network.ts";

@Controller("v1/projects/:p/productivity")
export class ProductivityController {
  @Get() async day(
    @Req() req: IncomingMessage,
    @Param("p") p: string,
    @Query("day") raw: string,
  ) {
    const user = await identity(req);
    const day = update.shape.earliestStart.parse(raw);
    return transaction(async (db) => {
      await db.query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ");
      await projectAccess(db, p, user.id, true);
      const args = [p, day];
      const tasks = await db.query(
        "SELECT task_id,name,unit,quantity,minutes,rate,unattributed_minutes FROM workforce_productivity WHERE project_id=$1 AND work_date=$2 ORDER BY name,task_id",
        args,
      );
      const labor = await db.query(
        "SELECT task_id,worker,worker_revision,name,crew,revision,minutes,allocation,allocation_revision,activity,activity_revision,reason FROM productivity_labor_sources WHERE project_id=$1 AND work_date=$2 ORDER BY worker",
        args,
      );
      const reports = await db.query(
        `SELECT r.task_id,r.id,r.quantity,r.notes,r.corrects,u.name author,v.name reviewer
         FROM effective_field_reports r JOIN "user" u ON u.id=r.actor JOIN "user" v ON v.id=r.reviewer
         WHERE r.project_id=$1 AND r.work_date=$2 ORDER BY r.reviewed_at,r.id`,
        args,
      );
      return {
        day,
        tasks: tasks.rows,
        labor: labor.rows,
        reports: reports.rows,
      };
    });
  }
}
