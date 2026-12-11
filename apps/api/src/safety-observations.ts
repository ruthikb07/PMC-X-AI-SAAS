import { hasCapability } from "../../../packages/contracts/roles.ts";
import {
  BadRequestException,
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
import { id } from "../../../packages/contracts/input.ts";
import {
  safetyObservation,
  observationOffsetMinutes,
  safetyFollowUp,
} from "../../../packages/contracts/safety-observations.ts";
import { audit, identity, projectCapability, transaction } from "./access.ts";
import { qualityOperation } from "./quality-operation.ts";
import { readPhoto, saveDrawing } from "./storage.ts";

const visible = "s.project_id=$1 AND ($3 OR s.actor=$2 OR s.responsible=$2)";
@Controller("v1/projects/:p/safety-observations")
export class SafetyObservationsController {
  @Get() async register(@Req() req: IncomingMessage, @Param("p") p: string) {
    const user = await identity(req);
    return transaction(async (db) => {
      await db.query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ");
      const manager = hasCapability(
        (await projectCapability(db, p, user.id, "quality", true)).role,
        "quality",
      );
      const scope = [p, user.id, manager];
      const records = (
        await db.query(
          `SELECT s.id,s.hazard,s.severity,s.immediate_action,s.observed_at,s.observed_offset_minutes,
        s.photo_hash,s.revision,s.status,s.actor=$2 own,s.responsible=$2 mine,s.due_on::text,s.last_actor<>$2 AND $3 AND s.status='responded' can_review,
        l.name location,k.name work_package,u.name observer,a.name owner
        FROM safety_observation_register s JOIN locations l ON l.id=s.location_id JOIN packages k ON k.id=s.package_id
        JOIN "user" u ON u.id=s.actor LEFT JOIN "user" a ON a.id=s.responsible
        WHERE ${visible} ORDER BY s.observed_at DESC,s.id`,
          scope,
        )
      ).rows;
      const events = (
        await db.query(
          `SELECT e.observation_id,e.revision,e.action,e.note,e.recorded_at,e.due_on::text,
        u.name author,a.name owner,e.document_id,e.document_revision,d.name document_name
        FROM safety_observation_events e JOIN safety_observation_register s ON s.id=e.observation_id
        JOIN "user" u ON u.id=e.actor LEFT JOIN "user" a ON a.id=e.assignee LEFT JOIN documents d ON d.id=e.document_id
        WHERE ${visible} ORDER BY e.observation_id,e.revision`,
          scope,
        )
      ).rows;
      const locations = (
        await db.query(
          "SELECT id,name FROM locations WHERE project_id=$1 ORDER BY name,id",
          [p],
        )
      ).rows;
      const packages = (
        await db.query(
          "SELECT id,name FROM packages WHERE project_id=$1 ORDER BY name,id",
          [p],
        )
      ).rows;
      const members = manager
        ? (
            await db.query(
              'SELECT u.id,u.name FROM members m JOIN "user" u ON u.id=m.user_id WHERE m.project_id=$1 AND m.revoked_at IS NULL ORDER BY u.name,u.id',
              [p],
            )
          ).rows
        : [];
      const documents = (
        await db.query(
          "SELECT d.id,d.name,r.revision FROM documents d JOIN document_revisions r ON r.document_id=d.id WHERE d.project_id=$1 AND d.audience='project' ORDER BY d.name,r.revision DESC",
          [p],
        )
      ).rows;
      return {
        manager,
        records,
        events,
        locations,
        packages,
        members,
        documents,
      };
    });
  }
  @Post() async report(
    @Req() req: IncomingMessage,
    @Param("p") p: string,
    @Body() raw: unknown,
  ) {
    const user = await identity(req),
      v = safetyObservation.parse(raw);
    return transaction(async (db) => {
      const access = await projectCapability(db, p, user.id, "quality", true);
      const op = await qualityOperation(
        db,
        "safety_observations",
        p,
        user.id,
        v.operation,
        v,
      );
      if (op.existing) return op.existing;
      const ok = await db.query(
        "SELECT 1 FROM locations l JOIN packages k ON k.project_id=l.project_id WHERE l.project_id=$1 AND l.id=$2 AND k.id=$3 AND $4::timestamptz<=now()",
        [p, v.location, v.package, v.observedAt],
      );
      if (!ok.rowCount)
        throw new BadRequestException(
          "Check the observation time, project location and work package.",
        );
      const photo = v.photo ? await saveDrawing(p, v.photo) : null;
      const offsetMinutes = observationOffsetMinutes(v.observedAt);
      const row = (
        await db.query(
          `INSERT INTO safety_observations(project_id,location_id,package_id,observed_at,observed_offset_minutes,
        hazard,severity,immediate_action,photo_key,photo_hash,actor,operation,fingerprint) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) RETURNING id`,
          [
            p,
            v.location,
            v.package,
            v.observedAt,
            offsetMinutes,
            v.hazard,
            v.severity,
            v.immediateAction,
            photo?.key,
            photo?.hash,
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
        "safety_observation.reported",
        row.id,
      );
      return row;
    });
  }
  @Get(":observation/photo")
  @Header("Cache-Control", "private, no-store")
  async photo(
    @Req() req: IncomingMessage,
    @Param("p") p: string,
    @Param("observation") observation: string,
  ) {
    const user = await identity(req);
    id.parse(observation);
    const key = await transaction(async (db) => {
      const manager = hasCapability(
        (await projectCapability(db, p, user.id, "quality", true)).role,
        "quality",
      );
      const row = (
        await db.query(
          `SELECT s.photo_key FROM safety_observation_register s WHERE ${visible} AND s.id=$4`,
          [p, user.id, manager, observation],
        )
      ).rows[0];
      if (!row?.photo_key) throw new NotFoundException();
      return row.photo_key as string;
    });
    return new StreamableFile(await readPhoto(key), {
      type: key.endsWith(".png") ? "image/png" : "image/jpeg",
    });
  }
  @Post(":observation/events") async followUp(
    @Req() req: IncomingMessage,
    @Param("p") p: string,
    @Param("observation") observation: string,
    @Body() raw: unknown,
  ) {
    const user = await identity(req),
      v = safetyFollowUp.parse(raw);
    id.parse(observation);
    return transaction(async (db) => {
      const access = await projectCapability(
        db,
        p,
        user.id,
        "quality",
        v.action === "responded",
      );
      const lock = await db.query(
        "SELECT id FROM safety_observations WHERE project_id=$1 AND id=$2 FOR UPDATE",
        [p, observation],
      );
      if (!lock.rowCount) throw new NotFoundException();
      const row = (
        await db.query(
          `SELECT s.status,s.revision,s.responsible,s.last_actor FROM safety_observation_register s WHERE ${visible} AND s.id=$4`,
          [p, user.id, hasCapability(access.role, "quality"), observation],
        )
      ).rows[0];
      if (!row) throw new NotFoundException();
      const op = await qualityOperation(
        db,
        "safety_observation_events",
        p,
        user.id,
        v.operation,
        [observation, v],
      );
      if (op.existing) return op.existing;
      if (row.revision !== v.expectedRevision || row.status === "reviewed")
        throw new ConflictException(
          "Refresh the observation to see its latest decision.",
        );
      if (v.action === "responded" && row.responsible !== user.id)
        throw new ForbiddenException(
          "Only the assigned person can record the response.",
        );
      if (
        (v.action === "reviewed" || v.action === "returned") &&
        row.last_actor === user.id
      )
        throw new ForbiddenException(
          "A different manager must review this response.",
        );
      const revision = row.revision + 1;
      const result = (
        await db.query(
          `INSERT INTO safety_observation_events(project_id,observation_id,revision,action,note,assignee,due_on,
        document_id,document_revision,actor,operation,fingerprint) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) RETURNING id`,
          [
            p,
            observation,
            revision,
            v.action,
            v.note,
            v.action === "assigned" ? v.assignee : null,
            v.action === "assigned" ? v.due : null,
            v.action === "responded" ? v.document : null,
            v.action === "responded" ? v.documentRevision : null,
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
        "safety_observation." + v.action,
        observation,
        revision,
      );
      return result;
    });
  }
}
