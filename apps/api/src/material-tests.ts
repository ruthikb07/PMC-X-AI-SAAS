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
} from "@nestjs/common";
import { createHash } from "node:crypto";
import type { IncomingMessage } from "node:http";
import type { PoolClient } from "pg";
import { id } from "../../../packages/contracts/input.ts";
import { inspectionReview } from "../../../packages/contracts/inspections.ts";
import {
  sampleInput,
  resultInput,
} from "../../../packages/contracts/material-tests.ts";
import { audit, identity, projectCapability, transaction } from "./access.ts";

async function retry(
  db: PoolClient,
  table: "material_samples" | "material_lab_results",
  p: string,
  actor: string,
  operation: string,
  content: unknown,
) {
  await db.query(
    "SELECT pg_advisory_xact_lock(hashtextextended($1::uuid::text || $2 || $3::uuid::text,45))",
    [p, actor, operation],
  );
  const fingerprint = createHash("sha256")
    .update(JSON.stringify(content))
    .digest("hex");
  const old = (
    await db.query(
      "SELECT id,fingerprint FROM " +
        table +
        " WHERE project_id=$1 AND actor=$2 AND operation=$3",
      [p, actor, operation],
    )
  ).rows[0];
  if (old && old.fingerprint !== fingerprint)
    throw new ConflictException("Retry content changed.");
  return { fingerprint, existing: old ? { id: old.id } : null };
}
@Controller("v1/projects/:p/material-tests")
export class MaterialTestsController {
  @Get() async register(@Req() req: IncomingMessage, @Param("p") p: string) {
    const u = await identity(req);
    return transaction(async (db) => {
      await db.query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ");
      const ac = await projectCapability(db, p, u.id, "quality", true);
      const lots = (
        await db.query(
          "SELECT receipt_id,material_id,batch,delivery_reference,delivery_on::text,code,name,revision,specification,order_number,supplier FROM material_sample_sources WHERE project_id=$1 ORDER BY delivery_on DESC,receipt_id,code,batch",
          [p],
        )
      ).rows;
      const samples = (
        await db.query(
          'SELECT s.id,receipt_id,material_id,batch,material_revision,reference,sampled_on::text,method,unit,criteria_source,lower_bound,upper_bound,u.name author FROM material_samples s JOIN "user" u ON u.id=s.actor WHERE s.project_id=$1 ORDER BY s.created_at DESC,s.id',
          [p],
        )
      ).rows;
      const results = (
        await db.query(
          `SELECT r.id,r.sample_id,r.revision,r.measured,r.tested_on::text,r.laboratory,r.document_id,r.document_revision,d.name document_name,e.digest,r.finding,u.name author,r.actor=$2 own,v.decision,v.reason,m.name reviewer FROM material_lab_findings r
      JOIN documents d ON d.id=r.document_id JOIN document_revisions e ON (e.document_id,e.revision)=(r.document_id,r.document_revision)
      JOIN "user" u ON u.id=r.actor LEFT JOIN material_lab_reviews v ON v.result_id=r.id LEFT JOIN "user" m ON m.id=v.actor WHERE r.project_id=$1 ORDER BY r.sample_id,r.revision DESC`,
          [p, u.id],
        )
      ).rows;
      const documents = (
        await db.query(
          "SELECT d.id,d.name,r.revision FROM documents d JOIN document_revisions r ON r.document_id=d.id WHERE d.project_id=$1 AND d.audience='project' ORDER BY d.name,r.revision DESC",
          [p],
        )
      ).rows;
      return {
        manager: hasCapability(ac.role, "quality"),
        lots,
        samples,
        results,
        documents,
      };
    });
  }
  @Post("samples") async sample(
    @Req() req: IncomingMessage,
    @Param("p") p: string,
    @Body() raw: unknown,
  ) {
    const u = await identity(req),
      v = sampleInput.parse(raw);
    return transaction(async (db) => {
      const ac = await projectCapability(db, p, u.id, "quality", true);
      const { existing, fingerprint } = await retry(
        db,
        "material_samples",
        p,
        u.id,
        v.operation,
        v,
      );
      if (existing) return existing;
      const row = (
        await db.query(
          `INSERT INTO material_samples(project_id,receipt_id,material_id,batch,material_revision,reference,sampled_on,method,unit,criteria_source,lower_bound,upper_bound,actor,operation,fingerprint)
      SELECT project_id,receipt_id,material_id,batch,revision,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14 FROM material_sample_sources WHERE project_id=$1 AND receipt_id=$2 AND material_id=$3 AND batch=$4 RETURNING id`,
          [
            p,
            v.receipt,
            v.material,
            v.batch,
            v.reference,
            v.sampledOn,
            v.method,
            v.unit,
            v.criteriaSource,
            v.lower,
            v.upper,
            u.id,
            v.operation,
            fingerprint,
          ],
        )
      ).rows[0];
      if (!row)
        throw new BadRequestException(
          "Choose a delivered batch in this project.",
        );
      await audit(db, ac.company_id, p, u.id, "material.sampled", row.id);
      return row;
    });
  }
  @Post("samples/:s/results") async result(
    @Req() req: IncomingMessage,
    @Param("p") p: string,
    @Param("s") sample: string,
    @Body() raw: unknown,
  ) {
    const u = await identity(req),
      v = resultInput.parse(raw);
    id.parse(sample);
    return transaction(async (db) => {
      const ac = await projectCapability(db, p, u.id, "quality", true);
      const { existing, fingerprint } = await retry(
        db,
        "material_lab_results",
        p,
        u.id,
        v.operation,
        [sample, v],
      );
      if (existing) return existing;
      if (
        !(
          await db.query(
            "SELECT id FROM material_samples WHERE project_id=$1 AND id=$2 FOR UPDATE",
            [p, sample],
          )
        ).rowCount
      )
        throw new NotFoundException();
      const latest = (
        await db.query(
          "SELECT r.revision,v.decision FROM material_lab_results r LEFT JOIN material_lab_reviews v ON v.result_id=r.id WHERE r.project_id=$1 AND r.sample_id=$2 ORDER BY r.revision DESC LIMIT 1",
          [p, sample],
        )
      ).rows[0];
      if (
        (latest?.revision ?? 0) !== v.expectedRevision ||
        (latest && latest.decision !== "returned")
      )
        throw new ConflictException(
          "Refresh the sample. Only a returned result can be corrected.",
        );
      const revision = v.expectedRevision + 1;
      const row = (
        await db.query(
          "INSERT INTO material_lab_results(project_id,sample_id,revision,measured,tested_on,laboratory,document_id,document_revision,actor,operation,fingerprint) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING id",
          [
            p,
            sample,
            revision,
            v.measured,
            v.testedOn,
            v.laboratory,
            v.document,
            v.documentRevision,
            u.id,
            v.operation,
            fingerprint,
          ],
        )
      ).rows[0];
      await audit(
        db,
        ac.company_id,
        p,
        u.id,
        "material.result.submitted",
        row.id,
        revision,
      );
      return row;
    });
  }
  @Post("results/:r/review") async review(
    @Req() req: IncomingMessage,
    @Param("p") p: string,
    @Param("r") result: string,
    @Body() raw: unknown,
  ) {
    const u = await identity(req),
      v = inspectionReview.parse(raw);
    id.parse(result);
    return transaction(async (db) => {
      const ac = await projectCapability(db, p, u.id, "quality");
      const row = (
        await db.query(
          "SELECT actor FROM material_lab_results WHERE project_id=$1 AND id=$2 FOR UPDATE",
          [p, result],
        )
      ).rows[0];
      if (!row) throw new NotFoundException();
      if (row.actor === u.id)
        throw new ForbiddenException(
          "A different manager must review the laboratory result.",
        );
      const prior = (
        await db.query(
          "SELECT actor,decision,reason FROM material_lab_reviews WHERE project_id=$1 AND result_id=$2",
          [p, result],
        )
      ).rows[0];
      if (prior) {
        if (
          prior.actor === u.id &&
          prior.decision === v.decision &&
          prior.reason === v.reason
        )
          return { id: result };
        throw new ConflictException("This result already has a decision.");
      }
      await db.query(
        "INSERT INTO material_lab_reviews(project_id,result_id,actor,decision,reason) VALUES($1,$2,$3,$4,$5)",
        [p, result, u.id, v.decision, v.reason],
      );
      await audit(
        db,
        ac.company_id,
        p,
        u.id,
        "material.result." + v.decision,
        result,
      );
      return { id: result };
    });
  }
}
