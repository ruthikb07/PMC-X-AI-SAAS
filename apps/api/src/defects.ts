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
  Req,
  StreamableFile,
} from "@nestjs/common";
import { createHash } from "node:crypto";
import type { IncomingMessage } from "node:http";
import { id } from "../../../packages/contracts/input.ts";
import { defectInput } from "../../../packages/contracts/defects.ts";
import { audit, identity, projectCapability, transaction } from "./access.ts";
import { readPhoto, saveDrawing } from "./storage.ts";

const visible = "project_id=$1 AND (actor=$2 OR responsible=$2 OR $3)";
@Controller("v1/projects/:p/defects")
export class DefectsController {
  @Get() async register(@Req() req: IncomingMessage, @Param("p") p: string) {
    const user = await identity(req);
    return transaction(async (db) => {
      await db.query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ");
      const ac = await projectCapability(db, p, user.id, "quality", true),
        manager = hasCapability(ac.role, "quality");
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
      const records = (
        await db.query(
          `SELECT id,title,description,severity,observed_on::text,location_id,location,package_id,work_package,observer,actor=$2 own,
   photo_hash,case_id,case_reference,case_status,responsible_name,current_due::text FROM field_defect_register WHERE ${visible}
   ORDER BY observed_on DESC,reported_at DESC,id`,
          [p, user.id, manager],
        )
      ).rows;
      return { manager, locations, packages, records };
    });
  }
  @Post() async submit(
    @Req() req: IncomingMessage,
    @Param("p") p: string,
    @Body() raw: unknown,
  ) {
    const user = await identity(req),
      v = defectInput.parse(raw);
    const fingerprint = createHash("sha256")
      .update(JSON.stringify(v))
      .digest("hex");
    return transaction(async (db) => {
      const ac = await projectCapability(db, p, user.id, "quality", true);
      await db.query(
        "SELECT pg_advisory_xact_lock(hashtextextended($1::uuid::text || $2 || $3::uuid::text,47))",
        [p, user.id, v.operation],
      );
      const old = (
        await db.query(
          "SELECT id,fingerprint FROM field_defects WHERE project_id=$1 AND actor=$2 AND operation=$3",
          [p, user.id, v.operation],
        )
      ).rows[0];
      if (old) {
        if (old.fingerprint !== fingerprint)
          throw new ConflictException(
            "This retry changed the original defect.",
          );
        return { id: old.id };
      }
      if (
        !(
          await db.query(
            `SELECT 1 FROM locations l JOIN packages k ON k.project_id=l.project_id
    WHERE l.project_id=$1 AND l.id=$2 AND k.id=$3 AND $4::date<=((now() AT TIME ZONE 'UTC')+$5::int*interval '1 minute')::date`,
            [p, v.location, v.package, v.day, v.offsetMinutes ?? 0],
          )
        ).rowCount
      )
        throw new BadRequestException(
          "Check the project location, work package and observation date.",
        );
      const file = await saveDrawing(p, v.photo);
      const row = (
        await db.query(
          `INSERT INTO field_defects(project_id,location_id,package_id,title,description,severity,observed_on,photo_key,photo_hash,actor,operation,fingerprint,offset_minutes)
    VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) RETURNING id`,
          [
            p,
            v.location,
            v.package,
            v.title,
            v.description,
            v.severity,
            v.day,
            file.key,
            file.hash,
            user.id,
            v.operation,
            fingerprint,
            v.offsetMinutes ?? 0,
          ],
        )
      ).rows[0];
      await audit(db, ac.company_id, p, user.id, "defect.reported", row.id);
      return row;
    });
  }
  @Get(":d/photo") async photo(
    @Req() req: IncomingMessage,
    @Param("p") p: string,
    @Param("d") d: string,
  ) {
    const user = await identity(req);
    id.parse(d);
    const key = await transaction(async (db) => {
      const ac = await projectCapability(db, p, user.id, "quality", true);
      const row = (
        await db.query(
          "SELECT photo_key FROM field_defect_register WHERE " +
            visible +
            " AND id=$4",
          [p, user.id, hasCapability(ac.role, "quality"), d],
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
