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
  incidentReport,
  incidentEvent,
} from "../../../packages/contracts/safety-incidents.ts";
import { observationOffsetMinutes } from "../../../packages/contracts/safety-observations.ts";
import { audit, identity, projectCapability, transaction } from "./access.ts";
import { qualityOperation } from "./quality-operation.ts";
import { readPhoto, saveDrawing } from "./storage.ts";

const visible = "i.project_id=$1 AND ($3 OR i.actor=$2 OR i.responsible=$2)";
@Controller("v1/projects/:p/safety-incidents")
export class SafetyIncidentsController {
  @Get() async register(@Req() req: IncomingMessage, @Param("p") p: string) {
    const user = await identity(req);
    return transaction(async (db) => {
      await db.query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ");
      const manager = hasCapability(
          (await projectCapability(db, p, user.id, "quality", true)).role,
          "quality",
        ),
        scope = [p, user.id, manager];
      const incidents = (
        await db.query(
          `SELECT i.id,i.reference,i.category,i.account,i.actual_impact,i.immediate_action,i.photo_hash,
        i.occurred_at,i.offset_minutes,l.name location,k.name work_package,u.name reporter,a.name investigator,i.due_on::text,
        i.status,i.revision,i.actor=$2 own,i.responsible=$2 mine,$3 AND i.status='investigated' AND i.last_actor<>$2 can_review,
        o.id observation_id,o.hazard related_hazard
        FROM safety_incident_register i JOIN locations l ON l.id=i.location_id JOIN packages k ON k.id=i.package_id
        JOIN "user" u ON u.id=i.actor LEFT JOIN "user" a ON a.id=i.responsible
        LEFT JOIN safety_observation_register o ON o.id=i.observation_id AND ($3 OR o.actor=$2 OR o.responsible=$2)
        WHERE ${visible} ORDER BY i.occurred_at DESC,i.reference`,
          scope,
        )
      ).rows;
      const events = (
        await db.query(
          `SELECT e.incident_id,e.action,e.revision,e.note,e.findings,e.corrective_action,e.recorded_at,
        e.due_on::text,e.document_id,e.document_revision,d.name document_name,a.name investigator,u.name author
        FROM safety_incident_events e JOIN safety_incident_register i ON i.id=e.incident_id JOIN "user" u ON u.id=e.actor
        LEFT JOIN "user" a ON a.id=e.investigator LEFT JOIN documents d ON d.id=e.document_id
        WHERE ${visible} ORDER BY e.incident_id,e.revision`,
          scope,
        )
      ).rows;
      const options = async (sql: string) => (await db.query(sql, [p])).rows;
      const observations = (
        await db.query(
          "SELECT id,hazard,location_id,package_id,observed_at,actor=$2 OR coalesce(responsible=$2,false) field_visible FROM safety_observation_register WHERE project_id=$1 AND ($3 OR actor=$2 OR responsible=$2) ORDER BY observed_at DESC,id",
          scope,
        )
      ).rows;
      return {
        manager,
        incidents,
        events,
        observations,
        locations: await options(
          "SELECT id,name FROM locations WHERE project_id=$1 ORDER BY name,id",
        ),
        packages: await options(
          "SELECT id,name FROM packages WHERE project_id=$1 ORDER BY name,id",
        ),
        members: manager
          ? await options(
              'SELECT u.id,u.name FROM members m JOIN "user" u ON u.id=m.user_id WHERE m.project_id=$1 AND m.revoked_at IS NULL ORDER BY u.name,u.id',
            )
          : [],
        documents: await options(
          "SELECT d.id,d.name,r.revision FROM documents d JOIN document_revisions r ON r.document_id=d.id WHERE d.project_id=$1 AND d.audience='project' ORDER BY d.name,r.revision DESC",
        ),
      };
    });
  }
  @Post() async report(
    @Req() req: IncomingMessage,
    @Param("p") p: string,
    @Body() raw: unknown,
  ) {
    const user = await identity(req),
      v = incidentReport.parse(raw);
    return transaction(async (db) => {
      const ac = await projectCapability(db, p, user.id, "quality", true);
      const op = await qualityOperation(
        db,
        "safety_incidents",
        p,
        user.id,
        v.operation,
        v,
      );
      if (op.existing) return op.existing;
      const valid = await db.query(
        "SELECT 1 FROM locations l JOIN packages k ON k.project_id=l.project_id WHERE l.project_id=$1 AND l.id=$2 AND k.id=$3 AND $4::timestamptz<=now()",
        [p, v.location, v.package, v.observedAt],
      );
      if (!valid.rowCount)
        throw new BadRequestException(
          "Check the incident time, location and work package.",
        );
      if (v.observation) {
        const source = await db.query(
          `SELECT 1 FROM safety_observation_register WHERE project_id=$1 AND id=$2 AND ($3 OR actor=$4 OR responsible=$4)
          AND location_id=$5 AND package_id=$6 AND observed_at<=$7::timestamptz`,
          [
            p,
            v.observation,
            hasCapability(ac.role, "quality"),
            user.id,
            v.location,
            v.package,
            v.observedAt,
          ],
        );
        if (!source.rowCount)
          throw new BadRequestException(
            "Choose an accessible earlier observation at the same location and work package.",
          );
      }
      const photo = v.photo ? await saveDrawing(p, v.photo) : null;
      const result = (
        await db.query(
          `INSERT INTO safety_incidents(project_id,reference,category,location_id,package_id,observation_id,
        occurred_at,offset_minutes,account,actual_impact,immediate_action,photo_key,photo_hash,actor,operation,fingerprint)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16) RETURNING id`,
          [
            p,
            v.reference,
            v.category,
            v.location,
            v.package,
            v.observation,
            v.observedAt,
            observationOffsetMinutes(v.observedAt),
            v.account,
            v.actualImpact,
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
        ac.company_id,
        p,
        user.id,
        "safety_incident.reported",
        result.id,
      );
      return result;
    });
  }
  @Get(":incident/photo")
  @Header("Cache-Control", "private, no-store")
  async photo(
    @Req() req: IncomingMessage,
    @Param("p") p: string,
    @Param("incident") incident: string,
  ) {
    const user = await identity(req);
    id.parse(incident);
    const key = await transaction(async (db) => {
      const ac = await projectCapability(db, p, user.id, "quality", true);
      const row = (
        await db.query(
          `SELECT i.photo_key FROM safety_incident_register i WHERE ${visible} AND i.id=$4`,
          [p, user.id, hasCapability(ac.role, "quality"), incident],
        )
      ).rows[0];
      if (!row?.photo_key) throw new NotFoundException();
      return row.photo_key as string;
    });
    return new StreamableFile(await readPhoto(key), {
      type: key.endsWith(".png") ? "image/png" : "image/jpeg",
    });
  }
  @Post(":incident/events") async event(
    @Req() req: IncomingMessage,
    @Param("p") p: string,
    @Param("incident") incident: string,
    @Body() raw: unknown,
  ) {
    const user = await identity(req),
      v = incidentEvent.parse(raw);
    id.parse(incident);
    return transaction(async (db) => {
      const ac = await projectCapability(
        db,
        p,
        user.id,
        "quality",
        v.action === "investigated",
      );
      const locked = await db.query(
        "SELECT id FROM safety_incidents WHERE project_id=$1 AND id=$2 FOR UPDATE",
        [p, incident],
      );
      if (!locked.rowCount) throw new NotFoundException();
      const row = (
        await db.query(
          `SELECT i.status,i.revision,i.last_actor,i.responsible FROM safety_incident_register i WHERE ${visible} AND i.id=$4`,
          [p, user.id, hasCapability(ac.role, "quality"), incident],
        )
      ).rows[0];
      if (!row) throw new NotFoundException();
      const op = await qualityOperation(
        db,
        "safety_incident_events",
        p,
        user.id,
        v.operation,
        [incident, v],
      );
      if (op.existing) return op.existing;
      if (row.revision !== v.expectedRevision || row.status === "reviewed")
        throw new ConflictException(
          "Refresh the incident before recording a decision.",
        );
      if (v.action === "investigated" && row.responsible !== user.id)
        throw new ForbiddenException(
          "Only the appointed investigator can submit findings.",
        );
      if (
        ["reviewed", "returned"].includes(v.action) &&
        row.last_actor === user.id
      )
        throw new ForbiddenException(
          "A different manager must review the investigation.",
        );
      const revision = row.revision + 1;
      const result = (
        await db.query(
          `INSERT INTO safety_incident_events(project_id,incident_id,revision,action,note,investigator,due_on,
        findings,corrective_action,document_id,document_revision,actor,operation,fingerprint)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14) RETURNING id`,
          [
            p,
            incident,
            revision,
            v.action,
            "note" in v ? v.note : null,
            v.action === "assigned" ? v.investigator : null,
            v.action === "assigned" ? v.due : null,
            v.action === "investigated" ? v.findings : null,
            v.action === "investigated" ? v.correctiveAction : null,
            v.action === "investigated" ? v.document : null,
            v.action === "investigated" ? v.documentRevision : null,
            user.id,
            v.operation,
            op.fingerprint,
          ],
        )
      ).rows[0];
      await audit(
        db,
        ac.company_id,
        p,
        user.id,
        "safety_incident." + v.action,
        incident,
        revision,
      );
      return result;
    });
  }
}
