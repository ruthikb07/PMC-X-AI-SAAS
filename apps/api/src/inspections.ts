import { hasCapability } from "../../../packages/contracts/roles.ts";
import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  ForbiddenException,
  Get,
  NotFoundException,
  Param,
  Post,
  Req,
  StreamableFile,
} from "@nestjs/common";
import type { IncomingMessage } from "node:http";
import { createHash } from "node:crypto";
import type { PoolClient } from "pg";
import { id } from "../../../packages/contracts/input.ts";
import {
  checklistInput,
  inspectionInput,
  inspectionReview,
} from "../../../packages/contracts/inspections.ts";
import { audit, identity, projectCapability, transaction } from "./access.ts";
import { saveDrawing, readPhoto } from "./storage.ts";
import { finalAppointments } from "./final-inspections.ts";

async function latest(db: PoolClient, p: string, code: string) {
  await db.query(
    "SELECT pg_advisory_xact_lock(hashtextextended($1::uuid::text || $2,44))",
    [p, code],
  );
  return (
    await db.query(
      "SELECT revision,items FROM inspection_templates WHERE project_id=$1 AND code=$2 ORDER BY revision DESC LIMIT 1",
      [p, code],
    )
  ).rows[0];
}
async function replay(
  db: PoolClient,
  table: "inspection_templates" | "quality_inspections",
  p: string,
  user: string,
  operation: string,
  fingerprint: string,
) {
  const row = (
    await db.query(
      "SELECT id,fingerprint FROM " +
        table +
        " WHERE project_id=$1 AND actor=$2 AND operation=$3",
      [p, user, operation],
    )
  ).rows[0];
  if (row && row.fingerprint !== fingerprint)
    throw new ConflictException("This retry changed the original content.");
  return row ? { id: row.id } : null;
}
const digest = (input: unknown) =>
  createHash("sha256").update(JSON.stringify(input)).digest("hex");

@Controller("v1/projects/:p/inspections")
export class InspectionsController {
  @Get() async register(@Req() req: IncomingMessage, @Param("p") p: string) {
    const user = await identity(req);
    return transaction(async (db) => {
      await db.query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ");
      const access = await projectCapability(db, p, user.id, "quality", true),
        manager = hasCapability(access.role, "quality");
      const templates = (
        await db.query(
          "SELECT DISTINCT ON(code) code,revision,name,items FROM inspection_templates WHERE project_id=$1 ORDER BY code,revision DESC",
          [p],
        )
      ).rows;
      const packages = (
        await db.query(
          "SELECT id,name FROM packages WHERE project_id=$1 ORDER BY name,id",
          [p],
        )
      ).rows;
      const records = (
        await db.query(
          `SELECT q.id,q.final_appointment_id,q.code,q.template_revision,t.name,t.items,q.package_id,k.name work_package,q.work_date::text,q.area,q.outcomes,q.notes,q.photo_hash,q.previous_id,
    u.name author,q.actor=$2 own,v.decision,v.reason,r.name reviewer,next.id follow_up FROM quality_inspections q
    JOIN inspection_templates t ON (t.project_id,t.code,t.revision)=(q.project_id,q.code,q.template_revision)
    JOIN packages k ON (k.project_id,k.id)=(q.project_id,q.package_id) JOIN "user" u ON u.id=q.actor
    LEFT JOIN inspection_reviews v ON v.inspection_id=q.id LEFT JOIN "user" r ON r.id=v.actor
    LEFT JOIN quality_inspections next ON (next.project_id,next.previous_id)=(q.project_id,q.id)
    WHERE q.project_id=$1 AND ($3 OR q.actor=$2) ORDER BY q.submitted_at DESC,q.id`,
          [p, user.id, manager],
        )
      ).rows;
      return {
        manager,
        templates,
        packages,
        records,
        appointments: await finalAppointments(db, p, user.id, manager),
      };
    });
  }
  @Post("templates") async publish(
    @Req() req: IncomingMessage,
    @Param("p") p: string,
    @Body() raw: unknown,
  ) {
    const user = await identity(req),
      v = checklistInput.parse(raw),
      fp = digest(v);
    return transaction(async (db) => {
      const access = await projectCapability(db, p, user.id, "quality"),
        current = await latest(db, p, v.code);
      const old = await replay(
        db,
        "inspection_templates",
        p,
        user.id,
        v.operation,
        fp,
      );
      if (old) return old;
      if ((current?.revision ?? 0) !== v.expectedRevision)
        throw new ConflictException(
          "The checklist changed. Refresh before issuing a revision.",
        );
      const revision = v.expectedRevision + 1;
      const row = (
        await db.query(
          "INSERT INTO inspection_templates(project_id,code,revision,name,items,actor,operation,fingerprint) VALUES($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id",
          [p, v.code, revision, v.name, v.items, user.id, v.operation, fp],
        )
      ).rows[0];
      await audit(
        db,
        access.company_id,
        p,
        user.id,
        "inspection.checklist.issued",
        row.id,
        revision,
        { code: v.code },
      );
      return row;
    });
  }
  @Post() async submit(
    @Req() req: IncomingMessage,
    @Param("p") p: string,
    @Body() raw: unknown,
  ) {
    const user = await identity(req),
      v = inspectionInput.parse(raw),
      fp = digest(v);
    return transaction(async (db) => {
      const access = await projectCapability(db, p, user.id, "quality", true),
        current = await latest(db, p, v.code);
      const old = await replay(
        db,
        "quality_inspections",
        p,
        user.id,
        v.operation,
        fp,
      );
      if (old) return old;
      let items = current?.items;
      if (v.previous) {
        const source = (
          await db.query(
            `SELECT t.items,q.template_revision,q.work_date::text,q.area FROM quality_inspections q JOIN inspection_templates t ON (t.project_id,t.code,t.revision)=(q.project_id,q.code,q.template_revision)
     JOIN inspection_reviews d ON d.inspection_id=q.id AND d.decision='returned' WHERE q.project_id=$1 AND q.id=$2 AND q.actor=$3 AND q.package_id=$4 AND q.code=$5`,
            [p, v.previous, user.id, v.package, v.code],
          )
        ).rows[0];
        if (
          !source ||
          source.template_revision !== v.templateRevision ||
          source.area !== v.area ||
          source.work_date > v.day
        )
          throw new ConflictException(
            "Reinspect the original area, package and checklist on or after the returned observation date.",
          );
        if (
          (
            await db.query(
              "SELECT 1 FROM quality_inspections WHERE project_id=$1 AND previous_id=$2",
              [p, v.previous],
            )
          ).rowCount
        )
          throw new ConflictException(
            "This inspection already has a follow-up.",
          );
        items = source.items;
      } else if (v.finalAppointment) {
        const pinned = (
          await db.query(
            `SELECT t.items,a.inspector,a.code,a.template_revision,a.area,a.package_id
          FROM final_inspection_appointments a JOIN inspection_templates t ON (t.project_id,t.code,t.revision)=(a.project_id,a.code,a.template_revision)
          WHERE a.id=$2 AND a.project_id=$1 AND NOT EXISTS(SELECT 1 FROM final_inspection_cancellations c WHERE c.appointment_id=a.id)
          AND NOT EXISTS(SELECT 1 FROM quality_inspections q WHERE q.final_appointment_id=a.id) FOR UPDATE OF a`,
            [p, v.finalAppointment],
          )
        ).rows[0];
        if (
          !pinned ||
          pinned.inspector !== user.id ||
          pinned.code !== v.code ||
          pinned.template_revision !== v.templateRevision ||
          pinned.area !== v.area ||
          pinned.package_id !== v.package
        )
          throw new ConflictException(
            "Refresh your final inspection appointments. The selected assignment or inspection scope is unavailable.",
          );
        items = pinned.items;
      } else if (!current || current.revision !== v.templateRevision)
        throw new ConflictException(
          "The checklist changed. Refresh and observe the current items.",
        );
      if (items.length !== v.answers.length)
        throw new BadRequestException(
          "Record one observation for each issued check.",
        );
      if (
        !(
          await db.query(
            "SELECT 1 FROM packages WHERE project_id=$1 AND id=$2",
            [p, v.package],
          )
        ).rowCount
      )
        throw new BadRequestException("Choose a work package in this project.");
      const file = await saveDrawing(p, v.photo);
      const row = (
        await db.query(
          `INSERT INTO quality_inspections(project_id,code,template_revision,package_id,work_date,area,outcomes,notes,photo_key,photo_hash,previous_id,actor,operation,fingerprint,final_appointment_id)
    VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15) RETURNING id`,
          [
            p,
            v.code,
            v.templateRevision,
            v.package,
            v.day,
            v.area,
            v.answers.map((i) => i.outcome),
            v.answers.map((i) => i.note),
            file.key,
            file.hash,
            v.previous,
            user.id,
            v.operation,
            fp,
            v.finalAppointment ?? null,
          ],
        )
      ).rows[0];
      await audit(
        db,
        access.company_id,
        p,
        user.id,
        "inspection.submitted",
        row.id,
      );
      return row;
    });
  }
  @Post(":i/review") async review(
    @Req() req: IncomingMessage,
    @Param("p") p: string,
    @Param("i") i: string,
    @Body() raw: unknown,
  ) {
    const user = await identity(req),
      v = inspectionReview.parse(raw);
    id.parse(i);
    return transaction(async (db) => {
      const access = await projectCapability(db, p, user.id, "quality");
      const row = (
        await db.query(
          "SELECT actor,outcomes FROM quality_inspections WHERE project_id=$1 AND id=$2 FOR UPDATE",
          [p, i],
        )
      ).rows[0];
      if (!row) throw new NotFoundException();
      if (row.actor === user.id)
        throw new ForbiddenException(
          "A different project manager must review this observation.",
        );
      const old = (
        await db.query(
          "SELECT actor,decision,reason FROM inspection_reviews WHERE project_id=$1 AND inspection_id=$2",
          [p, i],
        )
      ).rows[0];
      if (old) {
        if (
          old.actor === user.id &&
          old.decision === v.decision &&
          old.reason === v.reason
        )
          return { id: i };
        throw new ConflictException("A review is already recorded.");
      }
      if (v.decision === "recorded" && row.outcomes.includes("fail"))
        throw new BadRequestException("Return failed checks for follow-up.");
      await db.query(
        "INSERT INTO inspection_reviews(project_id,inspection_id,actor,decision,reason) VALUES($1,$2,$3,$4,$5)",
        [p, i, user.id, v.decision, v.reason],
      );
      await audit(
        db,
        access.company_id,
        p,
        user.id,
        "inspection." + v.decision,
        i,
      );
      return { id: i };
    });
  }
  @Get(":i/photo") async photo(
    @Req() req: IncomingMessage,
    @Param("p") p: string,
    @Param("i") i: string,
  ) {
    const user = await identity(req);
    id.parse(i);
    const key = await transaction(async (db) => {
      const ac = await projectCapability(db, p, user.id, "quality", true);
      const row = (
        await db.query(
          "SELECT photo_key FROM quality_inspections WHERE project_id=$1 AND id=$2 AND (actor=$3 OR $4)",
          [p, i, user.id, hasCapability(ac.role, "quality")],
        )
      ).rows[0];
      if (!row) throw new NotFoundException();
      return row.photo_key as string;
    });
    return new StreamableFile(await readPhoto(key), {
      type: key.endsWith(".png") ? "image/png" : "image/jpeg",
    });
  }
}
