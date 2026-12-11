import {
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
import { boqItem } from "./boq-import.ts";
const definition = z
  .strictObject({
    operation: z.uuid(),
    material: z.uuid().optional(),
    expectedRevision: z.number().int().min(0).max(2147483646),
    code: boqItem.shape.code,
    unit: boqItem.shape.unit,
    name: z.string().trim().min(1).max(160),
    category: z.string().trim().min(1).max(100),
    specification: z.string().trim().max(2000),
    active: z.boolean(),
  })
  .refine(
    (v) => Boolean(v.material) === v.expectedRevision > 0,
    "An existing material and its revision are required for changes.",
  );
@Controller("v1/projects/:p/materials")
export class MaterialsController {
  @Get() async list(
    @Req() req: IncomingMessage,
    @Param("p") p: string,
    @Query("active") raw?: string,
  ) {
    const u = await identity(req),
      onlyActive = z.enum(["true", "false"]).optional().parse(raw) === "true";
    return transaction(async (db) => {
      await projectCapability(db, p, u.id, "procurement", true);
      return (
        await db.query(
          "SELECT * FROM current_project_materials WHERE project_id=$1 AND (NOT $2 OR active) ORDER BY code",
          [p, onlyActive],
        )
      ).rows;
    });
  }
  @Get(":id/history") async history(
    @Req() req: IncomingMessage,
    @Param("p") p: string,
    @Param("id") raw: string,
  ) {
    const u = await identity(req),
      id = z.uuid().parse(raw);
    return transaction(async (db) => {
      await projectCapability(db, p, u.id, "procurement", true);
      const history = (
        await db.query(
          `SELECT m.id,m.code,m.unit,r.revision,r.name,r.category,r.specification,r.active,r.recorded_at,u.name author
    FROM materials m JOIN material_revisions r ON (r.project_id,r.material_id)=(m.project_id,m.id)
    JOIN "user" u ON u.id=r.actor WHERE m.project_id=$1 AND m.id=$2 ORDER BY r.revision DESC`,
          [p, id],
        )
      ).rows;
      if (!history.length) throw new NotFoundException("Material unavailable.");
      return history;
    });
  }
  @Post() async save(
    @Req() req: IncomingMessage,
    @Param("p") p: string,
    @Body() body: unknown,
  ) {
    const u = await identity(req),
      { operation, ...v } = definition.parse(body),
      fingerprint = createHash("sha256")
        .update(JSON.stringify(v))
        .digest("hex");
    return transaction(async (db) => {
      const ac = await projectCapability(db, p, u.id, "procurement");
      await db.query(
        "SELECT pg_advisory_xact_lock(hashtextextended($1::uuid::text,14))",
        [p],
      );
      const retry = (
        await db.query(
          "SELECT material_id id,revision,fingerprint FROM material_revisions WHERE project_id=$1 AND actor=$2 AND operation=$3",
          [p, u.id, operation],
        )
      ).rows[0];
      if (retry) {
        if (retry.fingerprint !== fingerprint)
          throw new ConflictException(
            "This operation recorded different material details.",
          );
        return { id: retry.id, revision: retry.revision };
      }
      let id = v.material;
      if (id) {
        const old = (
          await db.query(
            "SELECT code,unit,revision FROM current_project_materials WHERE project_id=$1 AND id=$2",
            [p, id],
          )
        ).rows[0];
        if (!old) throw new NotFoundException("Material unavailable.");
        if (old.code !== v.code || old.unit !== v.unit)
          throw new ConflictException(
            "The material code and stock unit are fixed. Register a separate material for a different unit.",
          );
        if (old.revision !== v.expectedRevision)
          throw new ConflictException(
            "Material revision changed. Reload before saving.",
          );
      } else {
        const item = await db.query(
          "INSERT INTO materials(project_id,code,unit) VALUES($1,$2,$3) ON CONFLICT(project_id,code) DO NOTHING RETURNING id",
          [p, v.code, v.unit],
        );
        if (!item.rowCount)
          throw new ConflictException(
            "This material code already exists in the project.",
          );
        id = item.rows[0].id as string;
      }
      const revision = v.expectedRevision + 1;
      await db.query(
        `INSERT INTO material_revisions(project_id,material_id,revision,name,category,specification,active,actor,operation,fingerprint)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
        [
          p,
          id,
          revision,
          v.name,
          v.category,
          v.specification,
          v.active,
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
        "material.recorded",
        id,
        revision,
        { code: v.code, unit: v.unit },
      );
      return { id, revision };
    });
  }
}
