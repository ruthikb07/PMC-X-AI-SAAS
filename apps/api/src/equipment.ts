import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  ForbiddenException,
  Get,
  Param,
  Post,
  Query,
  Req,
} from "@nestjs/common";
import { createHash } from "node:crypto";
import type { IncomingMessage } from "node:http";
import type { PoolClient } from "pg";
import { z } from "zod";
import { audit, identity, projectAccess, transaction } from "./access.ts";
import { code, lockNetwork, update } from "./schedule-network.ts";
const date = update.shape.earliestStart;
const change = z.strictObject({
  reason: update.shape.reason,
  operation: z.uuid(),
  expectedRevision: update.shape.expectedRevision,
});
const assetInput = change.extend({
  asset: code,
  name: update.shape.name,
  pool: code,
  effectiveOn: date,
  active: z.boolean(),
});
const shiftInput = change
  .extend({
    reference: code,
    asset: code,
    assetRevision: z.int().positive(),
    day: date,
    start: z.int().min(0).max(1439),
    end: z.int().min(0).max(1440),
    startOffset: z.int().min(-840).max(840).optional(),
    endOffset: z.int().min(-840).max(840).optional(),
    running: z.int().min(0).max(2880),
    idle: z.int().min(0).max(2880),
    down: z.int().min(0).max(2880),
    downtimeReason: z.string().trim().max(600),
    booking: z
      .strictObject({ reference: code, revision: z.int().positive() })
      .nullable(),
  })
  .refine(
    (v) => v.down > 0 === !!v.downtimeReason,
    "Give a downtime reason when the machine was down.",
  );
const voidInput = change.extend({ reference: code });
async function replay(
  db: PoolClient,
  p: string,
  u: string,
  operation: string,
  body: unknown,
  kind: "asset" | "shift",
) {
  const fingerprint = createHash("sha256")
    .update(JSON.stringify(body))
    .digest("hex");
  const sql =
    kind === "asset"
      ? "SELECT asset AS reference,revision,fingerprint FROM equipment_assets"
      : "SELECT reference,revision,fingerprint FROM equipment_shifts";
  const old = (
    await db.query(sql + " WHERE project_id=$1 AND actor=$2 AND operation=$3", [
      p,
      u,
      operation,
    ])
  ).rows[0];
  if (old && old.fingerprint !== fingerprint)
    throw new ConflictException(
      "This operation already recorded a different change.",
    );
  return {
    fingerprint,
    saved: old ? { reference: old.reference, revision: old.revision } : null,
  };
}
async function checkShift(
  db: PoolClient,
  p: string,
  reference: string,
  expected: number,
  u: string,
  manager: boolean,
) {
  const last = (
    await db.query(
      "SELECT revision,actor,voided FROM current_equipment_shifts WHERE project_id=$1 AND reference=$2",
      [p, reference],
    )
  ).rows[0];
  if ((last?.revision ?? 0) !== expected)
    throw new ConflictException("Shift changed. Refresh before recording.");
  if (last && last.actor !== u && !manager)
    throw new ForbiddenException(
      "A manager or the last recorder must correct this shift.",
    );
  return last;
}
@Controller("v1/projects/:p/equipment")
export class EquipmentController {
  @Get() async register(
    @Req() req: IncomingMessage,
    @Param("p") p: string,
    @Query("day") raw: string,
  ) {
    const u = await identity(req),
      day = date.parse(raw);
    return transaction(async (db) => {
      await db.query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ");
      const ac = await projectAccess(db, p, u.id);
      const pools = (
        await db.query(
          "SELECT DISTINCT ON(code) code,name FROM planning_resources WHERE project_id=$1 AND kind='equipment' ORDER BY code,revision DESC",
          [p],
        )
      ).rows;
      const assets = (
        await db.query(
          "SELECT DISTINCT ON(asset) asset,name,pool,revision,active,effective_on::text FROM equipment_assets WHERE project_id=$1 AND effective_on<=$2 ORDER BY asset,effective_on DESC,revision DESC",
          [p, day],
        )
      ).rows;
      const roster =
        ac.role === "manager"
          ? (
              await db.query(
                `SELECT a.asset,a.name,a.pool,a.revision,a.active,a.effective_on::text,a.reason,u.name author FROM equipment_assets a JOIN "user" u ON u.id=a.actor WHERE project_id=$1 ORDER BY a.asset,a.revision DESC`,
                [p],
              )
            ).rows
          : [];
      const shifts = (
        await db.query(
          `SELECT s.reference,s.revision,s.asset,a.name,s.asset_revision,s.pool,s.start_minute,s.end_minute,s.start_offset,s.end_offset,s.running,s.idle,s.down,
 s.downtime_reason,s.booking,s.booking_revision,s.voided,s.reason,u.name author,(s.actor=$3 OR $4) can_edit FROM equipment_shifts s
 JOIN equipment_assets a ON (a.project_id,a.asset,a.revision)=(s.project_id,s.asset,s.asset_revision) JOIN "user" u ON u.id=s.actor
 WHERE s.project_id=$1 AND s.work_date=$2 ORDER BY s.reference,s.revision DESC`,
          [p, day, u.id, ac.role === "manager"],
        )
      ).rows;
      const bookings = (
        await db.query(
          `SELECT b.reference,b.revision,b.resource AS pool,b.activity,b.quantity FROM current_planning_allocations b
 JOIN planning_resources r ON (r.project_id,r.code,r.revision)=(b.project_id,b.resource,b.resource_revision)
 WHERE b.project_id=$1 AND r.kind='equipment' AND b.status='reserved' AND $2::date=ANY(b.work_days) ORDER BY reference`,
          [p, day],
        )
      ).rows;
      const summary = (
        await db.query(
          `WITH actual AS(SELECT pool,count(distinct asset)::int machines,sum(running)::int running,sum(idle)::int idle,sum(down)::int down
 FROM current_equipment_shifts WHERE project_id=$1 AND work_date=$2 AND NOT voided GROUP BY pool),
 plan AS(SELECT d.resource pool,d.reserved FROM planning_resource_demand d WHERE d.project_id=$1 AND d.day=$2 AND EXISTS(SELECT 1 FROM planning_resources r WHERE r.project_id=$1 AND r.code=d.resource AND r.kind='equipment'))
 SELECT pool,coalesce(reserved,0) reserved,coalesce(machines,0) machines,coalesce(running,0) running,coalesce(idle,0) idle,coalesce(down,0) down,
 round(100.0*running/nullif(running+idle+down,0),1)::text utilization FROM plan FULL JOIN actual USING(pool) ORDER BY pool`,
          [p, day],
        )
      ).rows;
      return {
        day,
        manager: ac.role === "manager",
        pools,
        assets,
        roster,
        shifts,
        bookings,
        summary,
      };
    });
  }
  @Post("assets") async asset(
    @Req() req: IncomingMessage,
    @Param("p") p: string,
    @Body() raw: unknown,
  ) {
    const u = await identity(req),
      { operation, ...v } = assetInput.parse(raw);
    return transaction(async (db) => {
      const ac = await projectAccess(db, p, u.id, true);
      await lockNetwork(db, p);
      const { saved, fingerprint } = await replay(
        db,
        p,
        u.id,
        operation,
        v,
        "asset",
      );
      if (saved) return saved;
      const pool = (
        await db.query(
          "SELECT revision FROM planning_resources WHERE project_id=$1 AND code=$2 AND kind='equipment' AND effective_from<=$3 ORDER BY effective_from DESC,revision DESC LIMIT 1",
          [p, v.pool, v.effectiveOn],
        )
      ).rows[0];
      if (!pool)
        throw new BadRequestException(
          "Choose an equipment pool effective by this date.",
        );
      const rev = v.expectedRevision + 1;
      await db.query(
        "INSERT INTO equipment_assets(project_id,asset,revision,name,pool,pool_revision,effective_on,active,reason,actor,operation,fingerprint) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)",
        [
          p,
          v.asset,
          rev,
          v.name,
          v.pool,
          pool.revision,
          v.effectiveOn,
          v.active,
          v.reason,
          u.id,
          operation,
          fingerprint,
        ],
      );
      await audit(
        db,
        ac.company_id,
        p,
        u.id,
        "equipment.asset.revised",
        operation,
        rev,
        { asset: v.asset },
      );
      return { reference: v.asset, revision: rev };
    });
  }
  @Post("shifts") async shift(
    @Req() req: IncomingMessage,
    @Param("p") p: string,
    @Body() raw: unknown,
  ) {
    const u = await identity(req),
      { operation, ...v } = shiftInput.parse(raw);
    return transaction(async (db) => {
      const ac = await projectAccess(db, p, u.id);
      await lockNetwork(db, p);
      const { saved, fingerprint } = await replay(
        db,
        p,
        u.id,
        operation,
        v,
        "shift",
      );
      if (saved) return saved;
      await checkShift(
        db,
        p,
        v.reference,
        v.expectedRevision,
        u.id,
        ac.role === "manager",
      );
      const asset = (
        await db.query(
          "SELECT revision,pool,active FROM equipment_assets WHERE project_id=$1 AND asset=$2 AND effective_on<=$3 ORDER BY effective_on DESC,revision DESC LIMIT 1",
          [p, v.asset, v.day],
        )
      ).rows[0];
      if (!asset || !asset.active || asset.revision !== v.assetRevision)
        throw new ConflictException(
          "Asset availability changed. Refresh the register.",
        );
      const revision = v.expectedRevision + 1;
      await db.query(
        `INSERT INTO equipment_shifts(project_id,reference,revision,asset,asset_revision,pool,work_date,start_minute,end_minute,running,idle,down,downtime_reason,booking,booking_revision,voided,reason,actor,operation,fingerprint,start_offset,end_offset)
 VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,false,$16,$17,$18,$19,$20,$21)`,
        [
          p,
          v.reference,
          revision,
          v.asset,
          v.assetRevision,
          asset.pool,
          v.day,
          v.start,
          v.end,
          v.running,
          v.idle,
          v.down,
          v.downtimeReason,
          v.booking?.reference ?? null,
          v.booking?.revision ?? null,
          v.reason,
          u.id,
          operation,
          fingerprint,
          v.startOffset ?? null,
          v.endOffset ?? null,
        ],
      );
      await audit(
        db,
        ac.company_id,
        p,
        u.id,
        "equipment.shift.recorded",
        operation,
        revision,
        { asset: v.asset, reference: v.reference },
      );
      return { reference: v.reference, revision };
    }).catch((e: unknown) => {
      switch ((e as { code?: string }).code) {
        case "P4001":
          throw new ConflictException(
            "This machine already has a shift during that time.",
          );
        case "P4002":
          throw new BadRequestException(
            "Check the time and UTC offset against the machine's time zone.",
          );
        case "P4003":
          throw new BadRequestException(
            "The machine shift must have ended before it can be recorded.",
          );
        case "P4004":
          throw new BadRequestException(
            "Choose a reservation for this equipment pool and work date.",
          );
        case "P4005":
          throw new BadRequestException(
            "Operating, idle and downtime minutes must cover the elapsed shift exactly.",
          );
        default:
          throw e;
      }
    });
  }
  @Post("void") async withdraw(
    @Req() req: IncomingMessage,
    @Param("p") p: string,
    @Body() raw: unknown,
  ) {
    const u = await identity(req),
      { operation, ...v } = voidInput.parse(raw);
    return transaction(async (db) => {
      const ac = await projectAccess(db, p, u.id);
      await lockNetwork(db, p);
      const { saved, fingerprint } = await replay(
        db,
        p,
        u.id,
        operation,
        v,
        "shift",
      );
      if (saved) return saved;
      const prior = await checkShift(
        db,
        p,
        v.reference,
        v.expectedRevision,
        u.id,
        ac.role === "manager",
      );
      if (!prior || prior.voided)
        throw new BadRequestException("Choose a current shift to void.");
      const revision = v.expectedRevision + 1;
      await db.query(
        `INSERT INTO equipment_shifts(project_id,reference,revision,asset,asset_revision,pool,work_date,start_minute,end_minute,running,idle,down,downtime_reason,booking,booking_revision,voided,reason,actor,operation,fingerprint,start_offset,end_offset)
 SELECT project_id,reference,$3,asset,asset_revision,pool,work_date,start_minute,end_minute,running,idle,down,downtime_reason,booking,booking_revision,true,$4,$5,$6,$7,start_offset,end_offset FROM current_equipment_shifts WHERE project_id=$1 AND reference=$2`,
        [p, v.reference, revision, v.reason, u.id, operation, fingerprint],
      );
      await audit(
        db,
        ac.company_id,
        p,
        u.id,
        "equipment.shift.voided",
        operation,
        revision,
        { reference: v.reference },
      );
      return { reference: v.reference, revision };
    });
  }
}
