import { managedPlans } from "./plan-grant.ts";
import { dashboardReader } from "./dashboard-read.ts";
import {
  Body,
  Controller,
  Get,
  Post,
  Param,
  Query,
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
import { companyPortfolio } from "./company-portfolio.ts";
import { materialRiskBrief } from "./material-risk.ts";
import { fieldHistory } from "./field-history.ts";
import {
  lockProjectCapacity,
  checkProjectCapacity,
} from "./handover-enterprise.ts";
import { sql } from "drizzle-orm";
import { insertTask } from "./transfer.ts";
import { pool } from "./config.ts";
import { resendConfig, sendEmail } from "./email-delivery.ts";
import {
  captureProjectEmail,
  emailRecipients,
  readProjectEmail,
} from "./project-email.ts";
import {
  identity,
  projectAccess,
  projectCapability,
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
      sql`SELECT p.id,p.name,m.role,c.id AS "companyId",c.name AS company,coalesce(a.archived,false) AS archived FROM projects p JOIN companies c ON c.id=p.company_id JOIN members m ON m.project_id=p.id LEFT JOIN current_project_archive_state a ON a.project_id=p.id WHERE m.user_id=${u.id} AND m.revoked_at IS NULL ORDER BY p.name,p.id`,
    );
    return {
      user: { id: u.id, name: u.name, email: u.email },
      ...(managedPlans() && companies.rows.length
        ? { managedPlans: true }
        : {}),
      companies: companies.rows,
      projects: projects.rows,
    };
  }
  @Post("companies") async company(
    @Req() req: IncomingMessage,
    @Body() body: unknown,
  ) {
    const u = await identity(req),
      { name, operation } = input.companyCreation.parse(body);
    const fingerprint = digest(JSON.stringify([name]));
    const key = operation?.toLowerCase() ?? fingerprint;
    return transaction(async (db) => {
      await db.query('SELECT id FROM "user" WHERE id=$1 FOR NO KEY UPDATE', [
        u.id,
      ]);
      const prior = (
        await db.query(
          `SELECT c.id,c.name,r.fingerprint FROM setup_receipts r JOIN companies c ON c.id=r.company_id
        WHERE r.actor=$1 AND c.owner_id=$1 AND r.project_id IS NULL AND r.request_key=$2`,
          [u.id, key],
        )
      ).rows[0];
      if (prior) {
        if (prior.fingerprint !== fingerprint)
          throw new ConflictException(
            "This company request was already saved with different details.",
          );
        return { id: prior.id, name: prior.name };
      }
      const row = (
        await db.query(
          "INSERT INTO companies(name,owner_id) VALUES($1,$2) RETURNING id,name",
          [name, u.id],
        )
      ).rows[0];
      await db.query(
        "INSERT INTO setup_receipts(actor,company_id,request_key,fingerprint) VALUES($1,$2,$3,$4)",
        [u.id, row.id, key, fingerprint],
      );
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
      { name, reportingTimezone, operation } =
        input.projectCreation.parse(body);
    const fingerprint = digest(
      JSON.stringify([name, reportingTimezone ?? null]),
    );
    const key = operation?.toLowerCase() ?? fingerprint;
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
      await lockProjectCapacity(db, company);
      const prior = (
        await db.query(
          `SELECT p.id,p.name,p.reporting_timezone AS "reportingTimezone",r.fingerprint
        FROM setup_receipts r JOIN projects p ON p.id=r.project_id AND p.company_id=r.company_id
        WHERE r.company_id=$1 AND r.actor=$2 AND r.request_key=$3`,
          [company, u.id, key],
        )
      ).rows[0];
      if (prior) {
        if (prior.fingerprint !== fingerprint)
          throw new ConflictException(
            "This project request was already saved with different details.",
          );
        return {
          id: prior.id,
          name: prior.name,
          reportingTimezone: prior.reportingTimezone,
        };
      }
      await checkProjectCapacity(db, company);
      const row = (
        await db.query(
          `INSERT INTO projects(company_id,name,reporting_timezone)
           VALUES($1,$2,coalesce($3,(SELECT z.name FROM current_organization_settings s
             JOIN pg_timezone_names z ON z.name=s.timezone WHERE s.company_id=$1),'UTC'))
           RETURNING id,name,reporting_timezone AS "reportingTimezone"`,
          [company, name, reportingTimezone],
        )
      ).rows[0];
      await db.query("INSERT INTO members VALUES($1,$2,'manager')", [
        row.id,
        u.id,
      ]);
      await db.query(
        "INSERT INTO setup_receipts(actor,company_id,project_id,request_key,fingerprint) VALUES($1,$2,$3,$4,$5)",
        [u.id, company, row.id, key, fingerprint],
      );
      await audit(db, company, row.id, u.id, "project.created", row.id);
      return row;
    });
  }
  @Get("projects/:p/email/recipients") async recipients(
    @Req() req: IncomingMessage,
    @Param("p") p: string,
  ) {
    return emailRecipients(req, p);
  }

  @Post("projects/:p/email") async captureEmail(
    @Req() req: IncomingMessage,
    @Param("p") p: string,
    @Body() body: unknown,
  ) {
    return captureProjectEmail(req, p, body);
  }

  @Get("projects/:p/email/:id") async capturedEmail(
    @Req() req: IncomingMessage,
    @Param("p") p: string,
    @Param("id") id: string,
  ) {
    return readProjectEmail(req, p, id);
  }

  @Post("projects/:p/invitations") async invitation(
    @Req() req: IncomingMessage,
    @Param("p") p: string,
    @Body() b: unknown,
  ) {
    const u = await identity(req),
      { email, role } = input.invite.parse(b);
    const invitation = await transaction(async (db) => {
      await lockMembership(db, p);
      const ac = await projectAccess(db, p, u.id, true),
        code = randomBytes(32).toString("base64url");
      if (role === "manager" && ac.owner_id !== u.id)
        throw new ForbiddenException(
          "Only the company owner may appoint project managers.",
        );
      const config = resendConfig();
      const { id, project_name } = (
        await db.query(
          `INSERT INTO invitations(digest,project_id,email,role,issuer) VALUES($1,$2,$3,$4,$5)
           RETURNING id, (SELECT name FROM projects WHERE id=$2) AS project_name`,
          [digest(code), p, email, role, u.id],
        )
      ).rows[0];
      await audit(db, ac.company_id, p, u.id, role + ".invited", id);
      return { code, id, project_name, config };
    });
    const { code, id, project_name, config } = invitation;
    if (config) {
      void sendEmail(
        config,
        {
          to: email,
          subject: "Construction OS project invitation",
          text: `You have been invited to ${project_name} as ${role}. Sign in to Construction OS with this email address and enter this one-time invitation code:\n\n${code}`,
        },
        id,
      ).then((result) => {
        if (!result.delivered)
          console.warn(
            "Project invitation email delivery failed.",
            result.errorCode,
          );
      });
    }
    return { code, id };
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
        "UPDATE invitations SET cancelled_at=now() WHERE project_id=$1 AND id=$2 AND redeemed_at IS NULL AND cancelled_at IS NULL AND expires_at>now() AND (role<>'manager' OR $3) RETURNING id",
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
      const ac = await projectCapability(db, i.project_id, u.id, "overview");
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
      await db.query(
        "SELECT pg_advisory_xact_lock(hashtextextended($1 || $2::uuid::text,0))",
        [u.id, v.operation],
      );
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
          "INSERT INTO reports(project_id,task_id,actor,work_date,quantity,notes,photo_key,photo_hash,operation,fingerprint,corrects,work_instruction_id,work_instruction_revision) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) RETURNING id",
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
            v.workInstructionId ?? null,
            v.workInstructionRevision ?? null,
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
      await db.query(
        "SELECT pg_advisory_xact_lock(hashtextextended($1::uuid::text,5))",
        [p],
      );
      const report = (
        await db.query(
          "SELECT actor FROM reports WHERE id=$1 AND project_id=$2 FOR UPDATE",
          [r, p],
        )
      ).rows[0];
      if (!report) throw new NotFoundException();
      if (report.actor === u.id)
        throw new ForbiddenException(
          "Ask another manager to review your report.",
        );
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
  @Get("projects/:p/field-history")
  @Header("Cache-Control", "private, no-store")
  async fieldHistory(
    @Req() req: IncomingMessage,
    @Param("p") project: string,
    @Query() query: unknown,
  ) {
    const user = await identity(req);
    return transaction(async (db) => {
      await db.query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ");
      await projectAccess(db, project, user.id, true);
      return fieldHistory(db, project, query);
    });
  }
  @Get("projects/:p/material-risk")
  @Header("Cache-Control", "private, no-store")
  async materialRisk(@Req() req: IncomingMessage, @Param("p") project: string) {
    const user = await identity(req);
    return transaction(async (db) => {
      await projectAccess(db, project, user.id, true);
      return materialRiskBrief(db, project);
    });
  }
  private readonly readPortfolio = dashboardReader(
    (userId, project, _filters: null) =>
      transaction(async (db) => {
        await db.query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ");
        const access = await projectAccess(db, project, userId, true);
        return companyPortfolio(db, access.company_id, userId);
      }),
  );
  @Get("projects/:p/portfolio")
  @Header("Cache-Control", "private, no-store")
  async portfolio(@Req() req: IncomingMessage, @Param("p") project: string) {
    const user = await identity(req);
    return this.readPortfolio(user.id, project, null);
  }
  @Get("projects/:p") async overview(
    @Req() req: IncomingMessage,
    @Param("p") p: string,
  ) {
    const u = await identity(req);
    return transaction(async (db) => {
      await db.query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ");
      const ac = await projectCapability(db, p, u.id, "overview"),
        manager = ac.role === "manager";
      const rows = async (q: string, params: unknown[] = [p]) =>
        (await db.query(q, params)).rows;
      if (!manager && ac.role !== "engineer") {
        const tasks =
          await rows(`SELECT t.id,t.name,t.unit,t.planned,t.due::text,
          coalesce(sum(e.quantity),0)::text approved
          FROM tasks t LEFT JOIN effective_field_reports e ON (e.project_id,e.task_id)=(t.project_id,t.id)
          WHERE t.project_id=$1 GROUP BY t.id ORDER BY t.due,t.id`);
        return {
          role: ac.role,
          companyId: ac.company_id,
          companyOwner: ac.owner_id === u.id,
          tasks,
          reports: [],
          members: [],
          pendingInvitations: [],
          audit: [],
          reorderAlerts: [],
          locations: await rows(
            "SELECT id,name FROM locations WHERE project_id=$1 ORDER BY name",
          ),
          packages: await rows(
            "SELECT id,name FROM packages WHERE project_id=$1 ORDER BY name",
          ),
        };
      }
      const tasks = await rows(
        `SELECT t.id,t.name,t.assignee,t.unit,t.planned,t.due::text,l.name location,k.name package,
    coalesce(a.approved,0)::text approved, (t.due<(CURRENT_TIMESTAMP AT TIME ZONE p.reporting_timezone)::date AND coalesce(a.approved,0)<t.planned) overdue
    FROM tasks t JOIN projects p ON p.id=t.project_id JOIN locations l ON t.location_id=l.id JOIN packages k ON t.package_id=k.id
    LEFT JOIN (SELECT task_id,sum(quantity) approved FROM effective_field_reports WHERE project_id=$1 GROUP BY task_id) a ON a.task_id=t.id
    WHERE t.project_id=$1 AND ($2 OR t.assignee=$3) ORDER BY t.due,t.id`,
        [p, manager, u.id],
      );
      const reports = await rows(
        `SELECT r.id,r.actor=$3 AS own,r.task_id,t.name task,t.unit,r.quantity,r.work_date::text,r.notes,r.photo_hash,
    CASE WHEN EXISTS(SELECT 1 FROM replacements x WHERE x.previous_id=r.id) THEN 'superseded' ELSE coalesce(v.decision,'submitted') END status,r.corrects,v.reason FROM reports r JOIN tasks t ON t.id=r.task_id LEFT JOIN reviews v ON v.report_id=r.id
    WHERE r.project_id=$1 AND ($2 OR r.actor=$3) ORDER BY r.created_at DESC,r.id`,
        [p, manager, u.id],
      );
      const archiveState = (
        await db.query(
          `SELECT a.archived,a.reason,a.recorded_at::text,pr.reporting_timezone,
            (CURRENT_TIMESTAMP AT TIME ZONE pr.reporting_timezone)::date::text AS project_date
            FROM projects pr LEFT JOIN current_project_archive_state a ON a.project_id=pr.id WHERE pr.id=$1`,
          [p],
        )
      ).rows[0];
      return {
        role: ac.role,
        companyOwner: ac.owner_id === u.id,
        companyId: ac.company_id,
        projectDate: archiveState.project_date,
        reportingTimezone: archiveState.reporting_timezone,
        archived: Boolean(archiveState?.archived),
        archiveReason: archiveState?.reason ?? null,
        archivedAt: archiveState?.recorded_at ?? null,
        reorderAlerts: await rows(
          "SELECT warehouse_code,code,on_hand::text,minimum::text,suggested::text,unit FROM warehouse_reorder_status WHERE project_id=$1 AND alert ORDER BY warehouse_code,code",
        ),
        pendingInvitations: manager
          ? await rows(
              "SELECT id,email,role FROM invitations WHERE project_id=$1 AND redeemed_at IS NULL AND cancelled_at IS NULL AND expires_at>now() AND (role<>'manager' OR $2) ORDER BY expires_at,id",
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
