import {
  Body,
  ConflictException,
  Controller,
  Get,
  NotFoundException,
  Param,
  Post,
  Req,
} from "@nestjs/common";
import type { IncomingMessage } from "node:http";
import { createHash } from "node:crypto";
import { z } from "zod";
import { identity, transaction, projectCapability, audit } from "./access.ts";

const profile = z.strictObject({
  operation: z.uuid(),
  expectedRevision: z.number().int().min(0).max(2147483646),
  code: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z0-9][A-Z0-9._-]{0,39}$/),
  name: z.string().trim().min(1).max(160),
  trade: z.string().trim().min(1).max(120),
  contact_email: z.union([z.email().max(254), z.literal("")]).default(""),
  active: z.boolean(),
});
const columns =
  "c.id,c.code,r.revision,r.name,r.trade,r.contact_email,r.active,r.recorded_at";
abstract class ProjectDirectory {
  protected abstract readonly kind: "contractor" | "supplier";
  private get source() {
    return ` FROM ${this.kind}s c JOIN ${this.kind}_revisions r ON (r.project_id,r.${this.kind}_id)=(c.project_id,c.id)`;
  }
  @Get() async list(@Req() req: IncomingMessage, @Param("p") p: string) {
    const user = await identity(req);
    return transaction(async (db) => {
      await projectCapability(
        db,
        p,
        user.id,
        this.kind === "supplier" ? "procurement" : "commercial",
      );
      return (
        await db.query(
          "SELECT DISTINCT ON (c.code) " +
            columns +
            this.source +
            " WHERE c.project_id=$1 ORDER BY c.code,r.revision DESC",
          [p],
        )
      ).rows;
    });
  }
  @Get(":id/history") async history(
    @Req() req: IncomingMessage,
    @Param("p") p: string,
    @Param("id") id: string,
  ) {
    const user = await identity(req);
    return transaction(async (db) => {
      await projectCapability(
        db,
        p,
        user.id,
        this.kind === "supplier" ? "procurement" : "commercial",
      );
      const { rows } = await db.query(
        "SELECT " +
          columns +
          this.source +
          " WHERE c.project_id=$1 AND c.id=$2 ORDER BY r.revision DESC",
        [p, z.uuid().parse(id)],
      );
      if (!rows.length) throw new NotFoundException("Profile unavailable.");
      return rows;
    });
  }
  @Post() async record(
    @Req() req: IncomingMessage,
    @Param("p") p: string,
    @Body() body: unknown,
  ) {
    const user = await identity(req);
    const { operation, ...v } = profile.parse(body);
    const fingerprint = createHash("sha256")
      .update(JSON.stringify(v))
      .digest("hex");
    return transaction(async (db) => {
      const access = await projectCapability(
        db,
        p,
        user.id,
        this.kind === "supplier" ? "procurement" : "commercial",
      );
      await db.query(
        "SELECT pg_advisory_xact_lock(hashtextextended($1::uuid::text,$2))",
        [p, this.kind === "supplier" ? 16 : 7],
      );
      const replay = (
        await db.query(
          `SELECT ${this.kind}_id AS id,revision,fingerprint FROM ${this.kind}_revisions WHERE project_id=$1 AND actor=$2 AND operation=$3`,
          [p, user.id, operation],
        )
      ).rows[0];
      if (replay) {
        if (replay.fingerprint !== fingerprint)
          throw new ConflictException(
            "This operation already recorded different profile details.",
          );
        return { id: replay.id, revision: replay.revision };
      }
      const prior = (
        await db.query(
          "SELECT c.id,max(r.revision) AS revision" +
            this.source +
            " WHERE c.project_id=$1 AND c.code=$2 GROUP BY c.id",
          [p, v.code],
        )
      ).rows[0];
      if ((prior?.revision ?? 0) !== v.expectedRevision)
        throw new ConflictException(
          "Profile revision changed. Reload the directory before saving.",
        );
      const id =
        prior?.id ??
        (
          await db.query(
            `INSERT INTO ${this.kind}s(project_id,code) VALUES($1,$2) RETURNING id`,
            [p, v.code],
          )
        ).rows[0].id;
      const revision = v.expectedRevision + 1;
      await db.query(
        `INSERT INTO ${this.kind}_revisions(project_id,${this.kind}_id,revision,name,trade,contact_email,active,actor,operation,fingerprint) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
        [
          p,
          id,
          revision,
          v.name,
          v.trade,
          v.contact_email,
          v.active,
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
        this.kind + ".recorded",
        id,
        revision,
        { code: v.code },
      );
      return { id, revision };
    });
  }
}

@Controller("v1/projects/:p/contractors")
export class ContractorsController extends ProjectDirectory {
  protected readonly kind = "contractor";
}
@Controller("v1/projects/:p/suppliers")
export class SuppliersController extends ProjectDirectory {
  protected readonly kind = "supplier";
}
