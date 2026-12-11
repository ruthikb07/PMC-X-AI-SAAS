import { requireExternalExports } from "./export-policy.ts";
import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Get,
  Param,
  Post,
  Req,
} from "@nestjs/common";
import { createHash } from "node:crypto";
import type { IncomingMessage } from "node:http";
import type { PoolClient } from "pg";
import { z } from "zod";
import { audit, identity, projectCapability, transaction } from "./access.ts";
import {
  code,
  dependencyLink,
  update,
  lockNetwork,
  snapshot,
} from "./schedule-network.ts";
import {
  calculateNetwork,
  normalizeDependencyLinks,
  type DependencyLink,
} from "../../../packages/contracts/critical-path.ts";

const positive = z.int().positive().max(2147483647);
const activity = z.strictObject({
  code,
  name: update.shape.name,
  sourceRevision: z.int().nonnegative(),
  task: z.uuid().nullable(),
  taskName: update.shape.name.nullable(),
  calendar: code,
  calendarRevision: positive,
  calendarName: update.shape.name,
  earliestStart: update.shape.earliestStart,
  duration: update.shape.duration,
  predecessors: update.shape.predecessors,
  dependencyLinks: z
    .array(dependencyLink)
    .max(200)
    .refine(
      (v) => new Set(v.map((l) => l.code + ":" + l.type)).size === v.length,
      "Duplicate predecessor dependency relationship.",
    )
    .optional(),
});
const fileSchema = z.strictObject({
  format: z.literal("construction-os.schedule"),
  version: z.literal(1),
  sourceProject: z.uuid(),
  activities: z
    .array(activity)
    .refine(
      (rows) => new Set(rows.map((r) => r.code)).size === rows.length,
      "Activity codes must be unique.",
    ),
});
const mappings = z.strictObject({
  file: fileSchema,
  tasks: z.array(
    z.strictObject({ source: z.uuid(), target: z.uuid().nullable() }),
  ),
  calendars: z.array(
    z.strictObject({
      source: z.string().max(52),
      target: code,
      revision: positive,
    }),
  ),
});
const commitSchema = mappings.extend({
  preview: z.string().regex(/^[0-9a-f]{64}$/),
  operation: z.uuid(),
  reason: update.shape.reason,
});
const digest = (value: unknown) =>
  createHash("sha256").update(JSON.stringify(value)).digest("hex");
type File = z.infer<typeof fileSchema>;
function references(file: File) {
  const tasks = new Map<string, string>(),
    calendars = new Map<string, string>();
  for (const a of file.activities) {
    if (a.task) tasks.set(a.task, a.taskName ?? a.task);
    calendars.set(a.calendar + "/" + a.calendarRevision, a.calendarName);
  }
  return {
    tasks: Array.from(tasks, ([key, name]) => ({ key, name })),
    calendars: Array.from(calendars, ([key, name]) => ({ key, name })),
  };
}
function verifyCoverage(keys: string[], mapped: string[], label: string) {
  const provided = new Set(mapped);
  if (
    provided.size !== mapped.length ||
    keys.length !== mapped.length ||
    keys.some((k) => !provided.has(k))
  )
    throw new BadRequestException(
      "Provide exactly one destination for every source " + label + ".",
    );
}
function inputs(a: {
  code: string;
  name: string;
  task_id: string | null;
  calendar_code: string;
  calendar_revision: number;
  earliest_start: string;
  duration: number;
  predecessors: string[];
  dependency_links?: DependencyLink[];
}) {
  const dependency_links = normalizeDependencyLinks(a);
  return {
    code: a.code,
    name: a.name,
    task_id: a.task_id,
    calendar_code: a.calendar_code,
    calendar_revision: a.calendar_revision,
    earliest_start: a.earliest_start,
    duration: a.duration,
    predecessors: [...new Set(dependency_links.map((l) => l.code))].sort(),
    dependency_links,
  };
}
async function prepare(db: PoolClient, p: string, v: z.infer<typeof mappings>) {
  const graph = await snapshot(db, p),
    refs = references(v.file);
  verifyCoverage(
    refs.tasks.map((r) => r.key),
    v.tasks.map((r) => r.source),
    "task",
  );
  verifyCoverage(
    refs.calendars.map((r) => r.key),
    v.calendars.map((r) => r.source),
    "calendar revision",
  );
  const allowed = new Set(
    (await db.query("SELECT id FROM tasks WHERE project_id=$1", [p])).rows.map(
      (t) => t.id,
    ),
  );
  const tasks = new Map(v.tasks.map((t) => [t.source, t.target]));
  for (const target of tasks.values())
    if (target && !allowed.has(target))
      throw new BadRequestException(
        "Mapped task is unavailable in this project.",
      );
  const calendars = new Map(v.calendars.map((c) => [c.source, c]));
  const zones = new Map(
    graph.calendars.map((c) => [c.code + "/" + c.revision, c.time_zone]),
  );
  for (const c of calendars.values())
    if (!zones.has(c.target + "/" + c.revision))
      throw new BadRequestException(
        "Mapped calendar revision is unavailable in this project.",
      );
  const previous = new Map(graph.activities.map((a) => [a.code, a])),
    combined = new Map(graph.activities.map((a) => [a.code, inputs(a)]));
  const changes = [];
  for (const a of v.file.activities) {
    const original = previous.get(a.code),
      calendar = calendars.get(a.calendar + "/" + a.calendarRevision)!;
    if (
      v.file.sourceProject === p &&
      (original?.revision ?? 0) !== a.sourceRevision
    )
      throw new ConflictException(
        "Exported revision of " +
          a.code +
          " is stale. Export the current schedule.",
      );
    const row = inputs({
      code: a.code,
      name: a.name,
      task_id: a.task ? tasks.get(a.task)! : null,
      calendar_code: calendar.target,
      calendar_revision: calendar.revision,
      earliest_start: a.earliestStart,
      duration: a.duration,
      predecessors: a.predecessors,
      dependency_links: a.dependencyLinks,
    });
    if (!original || JSON.stringify(inputs(original)) !== JSON.stringify(row)) {
      changes.push({ ...row, revision: (original?.revision ?? 0) + 1 });
      combined.set(row.code, row);
    }
  }
  for (const a of combined.values())
    for (const pred of a.predecessors) {
      const b = combined.get(pred);
      if (!b)
        throw new BadRequestException(
          "Missing predecessor " + pred + " for " + a.code + ".",
        );
      if (
        zones.get(a.calendar_code + "/" + a.calendar_revision) !==
        zones.get(b.calendar_code + "/" + b.calendar_revision)
      )
        throw new BadRequestException(
          "Linked activities require the same planning time zone.",
        );
    }
  let proposed;
  try {
    proposed = calculateNetwork([...combined.values()], graph.calendars);
  } catch (e) {
    throw new BadRequestException((e as Error).message);
  }
  const oldDates = new Map(graph.dates.map((d) => [d.code, d]));
  const changed = new Map(changes.map((a) => [a.code, a]));
  const impacts = proposed.dates.flatMap((d) => {
    const old = oldDates.get(d.code),
      row = changed.get(d.code);
    if (!row && JSON.stringify(old) === JSON.stringify(d)) return [];
    return [
      {
        code: d.code,
        action: row ? (old ? "revise" : "create") : "dependent",
        before: old ?? null,
        after: d,
        oldInputs:
          row && previous.has(d.code) ? inputs(previous.get(d.code)) : null,
        newInputs: row ? inputs(row) : null,
      },
    ];
  });
  const sourceDigest = digest(v.file);
  const preview = digest([
    p,
    graph.networkHash,
    sourceDigest,
    v.tasks,
    v.calendars,
    impacts,
  ]);
  return {
    changes,
    sourceDigest,
    networkBefore: graph.networkHash,
    preview,
    impacts,
    finishBefore: graph.finish,
    finishAfter: proposed.finish,
  };
}
@Controller("v1/projects/:p/activity-network/exchange")
export class ScheduleExchangeController {
  @Get() async download(@Req() req: IncomingMessage, @Param("p") p: string) {
    const u = await identity(req);
    return transaction(async (db) => {
      await db.query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ");
      const ac = await projectCapability(db, p, u.id, "planning");
      await requireExternalExports(db, ac.company_id);
      const g = await snapshot(db, p),
        calendars = new Map(
          g.calendars.map((c) => [c.code + "/" + c.revision, c.name]),
        );
      return {
        format: "construction-os.schedule",
        version: 1,
        sourceProject: p,
        activities: g.activities.map((a) => ({
          code: a.code,
          name: a.name,
          sourceRevision: a.revision,
          task: a.task_id,
          taskName: a.task,
          calendar: a.calendar_code,
          calendarRevision: a.calendar_revision,
          calendarName: calendars.get(
            a.calendar_code + "/" + a.calendar_revision,
          ),
          earliestStart: a.earliest_start,
          duration: a.duration,
          predecessors: a.predecessors,
          dependencyLinks: normalizeDependencyLinks(a),
        })),
      };
    });
  }
  @Post("inspect") async inspect(
    @Req() req: IncomingMessage,
    @Param("p") p: string,
    @Body() raw: unknown,
  ) {
    const u = await identity(req);
    return transaction(async (db) => {
      await projectCapability(db, p, u.id, "planning");
      const file = fileSchema.parse(raw);
      return {
        ...references(file),
        count: file.activities.length,
        sourceProject: file.sourceProject,
      };
    });
  }
  @Post("preview") async preview(
    @Req() req: IncomingMessage,
    @Param("p") p: string,
    @Body() raw: unknown,
  ) {
    const u = await identity(req);
    return transaction(async (db) => {
      await db.query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ");
      await projectCapability(db, p, u.id, "planning");
      const { changes, ...preview } = await prepare(db, p, mappings.parse(raw));
      return { ...preview, changed: changes.length };
    });
  }
  @Post("apply") async apply(
    @Req() req: IncomingMessage,
    @Param("p") p: string,
    @Body() raw: unknown,
  ) {
    const u = await identity(req),
      { operation, ...v } = commitSchema.parse(raw),
      fingerprint = digest(v);
    return transaction(async (db) => {
      const ac = await projectCapability(db, p, u.id, "planning");
      await lockNetwork(db, p);
      const old = (
        await db.query(
          "SELECT id,revisions,fingerprint FROM schedule_imports WHERE project_id=$1 AND actor=$2 AND operation=$3",
          [p, u.id, operation],
        )
      ).rows[0];
      if (old) {
        if (old.fingerprint !== fingerprint)
          throw new ConflictException(
            "Import retry differs from the recorded request.",
          );
        return { id: old.id, revisions: old.revisions };
      }
      const built = await prepare(db, p, v);
      if (built.preview !== v.preview)
        throw new ConflictException(
          "Schedule, file or mappings changed. Preview the import again.",
        );
      const revisions = built.changes.map((a) => ({
        code: a.code,
        revision: a.revision,
      }));
      if (revisions.length)
        await db.query(
          `INSERT INTO activity_revisions(project_id,code,revision,name,task_id,calendar_code,calendar_revision,earliest_start,duration,predecessors,dependency_links,reason,actor,operation,fingerprint)
        SELECT $1,a.code,a.revision,a.name,a.task_id,a.calendar_code,a.calendar_revision,a.earliest_start,a.duration,a.predecessors,coalesce(a.dependency_links,'[]'::jsonb),$3,$4,gen_random_uuid(),$5
        FROM jsonb_to_recordset($2::jsonb) a(code text,revision int,name text,task_id uuid,calendar_code text,calendar_revision int,earliest_start date,duration int,predecessors text[],dependency_links jsonb)`,
          [p, JSON.stringify(built.changes), v.reason, u.id, fingerprint],
        );
      const after = await snapshot(db, p);
      const saved = (
        await db.query(
          `INSERT INTO schedule_imports(project_id,actor,operation,fingerprint,source_project,source_digest,network_before,network_after,reason,revisions,mappings)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING id`,
          [
            p,
            u.id,
            operation,
            fingerprint,
            v.file.sourceProject,
            built.sourceDigest,
            built.networkBefore,
            after.networkHash,
            v.reason,
            JSON.stringify(revisions),
            JSON.stringify({ tasks: v.tasks, calendars: v.calendars }),
          ],
        )
      ).rows[0];
      await audit(
        db,
        ac.company_id,
        p,
        u.id,
        "planning.schedule.imported",
        saved.id,
        1,
        { changed: String(revisions.length), digest: built.sourceDigest },
      );
      return { id: saved.id, revisions };
    });
  }
}
