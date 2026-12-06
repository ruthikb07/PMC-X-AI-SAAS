import {
  BadRequestException,
  Body,
  ConflictException,
  ForbiddenException,
  NotFoundException,
  Controller,
  Get,
  Param,
  Query,
  Post,
  Req,
} from "@nestjs/common";
import { createHash } from "node:crypto";
import type { IncomingMessage } from "node:http";
import type { PoolClient } from "pg";
import { z } from "zod";
import { audit, identity, projectAccess, transaction } from "./access.ts";
import { calculateNetwork } from "../../../packages/contracts/critical-path.ts";
const code = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z0-9][A-Z0-9._-]{0,39}$/);
const update = z.strictObject({
  operation: z.uuid(),
  expectedRevision: z.int().min(0).max(2147483646),
  code,
  name: z.string().trim().min(1).max(140),
  task: z.uuid().nullable(),
  calendar: code,
  calendarRevision: z.int().positive(),
  earliestStart: z.iso.date().refine((d) => d >= "0001-01-01"),
  duration: z.int().min(0).max(36500),
  predecessors: z
    .array(code)
    .max(200)
    .refine(
      (v) => new Set(v).size === v.length,
      "Predecessors must be distinct.",
    ),
  reason: z.string().trim().min(1).max(600),
});
async function snapshot(db: PoolClient, p: string) {
  const activities = (
    await db.query(
      `SELECT a.code,a.name,a.revision,a.task_id,t.name task,a.calendar_code,a.calendar_revision,a.earliest_start::text,a.duration,a.predecessors,a.reason,u.name author
 FROM current_activities a JOIN "user" u ON u.id=a.actor LEFT JOIN tasks t ON t.id=a.task_id WHERE a.project_id=$1 ORDER BY a.code`,
      [p],
    )
  ).rows;
  const calendars = (
    await db.query(
      "SELECT code,revision,name,time_zone,working_days,exceptions,(now() AT TIME ZONE time_zone)::date::text local_today FROM project_calendars WHERE project_id=$1 ORDER BY code,revision DESC",
      [p],
    )
  ).rows;
  const network = calculateNetwork(activities, calendars);
  const networkHash = createHash("sha256")
    .update(
      JSON.stringify({
        revisions: activities.map((a) => [a.code, a.revision]),
        dates: network.dates,
      }),
    )
    .digest("hex");
  return { activities, calendars, ...network, networkHash };
}
const baselineRequest = z.strictObject({
  operation: z.uuid(),
  name: z.string().trim().min(1).max(140),
  reason: z.string().trim().min(1).max(600),
  networkHash: z.string().regex(/^[a-f0-9]{64}$/),
});
const baselineDecision = z.strictObject({
  operation: z.uuid(),
  version: z.int().positive().max(2147483647),
  decision: z.enum(["approved", "returned"]),
  reason: z.string().trim().min(1).max(600),
});
const scenarioRequest = baselineRequest.extend({
  changes: z
    .array(
      z.strictObject({
        code,
        earliestStart: update.shape.earliestStart,
        duration: update.shape.duration,
      }),
    )
    .min(1)
    .max(200)
    .refine(
      (changes) => new Set(changes.map((c) => c.code)).size === changes.length,
      "Use each activity once.",
    ),
});
async function lockNetwork(db: PoolClient, p: string) {
  await db.query(
    "SELECT pg_advisory_xact_lock(hashtextextended($1::uuid::text,31))",
    [p],
  );
}
const delayReport = z
  .strictObject({
    operation: z.uuid(),
    reference: code,
    expectedRevision: update.shape.expectedRevision,
    baseline: baselineDecision.shape.version,
    activity: code,
    networkHash: baselineRequest.shape.networkHash,
    started: update.shape.earliestStart,
    observedThrough: update.shape.earliestStart,
    status: z.enum(["ongoing", "ended"]),
    cause: update.shape.reason,
    followUpOwner: update.shape.name,
    document: z.uuid(),
    documentRevision: baselineDecision.shape.version,
    reason: update.shape.reason,
  })
  .refine(
    (v) => v.observedThrough >= v.started,
    "Observation cannot precede the start.",
  );
@Controller("v1/projects/:p/activity-network")
export class ActivityNetworkController {
  @Post("delays")
  async recordDelay(
    @Req() req: IncomingMessage,
    @Param("p") p: string,
    @Body() raw: unknown,
  ) {
    const user = await identity(req),
      { operation, ...v } = delayReport.parse(raw);
    const fingerprint = createHash("sha256")
      .update(JSON.stringify(v))
      .digest("hex");
    return transaction(async (db) => {
      const access = await projectAccess(db, p, user.id, true);
      await lockNetwork(db, p);
      const retry = (
        await db.query(
          "SELECT reference,revision,fingerprint FROM schedule_delay_revisions WHERE project_id=$1 AND actor=$2 AND operation=$3",
          [p, user.id, operation],
        )
      ).rows[0];
      if (retry) {
        if (retry.fingerprint !== fingerprint)
          throw new ConflictException(
            "Delay retry differs from the original request.",
          );
        return { reference: retry.reference, revision: retry.revision };
      }
      const last = (
        await db.query(
          "SELECT revision,baseline,activity FROM schedule_delay_revisions WHERE project_id=$1 AND reference=$2 ORDER BY revision DESC LIMIT 1",
          [p, v.reference],
        )
      ).rows[0];
      if ((last?.revision ?? 0) !== v.expectedRevision)
        throw new ConflictException(
          "Delay record changed. Refresh before revising it.",
        );
      if (
        last &&
        (last.baseline !== v.baseline || last.activity !== v.activity)
      )
        throw new BadRequestException(
          "Keep the original activity and baseline when revising a delay.",
        );
      const graph = await snapshot(db, p);
      if (graph.networkHash !== v.networkHash)
        throw new ConflictException(
          "Schedule changed. Refresh before recording a delay.",
        );
      const activity = graph.activities.find((a) => a.code === v.activity);
      const dates = graph.dates.find((a) => a.code === v.activity);
      if (!activity || !dates)
        throw new BadRequestException("Choose a current project activity.");
      const calendar = graph.calendars.find(
        (c) =>
          c.code === activity.calendar_code &&
          c.revision === activity.calendar_revision,
      );
      if (v.observedThrough > calendar.local_today)
        throw new BadRequestException(
          "Observed dates cannot be in the future.",
        );
      const baseline = (
        await db.query(
          `SELECT a->>'earlyFinish' AS finish FROM schedule_baselines b JOIN schedule_baseline_reviews r USING(project_id,version)
        CROSS JOIN LATERAL jsonb_array_elements(b.activities) a WHERE b.project_id=$1 AND b.version=$2 AND r.decision='approved' AND a->>'code'=$3`,
          [p, v.baseline, v.activity],
        )
      ).rows[0];
      if (!baseline)
        throw new BadRequestException(
          "Choose an activity included in an approved project baseline.",
        );
      const evidence = await db.query(
        `SELECT 1 FROM document_revisions r JOIN documents d ON d.id=r.document_id
        WHERE r.project_id=$1 AND d.audience='project' AND r.document_id=$2 AND r.revision=$3`,
        [p, v.document, v.documentRevision],
      );
      if (!evidence.rowCount)
        throw new BadRequestException(
          "Choose an issued project document revision.",
        );
      const revision = v.expectedRevision + 1;
      await db.query(
        `INSERT INTO schedule_delay_revisions(project_id,reference,revision,baseline,activity,activity_revision,network_hash,baseline_finish,scheduled_finish,
        started,observed_through,status,cause,follow_up_owner,document_id,document_revision,reason,actor,operation,fingerprint)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20)`,
        [
          p,
          v.reference,
          revision,
          v.baseline,
          v.activity,
          activity.revision,
          v.networkHash,
          baseline.finish,
          dates.earlyFinish,
          v.started,
          v.observedThrough,
          v.status,
          v.cause,
          v.followUpOwner,
          v.document,
          v.documentRevision,
          v.reason,
          user.id,
          operation,
          fingerprint,
        ],
      );
      await audit(
        db,
        access.company_id,
        p,
        user.id,
        "planning.delay.recorded",
        operation,
        revision,
        { reference: v.reference, activity: v.activity },
      );
      return { reference: v.reference, revision };
    });
  }
  @Get("field-progress")
  async fieldProgress(
    @Req() req: IncomingMessage,
    @Param("p") p: string,
    @Query() raw: unknown,
  ) {
    const user = await identity(req);
    const query = z
      .strictObject({
        through: update.shape.earliestStart.optional(),
        baseline: z.coerce.number().int().positive().max(2147483647).optional(),
      })
      .parse(raw);
    return transaction(async (db) => {
      await db.query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ");
      const access = await projectAccess(db, p, user.id);
      const baseline = (
        await db.query(
          `SELECT b.version,b.name,b.activities FROM schedule_baselines b
        JOIN schedule_baseline_reviews r USING(project_id,version) WHERE b.project_id=$1 AND r.decision='approved'
        AND ($2::int IS NULL OR b.version=$2) ORDER BY b.version DESC LIMIT 1`,
          [p, query.baseline ?? null],
        )
      ).rows[0];
      if (query.baseline && !baseline)
        throw new NotFoundException("Approved baseline unavailable.");
      const graph = await snapshot(db, p);
      const dates = new Map(graph.dates.map((d) => [d.code, d]));
      type Pinned = {
        code: string;
        task_id: string | null;
        earlyStart: string;
        earlyFinish: string;
      };
      const pinned = new Map<string, Pinned>(
        (baseline?.activities ?? []).map((a: Pinned) => [a.code, a]),
      );
      const tasks = (
        await db.query(
          `SELECT t.id,t.name,t.planned::text,t.unit,
        coalesce(sum(e.quantity),0.000)::text AS approved,
        round(100*coalesce(sum(e.quantity),0)/t.planned,1)::text AS percent,
        max(e.work_date)::text AS latest_work_date,
        coalesce(jsonb_agg(jsonb_build_object('id',e.id,'work_date',e.work_date,'quantity',e.quantity::text,
          'notes',e.notes,'corrects',e.corrects,'author',author.name,'reviewer',reviewer.name)
          ORDER BY e.work_date DESC,e.id) FILTER (WHERE e.id IS NOT NULL),'[]'::jsonb) AS reports
        FROM tasks t LEFT JOIN effective_field_reports e ON (e.project_id,e.task_id)=(t.project_id,t.id)
          AND ($2::date IS NULL OR e.work_date<=$2) AND ($3 OR e.actor=$4)
        LEFT JOIN "user" author ON author.id=e.actor LEFT JOIN "user" reviewer ON reviewer.id=e.reviewer
        WHERE t.project_id=$1 AND ($3 OR t.assignee=$4) AND EXISTS (
          SELECT 1 FROM current_activities a WHERE (a.project_id,a.task_id)=(t.project_id,t.id))
        GROUP BY t.id ORDER BY t.name,t.id`,
          [p, query.through ?? null, access.role === "manager", user.id],
        )
      ).rows;
      const linked = new Map<
        string,
        {
          code: string;
          name: string;
          milestone: boolean;
          start: string;
          finish: string;
          baselineStart: string | null;
          baselineFinish: string | null;
        }[]
      >();
      for (const a of graph.activities) {
        if (!a.task_id) continue;
        const d = dates.get(a.code)!,
          b = pinned.get(a.code);
        const sameTask = b?.task_id === a.task_id;
        const list = linked.get(a.task_id) ?? [];
        list.push({
          code: a.code,
          name: a.name,
          milestone: a.duration === 0,
          start: d.earlyStart,
          finish: d.earlyFinish,
          baselineStart: sameTask ? b!.earlyStart : null,
          baselineFinish: sameTask ? b!.earlyFinish : null,
        });
        linked.set(a.task_id, list);
      }
      return {
        through: query.through ?? null,
        baseline: baseline
          ? { version: baseline.version, name: baseline.name }
          : null,
        tasks: tasks.map((task) => ({
          ...task,
          activities: linked.get(task.id) ?? [],
        })),
      };
    });
  }
  @Post("scenarios")
  async simulate(
    @Req() req: IncomingMessage,
    @Param("p") p: string,
    @Body() raw: unknown,
  ) {
    const user = await identity(req),
      { operation, ...proposal } = scenarioRequest.parse(raw);
    proposal.changes.sort((a, b) => a.code.localeCompare(b.code));
    const fingerprint = createHash("sha256")
      .update(JSON.stringify(proposal))
      .digest("hex");
    return transaction(async (db) => {
      const ac = await projectAccess(db, p, user.id, true);
      await lockNetwork(db, p);
      const old = (
        await db.query(
          "SELECT id,fingerprint FROM schedule_scenarios WHERE project_id=$1 AND actor=$2 AND operation=$3",
          [p, user.id, operation],
        )
      ).rows[0];
      if (old) {
        if (old.fingerprint !== fingerprint)
          throw new ConflictException(
            "Scenario retry differs from the original request.",
          );
        return { id: old.id };
      }
      const graph = await snapshot(db, p);
      if (graph.networkHash !== proposal.networkHash)
        throw new ConflictException(
          "Schedule changed. Refresh the inputs before running a scenario.",
        );
      const overrides = new Map(proposal.changes.map((c) => [c.code, c]));
      const original = new Map(graph.activities.map((a) => [a.code, a]));
      for (const c of proposal.changes) {
        const row = original.get(c.code);
        if (!row)
          throw new BadRequestException(
            "The scenario refers to an unavailable activity.",
          );
        if (
          row.duration === c.duration &&
          row.earliest_start === c.earliestStart
        )
          throw new BadRequestException(
            "Each selected activity needs a changed date or duration.",
          );
      }
      const inputs = graph.activities.map((a) => {
        const change = overrides.get(a.code);
        return change
          ? {
              ...a,
              earliest_start: change.earliestStart,
              duration: change.duration,
            }
          : a;
      });
      let model;
      try {
        model = calculateNetwork(inputs, graph.calendars);
      } catch (e) {
        if (
          e instanceof Error &&
          e.message === "Schedule dates fall outside years 0001 through 9999."
        )
          throw new BadRequestException(e.message);
        throw e;
      }
      const simulated = new Map(model.dates.map((d) => [d.code, d]));
      const results = graph.dates.map((before) => {
        const a = original.get(before.code);
        return {
          code: a.code,
          name: a.name,
          revision: a.revision,
          calendar: a.calendar_code,
          calendarRevision: a.calendar_revision,
          duration: a.duration,
          earliestStart: a.earliest_start,
          predecessors: a.predecessors,
          before,
          after: simulated.get(a.code),
        };
      });
      const saved = await db.query(
        `INSERT INTO schedule_scenarios(project_id,actor,operation,fingerprint,network_hash,name,reason,original_finish,simulated_finish,changes,results)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING id`,
        [
          p,
          user.id,
          operation,
          fingerprint,
          graph.networkHash,
          proposal.name,
          proposal.reason,
          graph.finish,
          model.finish,
          JSON.stringify(proposal.changes),
          JSON.stringify(results),
        ],
      );
      const { id } = saved.rows[0];
      await audit(db, ac.company_id, p, user.id, "planning.scenario.saved", id);
      return { id };
    });
  }
  @Get("scenarios/:scenario")
  async scenario(
    @Req() req: IncomingMessage,
    @Param("p") p: string,
    @Param("scenario") scenario: string,
  ) {
    const user = await identity(req);
    z.uuid().parse(scenario);
    return transaction(async (db) => {
      await projectAccess(db, p, user.id, true);
      const result = await db.query(
        `SELECT s.id,s.name,s.reason,s.network_hash,s.original_finish::text,s.simulated_finish::text,s.changes,s.results,s.recorded_at,u.name author
        FROM schedule_scenarios s JOIN "user" u ON u.id=s.actor WHERE s.project_id=$1 AND s.id=$2`,
        [p, scenario],
      );
      if (!result.rowCount)
        throw new NotFoundException("Scenario unavailable.");
      return result.rows[0];
    });
  }
  @Post("baselines")
  async submitBaseline(
    @Req() req: IncomingMessage,
    @Param("p") p: string,
    @Body() raw: unknown,
  ) {
    const u = await identity(req),
      v = baselineRequest.parse(raw);
    return transaction(async (db) => {
      const ac = await projectAccess(db, p, u.id, true);
      await lockNetwork(db, p);
      const previous = (
        await db.query(
          "SELECT version,name,reason,network_hash FROM schedule_baselines WHERE project_id=$1 AND actor=$2 AND operation=$3",
          [p, u.id, v.operation],
        )
      ).rows[0];
      if (previous) {
        if (
          previous.network_hash !== v.networkHash ||
          previous.name !== v.name ||
          previous.reason !== v.reason
        )
          throw new ConflictException(
            "Baseline retry differs from the original submission.",
          );
        return { version: previous.version };
      }
      const graph = await snapshot(db, p);
      if (!graph.finish)
        throw new BadRequestException("Schedule an activity first.");
      if (graph.networkHash !== v.networkHash)
        throw new ConflictException(
          "Schedule changed. Refresh before submitting a baseline.",
        );
      const duplicate = await db.query(
        `SELECT 1 FROM schedule_baselines b LEFT JOIN schedule_baseline_reviews r USING(project_id,version)
        WHERE b.project_id=$1 AND b.network_hash=$2 AND r.decision IS DISTINCT FROM 'returned'`,
        [p, graph.networkHash],
      );
      if (duplicate.rowCount)
        throw new ConflictException(
          "This schedule already has a pending or approved baseline.",
        );
      const dates = new Map(graph.dates.map((d) => [d.code, d]));
      const frozen = graph.activities.map((a) => ({
        ...a,
        ...dates.get(a.code),
      }));
      const { version } = (
        await db.query(
          `INSERT INTO schedule_baselines(project_id,version,name,reason,actor,operation,network_hash,finish,activities)
        SELECT $1,coalesce(max(version),0)+1,$2,$3,$4,$5,$6,$7,$8 FROM schedule_baselines WHERE project_id=$1 RETURNING version`,
          [
            p,
            v.name,
            v.reason,
            u.id,
            v.operation,
            graph.networkHash,
            graph.finish,
            JSON.stringify(frozen),
          ],
        )
      ).rows[0];
      await audit(
        db,
        ac.company_id,
        p,
        u.id,
        "planning.baseline.submitted",
        v.operation,
        version,
      );
      return { version };
    });
  }
  @Post("baselines/reviews")
  async reviewBaseline(
    @Req() req: IncomingMessage,
    @Param("p") p: string,
    @Body() raw: unknown,
  ) {
    const u = await identity(req),
      v = baselineDecision.parse(raw);
    return transaction(async (db) => {
      const ac = await projectAccess(db, p, u.id, true);
      await lockNetwork(db, p);
      const baseline = (
        await db.query(
          `SELECT b.actor,b.network_hash,r.actor reviewer,r.operation,r.reason,r.decision
        FROM schedule_baselines b LEFT JOIN schedule_baseline_reviews r USING(project_id,version)
        WHERE b.project_id=$1 AND b.version=$2`,
          [p, v.version],
        )
      ).rows[0];
      if (!baseline) throw new NotFoundException("Baseline unavailable.");
      if (baseline.actor === u.id)
        throw new ForbiddenException(
          "Another project manager must review this baseline.",
        );
      if (baseline.decision) {
        if (
          baseline.reviewer !== u.id ||
          baseline.operation !== v.operation ||
          baseline.decision !== v.decision ||
          baseline.reason !== v.reason
        )
          throw new ConflictException("This baseline was already reviewed.");
        return { version: v.version, decision: v.decision };
      }
      if (
        v.decision === "approved" &&
        (await snapshot(db, p)).networkHash !== baseline.network_hash
      )
        throw new ConflictException(
          "Schedule changed. Return this baseline and submit the current plan.",
        );
      await db.query(
        `INSERT INTO schedule_baseline_reviews(project_id,version,submitted_by,actor,operation,decision,reason)
        VALUES($1,$2,$3,$4,$5,$6,$7)`,
        [p, v.version, baseline.actor, u.id, v.operation, v.decision, v.reason],
      );
      await audit(
        db,
        ac.company_id,
        p,
        u.id,
        "planning.baseline." + v.decision,
        v.operation,
        v.version,
      );
      return { version: v.version, decision: v.decision };
    });
  }
  @Get() async network(@Req() req: IncomingMessage, @Param("p") p: string) {
    const u = await identity(req);
    return transaction(async (db) => {
      await db.query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ");
      const ac = await projectAccess(db, p, u.id);
      const graph = await snapshot(db, p),
        tasks = (
          await db.query(
            "SELECT id,name FROM tasks WHERE project_id=$1 ORDER BY name,id",
            [p],
          )
        ).rows;
      const history = (
        await db.query(
          `SELECT a.code,a.revision,a.name,a.task_id,a.calendar_code,a.calendar_revision,a.earliest_start::text,a.duration,a.predecessors,a.reason,a.recorded_at,u.name author
   FROM activity_revisions a JOIN "user" u ON u.id=a.actor WHERE a.project_id=$1 ORDER BY a.recorded_at DESC,a.code,a.revision DESC`,
          [p],
        )
      ).rows;
      const baselines = (
        await db.query(
          `SELECT b.version,b.name,b.reason,b.network_hash,b.finish::text,b.activities,b.recorded_at,u.name author,
        coalesce(r.decision,'pending') status,r.reason review_reason,r.recorded_at reviewed_at,v.name reviewer,
        ($2 AND b.actor<>$3 AND r.decision IS NULL) can_review
        FROM schedule_baselines b JOIN "user" u ON u.id=b.actor
        LEFT JOIN schedule_baseline_reviews r USING(project_id,version) LEFT JOIN "user" v ON v.id=r.actor
        WHERE b.project_id=$1 AND ($2 OR r.decision='approved') ORDER BY b.version DESC`,
          [p, ac.role === "manager", u.id],
        )
      ).rows;
      const scenarios =
        ac.role === "manager"
          ? (
              await db.query(
                "SELECT id,name,original_finish::text,simulated_finish::text FROM schedule_scenarios WHERE project_id=$1 ORDER BY recorded_at DESC,id",
                [p],
              )
            ).rows
          : [];
      return {
        ...graph,
        delays: (
          await db.query(
            `SELECT s.reference,s.revision,s.baseline,s.activity,s.activity_revision,s.baseline_finish::text,s.scheduled_finish::text,
          s.scheduled_finish-s.baseline_finish AS finish_variance,s.started::text,s.observed_through::text,s.observed_through-s.started+1 AS observed_days,
          s.status,s.cause,s.follow_up_owner,s.document_id,s.document_revision,d.name document_name,s.reason,u.name author,s.recorded_at
          FROM schedule_delay_revisions s JOIN documents d ON d.id=s.document_id AND d.audience='project' JOIN "user" u ON u.id=s.actor
          WHERE s.project_id=$1 ORDER BY s.reference,s.revision DESC`,
            [p],
          )
        ).rows,
        delayDocuments:
          ac.role === "manager"
            ? (
                await db.query(
                  `SELECT d.id,d.name,r.revision FROM documents d JOIN document_revisions r ON r.document_id=d.id
          WHERE d.project_id=$1 AND d.audience='project' ORDER BY d.name,r.revision DESC`,
                  [p],
                )
              ).rows
            : [],
        scenarios,
        tasks,
        history,
        baselines,
        manager: ac.role === "manager",
      };
    });
  }
  @Post() async save(
    @Req() req: IncomingMessage,
    @Param("p") p: string,
    @Body() raw: unknown,
  ) {
    const u = await identity(req),
      { operation, ...v } = update.parse(raw);
    v.predecessors.sort();
    const hash = createHash("sha256").update(JSON.stringify(v)).digest("hex");
    return transaction(async (db) => {
      const ac = await projectAccess(db, p, u.id, true);
      await lockNetwork(db, p);
      const old = (
        await db.query(
          "SELECT code,revision,fingerprint FROM activity_revisions WHERE project_id=$1 AND actor=$2 AND operation=$3",
          [p, u.id, operation],
        )
      ).rows[0];
      if (old) {
        if (old.fingerprint !== hash)
          throw new ConflictException(
            "Activity retry differs from the original change.",
          );
        return { code: old.code, revision: old.revision };
      }
      const revision = v.expectedRevision + 1;
      try {
        await db.query(
          `INSERT INTO activity_revisions(project_id,code,revision,name,task_id,calendar_code,calendar_revision,earliest_start,duration,predecessors,reason,actor,operation,fingerprint)
     VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)`,
          [
            p,
            v.code,
            revision,
            v.name,
            v.task,
            v.calendar,
            v.calendarRevision,
            v.earliestStart,
            v.duration,
            v.predecessors,
            v.reason,
            u.id,
            operation,
            hash,
          ],
        );
      } catch (e) {
        const issue = e as { code?: string; message?: string };
        if (
          issue.code === "23505" &&
          issue.message === "Activity revision changed"
        )
          throw new ConflictException(
            "The activity has changed. Refresh the schedule before editing.",
          );
        if (
          issue.code === "23514" &&
          [
            "Invalid project predecessor",
            "Activity dependencies form a cycle",
            "Linked activities require the same planning time zone",
          ].includes(issue.message ?? "")
        )
          throw new BadRequestException(issue.message);
        throw e;
      }
      try {
        await snapshot(db, p);
      } catch (e) {
        if (
          e instanceof Error &&
          e.message === "Schedule dates fall outside years 0001 through 9999."
        )
          throw new BadRequestException(e.message);
        throw e;
      }
      await audit(
        db,
        ac.company_id,
        p,
        u.id,
        "planning.activity.revised",
        operation,
        revision,
        { code: v.code },
      );
      return { code: v.code, revision };
    });
  }
}
