import {
  Body,
  Controller,
  Get,
  Post,
  Param,
  Req,
  StreamableFile,
  Header,
  ConflictException,
  NotFoundException,
  ForbiddenException,
} from "@nestjs/common";
import type { IncomingMessage } from "node:http";
import { createHash, randomBytes } from "node:crypto";
import { drizzle } from "drizzle-orm/node-postgres";
import {
  calculateNetwork,
  calendarDayVariance,
} from "../../../packages/contracts/critical-path.ts";
import { sql } from "drizzle-orm";
import { insertTask } from "./transfer.ts";
import { pool } from "./config.ts";
import {
  identity,
  projectAccess,
  audit,
  transaction,
  lockMembership,
} from "./access.ts";
import * as input from "../../../packages/contracts/input.ts";
import { readPhoto, saveDrawing } from "./storage.ts";
const digest = (s: string) => createHash("sha256").update(s).digest("hex");

@Controller("v1")
export class PilotController {
  @Get("health") async health() {
    await pool.query("SELECT 1");
    return { status: "ready" };
  }
  @Get("workspace") async workspace(@Req() req: IncomingMessage) {
    const u = await identity(req);
    const db = drizzle(pool);
    const companies = await db.execute(
      sql`SELECT id,name FROM companies WHERE owner_id=${u.id} ORDER BY name,id`,
    );
    const projects = await db.execute(
      sql`SELECT p.id,p.name,m.role,c.name AS company FROM projects p JOIN companies c ON c.id=p.company_id JOIN members m ON m.project_id=p.id WHERE m.user_id=${u.id} AND m.revoked_at IS NULL ORDER BY p.name,p.id`,
    );
    return {
      user: { id: u.id, name: u.name, email: u.email },
      companies: companies.rows,
      projects: projects.rows,
    };
  }
  @Post("companies") async company(
    @Req() req: IncomingMessage,
    @Body() body: unknown,
  ) {
    const u = await identity(req),
      { name } = input.named.parse(body);
    return transaction(async (db) => {
      const row = (
        await db.query(
          "INSERT INTO companies(name,owner_id) VALUES($1,$2) RETURNING id,name",
          [name, u.id],
        )
      ).rows[0];
      await audit(db, row.id, null, u.id, "company.created", row.id);
      return row;
    });
  }
  @Post("companies/:c/projects") async project(
    @Req() req: IncomingMessage,
    @Param("c") company: string,
    @Body() body: unknown,
  ) {
    const u = await identity(req),
      { name } = input.named.parse(body);
    input.id.parse(company);
    return transaction(async (db) => {
      if (
        !(
          await db.query(
            "SELECT 1 FROM companies WHERE id=$1 AND owner_id=$2",
            [company, u.id],
          )
        ).rowCount
      )
        throw new NotFoundException();
      const row = (
        await db.query(
          "INSERT INTO projects(company_id,name) VALUES($1,$2) RETURNING id,name",
          [company, name],
        )
      ).rows[0];
      await db.query("INSERT INTO members VALUES($1,$2,'manager')", [
        row.id,
        u.id,
      ]);
      await audit(db, company, row.id, u.id, "project.created", row.id);
      return row;
    });
  }
  @Post("projects/:p/invitations") async invitation(
    @Req() req: IncomingMessage,
    @Param("p") p: string,
    @Body() b: unknown,
  ) {
    const u = await identity(req),
      { email, role } = input.invite.parse(b);
    return transaction(async (db) => {
      await lockMembership(db, p);
      const ac = await projectAccess(db, p, u.id, true),
        code = randomBytes(32).toString("base64url");
      if (role === "manager" && ac.owner_id !== u.id)
        throw new ForbiddenException(
          "Only the company owner may appoint project managers.",
        );
      const { id } = (
        await db.query(
          "INSERT INTO invitations(digest,project_id,email,role,issuer) VALUES($1,$2,$3,$4,$5) RETURNING id",
          [digest(code), p, email, role, u.id],
        )
      ).rows[0];
      await audit(db, ac.company_id, p, u.id, role + ".invited", id);
      return { code, id };
    });
  }
  @Post("projects/:p/invitations/:id/cancel") async cancelInvitation(
    @Req() req: IncomingMessage,
    @Param("p") p: string,
    @Param("id") value: string,
  ) {
    const u = await identity(req),
      id = input.id.parse(value);
    return transaction(async (db) => {
      await lockMembership(db, p);
      const ac = await projectAccess(db, p, u.id, true);
      const invitation = await db.query(
        "UPDATE invitations SET cancelled_at=now() WHERE project_id=$1 AND id=$2 AND redeemed_at IS NULL AND cancelled_at IS NULL AND expires_at>now() AND (role='engineer' OR $3) RETURNING id",
        [p, id, ac.owner_id === u.id],
      );
      if (!invitation.rowCount)
        throw new NotFoundException("Pending invitation unavailable.");
      await audit(db, ac.company_id, p, u.id, "invitation.cancelled", id);
      return { id };
    });
  }
  @Post("join") async join(@Req() req: IncomingMessage, @Body() b: unknown) {
    const u = await identity(req),
      { code } = input.redeem.parse(b);
    return transaction(async (db) => {
      const key = digest(code);
      const pending = (
        await db.query(
          "SELECT project_id FROM invitations WHERE digest=$1 AND email=$2",
          [key, u.email.toLowerCase()],
        )
      ).rows[0];
      if (!pending) throw new NotFoundException("Invitation unavailable.");
      await lockMembership(db, pending.project_id);
      const i = (
        await db.query(
          "UPDATE invitations SET redeemed_at=now() WHERE digest=$1 AND email=$2 AND redeemed_at IS NULL AND cancelled_at IS NULL AND expires_at>now() RETURNING project_id,role,id",
          [key, u.email.toLowerCase()],
        )
      ).rows[0];
      if (!i) throw new NotFoundException("Invitation unavailable.");
      await db.query(
        "INSERT INTO members(project_id,user_id,role) VALUES($1,$2,$3) ON CONFLICT(project_id,user_id) DO UPDATE SET revoked_at=NULL,role=CASE WHEN members.revoked_at IS NULL AND members.role='manager' THEN 'manager' ELSE excluded.role END",
        [i.project_id, u.id, i.role],
      );
      const ac = await projectAccess(db, i.project_id, u.id);
      await audit(
        db,
        ac.company_id,
        i.project_id,
        u.id,
        "invitation.accepted",
        i.id,
        1,
        { role: ac.role },
      );
      return { id: i.project_id };
    });
  }
  @Post("projects/:p/dimensions/:kind") async dimension(
    @Req() req: IncomingMessage,
    @Param("p") p: string,
    @Param("kind") kind: string,
    @Body() b: unknown,
  ) {
    const u = await identity(req),
      { name } = input.named.parse(b);
    if (kind !== "locations" && kind !== "packages")
      throw new NotFoundException();
    return transaction(async (db) => {
      const ac = await projectAccess(db, p, u.id, true);
      const row = (
        await db.query(
          "INSERT INTO " +
            kind +
            "(project_id,name) VALUES($1,$2) RETURNING id,name",
          [p, name],
        )
      ).rows[0];
      await audit(db, ac.company_id, p, u.id, kind + ".created", row.id);
      return row;
    });
  }
  @Post("projects/:p/tasks") async task(
    @Req() req: IncomingMessage,
    @Param("p") p: string,
    @Body() b: unknown,
  ) {
    const u = await identity(req),
      v = input.task.parse(b);
    return transaction(async (db) => {
      const ac = await projectAccess(db, p, u.id, true);
      return insertTask(db, p, u.id, ac.company_id, v);
    });
  }
  @Post("projects/:p/reports") async submit(
    @Req() req: IncomingMessage,
    @Param("p") p: string,
    @Body() b: unknown,
  ) {
    const u = await identity(req),
      v = input.report.parse(b),
      fingerprint = digest(JSON.stringify(v));
    return transaction(async (db) => {
      const ac = await projectAccess(db, p, u.id);
      if (
        !(
          await db.query(
            "SELECT 1 FROM tasks WHERE id=$1 AND project_id=$2 AND assignee=$3",
            [v.task_id, p, u.id],
          )
        ).rowCount
      )
        throw new ForbiddenException("Assigned engineer required.");
      await db.query("SELECT pg_advisory_xact_lock(hashtextextended($1,0))", [
        u.id + v.operation,
      ]);
      const old = (
        await db.query(
          "SELECT id,fingerprint FROM reports WHERE actor=$1 AND operation=$2",
          [u.id, v.operation],
        )
      ).rows[0];
      if (old) {
        if (old.fingerprint !== fingerprint)
          throw new ConflictException(
            "This submission ID already has different content.",
          );
        return { id: old.id };
      }
      if (v.corrects) {
        const previous = await db.query(
          "SELECT r.id FROM reports r JOIN reviews v ON v.report_id=r.id LEFT JOIN replacements x ON x.previous_id=r.id WHERE r.id=$1 AND r.project_id=$2 AND r.task_id=$3 AND r.actor=$4 AND x.previous_id IS NULL",
          [v.corrects, p, v.task_id, u.id],
        );
        if (!previous.rowCount)
          throw new ConflictException(
            "Select a reviewed, current report for this task.",
          );
      }
      const photo = await saveDrawing(p, v.photo);
      const row = (
        await db.query(
          "INSERT INTO reports(project_id,task_id,actor,work_date,quantity,notes,photo_key,photo_hash,operation,fingerprint,corrects) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING id",
          [
            p,
            v.task_id,
            u.id,
            v.work_date,
            v.quantity,
            v.notes,
            photo.key,
            photo.hash,
            v.operation,
            fingerprint,
            v.corrects ?? null,
          ],
        )
      ).rows[0];
      await audit(db, ac.company_id, p, u.id, "report.submitted", row.id);
      return row;
    });
  }
  @Post("projects/:p/reports/:r/review") async review(
    @Req() req: IncomingMessage,
    @Param("p") p: string,
    @Param("r") r: string,
    @Body() b: unknown,
  ) {
    const u = await identity(req),
      v = input.review.parse(b);
    input.id.parse(r);
    return transaction(async (db) => {
      const ac = await projectAccess(db, p, u.id, true);
      // Serialize field corrections with the commercial decisions that rely on them.
      await db.query("SELECT pg_advisory_xact_lock(hashtextextended($1,5))", [
        p,
      ]);
      if (
        !(
          await db.query(
            "SELECT id FROM reports WHERE id=$1 AND project_id=$2 FOR UPDATE",
            [r, p],
          )
        ).rowCount
      )
        throw new NotFoundException();
      const old = (
        await db.query(
          "SELECT actor,decision,reason FROM reviews WHERE report_id=$1",
          [r],
        )
      ).rows[0];
      if (old) {
        if (
          old.actor === u.id &&
          old.decision === v.decision &&
          old.reason === v.reason
        )
          return { id: r };
        throw new ConflictException(
          "Another review has already been recorded.",
        );
      }
      if (v.decision === "approved") {
        const { corrects } = (
          await db.query("SELECT corrects FROM reports WHERE id=$1", [r])
        ).rows[0];
        if (corrects) {
          const link = await db.query(
            "INSERT INTO replacements(project_id,previous_id,next_id) VALUES($1,$2,$3) ON CONFLICT DO NOTHING",
            [p, corrects, r],
          );
          if (!link.rowCount)
            throw new ConflictException(
              "A newer correction already replaced the original.",
            );
        }
      }
      await db.query(
        "INSERT INTO reviews(report_id,project_id,actor,decision,reason) VALUES($1,$2,$3,$4,$5)",
        [r, p, u.id, v.decision, v.reason],
      );
      await audit(db, ac.company_id, p, u.id, "report." + v.decision, r, 2);
      return { id: r };
    });
  }
  @Get("projects/:p/reports/:r/photo")
  @Header("Cache-Control", "private, no-store")
  async photo(
    @Req() req: IncomingMessage,
    @Param("p") p: string,
    @Param("r") r: string,
  ) {
    const u = await identity(req);
    input.id.parse(r);
    const key = await transaction(async (db) => {
      const ac = await projectAccess(db, p, u.id);
      const row = (
        await db.query(
          "SELECT photo_key FROM reports WHERE project_id=$1 AND id=$2 AND (actor=$3 OR $4='manager')",
          [p, r, u.id, ac.role],
        )
      ).rows[0];
      if (!row) throw new NotFoundException();
      return row.photo_key;
    });
    return new StreamableFile(await readPhoto(key), {
      type: key.endsWith(".png") ? "image/png" : "image/jpeg",
    });
  }
  @Get("projects/:p/portfolio")
  @Header("Cache-Control", "private, no-store")
  async portfolio(@Req() req: IncomingMessage, @Param("p") project: string) {
    const user = await identity(req);
    return transaction(async (db) => {
      const access = await projectAccess(db, project, user.id, true);
      const records = (
        await db.query(
          `WITH visible AS MATERIALIZED (
          SELECT p.id,p.name FROM projects p JOIN members m ON m.project_id=p.id
          WHERE p.company_id=$1 AND m.user_id=$2 AND m.role='manager' AND m.revoked_at IS NULL
        ), approved AS (
          SELECT r.project_id,r.task_id,sum(r.quantity) AS quantity
          FROM effective_field_reports r JOIN visible v ON v.id=r.project_id GROUP BY r.project_id,r.task_id
        ), due_work AS (
          SELECT t.project_id,count(*)::int AS overdue FROM tasks t JOIN visible v ON v.id=t.project_id
          LEFT JOIN approved a ON a.task_id=t.id AND a.project_id=t.project_id
          WHERE t.due<CURRENT_DATE AND coalesce(a.quantity,0)<t.planned GROUP BY t.project_id
        ), reports_waiting AS (
          SELECT r.project_id,count(*)::int AS pending FROM reports r JOIN visible v ON v.id=r.project_id
          WHERE NOT EXISTS(SELECT 1 FROM reviews d WHERE d.report_id=r.id)
          AND NOT EXISTS(SELECT 1 FROM replacements x WHERE x.previous_id=r.id) GROUP BY r.project_id
        ), low_stock AS (
          SELECT s.project_id,count(*)::int AS shortages FROM warehouse_reorder_status s
          JOIN visible v ON v.id=s.project_id WHERE s.alert GROUP BY s.project_id
        ), activities AS MATERIALIZED (
          SELECT a.project_id,a.code,a.earliest_start,a.duration,a.predecessors,a.calendar_code,a.calendar_revision
          FROM current_activities a JOIN visible v ON v.id=a.project_id
        ), networks AS (
          SELECT project_id,jsonb_agg(to_jsonb(a)-'project_id' ORDER BY code) AS activities
          FROM activities a GROUP BY project_id
        ), calendars AS (
          SELECT c.project_id,jsonb_agg(jsonb_build_object('code',c.code,'revision',c.revision,
            'working_days',c.working_days,'exceptions',c.exceptions)) AS calendars
          FROM project_calendars c JOIN (SELECT DISTINCT project_id,calendar_code,calendar_revision FROM activities) a
            ON (c.project_id,c.code,c.revision)=(a.project_id,a.calendar_code,a.calendar_revision)
          GROUP BY c.project_id
        ), baselines AS (
          SELECT DISTINCT ON (b.project_id) b.project_id,b.version,b.finish::text AS finish
          FROM schedule_baselines b JOIN visible v ON v.id=b.project_id
          JOIN schedule_baseline_reviews r USING(project_id,version)
          WHERE r.decision='approved' ORDER BY b.project_id,b.version DESC
        )
        SELECT v.id,v.name,coalesce(d.overdue,0) AS overdue,coalesce(r.pending,0) AS pending,
          coalesce(s.shortages,0) AS shortages,statement_timestamp() AS measured_at,
          n.activities,c.calendars,b.version AS baseline_version,b.finish AS baseline_finish
        FROM visible v LEFT JOIN due_work d ON d.project_id=v.id LEFT JOIN reports_waiting r ON r.project_id=v.id
        LEFT JOIN low_stock s ON s.project_id=v.id LEFT JOIN networks n ON n.project_id=v.id
        LEFT JOIN calendars c ON c.project_id=v.id LEFT JOIN baselines b ON b.project_id=v.id ORDER BY v.name,v.id`,
          [access.company_id, user.id],
        )
      ).rows;
      return records.map(({ activities, calendars, ...row }) => {
        const forecast = calculateNetwork(
          activities ?? [],
          calendars ?? [],
        ).finish;
        const days =
          forecast && row.baseline_finish
            ? calendarDayVariance(row.baseline_finish, forecast)
            : null;
        return {
          ...row,
          forecast_finish: forecast,
          finish_variance_days: days,
        };
      });
    });
  }
  @Get("projects/:p") async overview(
    @Req() req: IncomingMessage,
    @Param("p") p: string,
  ) {
    const u = await identity(req);
    return transaction(async (db) => {
      await db.query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ");
      const ac = await projectAccess(db, p, u.id),
        manager = ac.role === "manager";
      const rows = async (q: string, params: unknown[] = [p]) =>
        (await db.query(q, params)).rows;
      const tasks = await rows(
        `SELECT t.id,t.name,t.assignee,t.unit,t.planned,t.due::text,l.name location,k.name package,
    coalesce(a.approved,0)::text approved, (t.due<CURRENT_DATE AND coalesce(a.approved,0)<t.planned) overdue
    FROM tasks t JOIN locations l ON t.location_id=l.id JOIN packages k ON t.package_id=k.id
    LEFT JOIN (SELECT task_id,sum(quantity) approved FROM effective_field_reports WHERE project_id=$1 GROUP BY task_id) a ON a.task_id=t.id
    WHERE t.project_id=$1 AND ($2 OR t.assignee=$3) ORDER BY t.due,t.id`,
        [p, manager, u.id],
      );
      const reports = await rows(
        `SELECT r.id,r.task_id,t.name task,t.unit,r.quantity,r.work_date::text,r.notes,r.photo_hash,
    CASE WHEN EXISTS(SELECT 1 FROM replacements x WHERE x.previous_id=r.id) THEN 'superseded' ELSE coalesce(v.decision,'submitted') END status,r.corrects,v.reason FROM reports r JOIN tasks t ON t.id=r.task_id LEFT JOIN reviews v ON v.report_id=r.id
    WHERE r.project_id=$1 AND ($2 OR r.actor=$3) ORDER BY r.created_at DESC,r.id`,
        [p, manager, u.id],
      );
      return {
        role: ac.role,
        companyOwner: ac.owner_id === u.id,
        reorderAlerts: await rows(
          "SELECT warehouse_code,code,on_hand::text,minimum::text,suggested::text,unit FROM warehouse_reorder_status WHERE project_id=$1 AND alert ORDER BY warehouse_code,code",
        ),
        pendingInvitations: manager
          ? await rows(
              "SELECT id,email,role FROM invitations WHERE project_id=$1 AND redeemed_at IS NULL AND cancelled_at IS NULL AND expires_at>now() AND (role='engineer' OR $2) ORDER BY expires_at,id",
              [p, ac.owner_id === u.id],
            )
          : [],
        tasks,
        reports,
        members: manager
          ? await rows(
              'SELECT u.id,u.name,m.role,u.id=$2 AS owner FROM members m JOIN "user" u ON u.id=m.user_id WHERE m.project_id=$1 AND m.revoked_at IS NULL ORDER BY u.name',
              [p, ac.owner_id],
            )
          : [],
        locations: await rows(
          "SELECT id,name FROM locations WHERE project_id=$1 ORDER BY name",
        ),
        packages: await rows(
          "SELECT id,name FROM packages WHERE project_id=$1 ORDER BY name",
        ),
        audit: await rows(
          'SELECT a.seq,a.action,a.entity,a.revision,a.at,u.name actor FROM audit a JOIN "user" u ON a.actor=u.id WHERE a.project_id=$1 AND ($2 OR a.actor=$3) ORDER BY a.seq DESC LIMIT 100',
          [p, manager, u.id],
        ),
      };
    });
  }
}
