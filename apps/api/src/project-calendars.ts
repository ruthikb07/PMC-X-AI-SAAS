import { hasCapability } from "../../../packages/contracts/roles.ts";
import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Get,
  NotFoundException,
  Param,
  Post,
  Query,
  Req,
} from "@nestjs/common";
import { createHash } from "node:crypto";
import type { IncomingMessage } from "node:http";
import { z } from "zod";
import { audit, identity, projectCapability, transaction } from "./access.ts";
const code = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z0-9][A-Z0-9._-]{0,39}$/);
const calendar = z.strictObject({
  operation: z.uuid(),
  code,
  name: z.string().trim().min(1).max(140),
  expectedRevision: z.int().min(0).max(2147483646),
  timeZone: z.string().trim().min(1).max(100),
  workingDays: z
    .array(z.int().min(1).max(7))
    .min(1)
    .max(7)
    .refine((days) => new Set(days).size === days.length),
  exceptions: z
    .array(
      z.strictObject({
        date: z.iso.date(),
        working: z.boolean(),
        reason: z.string().trim().min(1).max(300),
      }),
    )
    .max(730)
    .refine(
      (rows) => new Set(rows.map((r) => r.date)).size === rows.length,
      "Use one exception per date.",
    ),
  reason: z.string().trim().min(1).max(600),
});
const period = z.strictObject({
  revision: z.coerce.number().int().positive(),
  from: z.iso.date(),
  to: z.iso.date(),
});
@Controller("v1/projects/:p/calendars")
export class ProjectCalendarsController {
  @Get() async list(@Req() req: IncomingMessage, @Param("p") p: string) {
    const u = await identity(req);
    return transaction(async (db) => {
      const ac = await projectCapability(db, p, u.id, "planning", true);
      const calendars = (
        await db.query(
          `SELECT c.code,c.revision,c.name,c.time_zone,c.working_days,c.exceptions,c.reason,c.recorded_at,u.name author,
    (now() AT TIME ZONE c.time_zone)::date::text local_today FROM project_calendars c JOIN "user" u ON u.id=c.actor WHERE c.project_id=$1 ORDER BY c.code,c.revision DESC`,
          [p],
        )
      ).rows;
      return { manager: hasCapability(ac.role, "planning"), calendars };
    });
  }
  @Get(":code/days") async days(
    @Req() req: IncomingMessage,
    @Param("p") p: string,
    @Param("code") raw: string,
    @Query() query: unknown,
  ) {
    const u = await identity(req),
      key = code.parse(raw),
      v = period.parse(query);
    const span = (Date.parse(v.to) - Date.parse(v.from)) / 86400000;
    if (span < 0 || span > 365)
      throw new BadRequestException(
        "Choose a range of one to 366 calendar days.",
      );
    return transaction(async (db) => {
      await projectCapability(db, p, u.id, "planning", true);
      const days = (
        await db.query(
          "SELECT day::text,working,exception_reason FROM project_calendar_days($1,$2,$3,$4,$5) ORDER BY day",
          [p, key, v.revision, v.from, v.to],
        )
      ).rows;
      if (!days.length)
        throw new NotFoundException("Calendar revision unavailable.");
      return { days, workingDays: days.filter((d) => d.working).length };
    });
  }
  @Post() async save(
    @Req() req: IncomingMessage,
    @Param("p") p: string,
    @Body() body: unknown,
  ) {
    const u = await identity(req),
      { operation, ...v } = calendar.parse(body);
    v.workingDays.sort((a, b) => a - b);
    v.exceptions.sort((a, b) => a.date.localeCompare(b.date));
    const fingerprint = createHash("sha256")
      .update(JSON.stringify(v))
      .digest("hex");
    return transaction(async (db) => {
      const ac = await projectCapability(db, p, u.id, "planning");
      await db.query(
        "SELECT pg_advisory_xact_lock(hashtextextended($1::uuid::text,30))",
        [p],
      );
      const prior = (
        await db.query(
          "SELECT code,revision,fingerprint FROM project_calendars WHERE project_id=$1 AND actor=$2 AND operation=$3",
          [p, u.id, operation],
        )
      ).rows[0];
      if (prior) {
        if (prior.fingerprint !== fingerprint)
          throw new ConflictException(
            "Calendar retry differs from the saved revision.",
          );
        return { code: prior.code, revision: prior.revision };
      }
      const saved = (
        await db.query(
          "INSERT INTO project_calendars(project_id,code,revision,name,time_zone,working_days,exceptions,reason,actor,operation,fingerprint) VALUES($1,$2,$3,$4,$5,$6,$7::jsonb,$8,$9,$10,$11) RETURNING code,revision",
          [
            p,
            v.code,
            v.expectedRevision + 1,
            v.name,
            v.timeZone,
            v.workingDays,
            JSON.stringify(v.exceptions),
            v.reason,
            u.id,
            operation,
            fingerprint,
          ],
        )
      ).rows[0];
      await audit(
        db,
        ac.company_id,
        p,
        u.id,
        "planning.calendar.published",
        operation,
        saved.revision,
        { code: v.code },
      );
      return saved;
    });
  }
}
