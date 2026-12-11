import { toCents, fromCents } from "../../../packages/contracts/money.ts";
import {
  Body,
  ConflictException,
  ForbiddenException,
  Controller,
  Get,
  NotFoundException,
  Param,
  Post,
  Req,
} from "@nestjs/common";
import { createHash } from "node:crypto";
import type { IncomingMessage } from "node:http";
import type { PoolClient } from "pg";
import { z } from "zod";
import { identity, projectCapability, audit, transaction } from "./access.ts";
import { commitmentSql } from "./budget-commitments.ts";
import { varianceSql } from "./budget-variance.ts";
import { boqItem } from "./boq-import.ts";
import { qualityOperation } from "./quality-operation.ts";

const currencies = ["AED", "EUR", "GBP", "INR", "USD"] as const;
const note = z.string().trim().min(1).max(1600);
const estimateLine = z.strictObject({
  code: boqItem.shape.code,
  revision: z.int().positive(),
  etc: z
    .string()
    .regex(/^\d{1,30}(\.\d{1,2})?$/)
    .nullable(),
  assumption: note,
});
const proposal = z
  .strictObject({
    operation: z.uuid(),
    currency: z.enum(currencies),
    expectedRevision: z.int().nonnegative().max(2147483646),
    basisKey: z.string().regex(/^[a-f0-9]{64}$/),
    assumptions: note,
    document: z.uuid(),
    documentRevision: z.int().positive(),
    lines: z.array(estimateLine).min(1).max(5000),
  })
  .refine(
    (v) => new Set(v.lines.map((l) => l.code)).size === v.lines.length,
    "Each cost code needs exactly one estimate.",
  );
const review = z.strictObject({
  operation: z.uuid(),
  decision: z.enum(["approved", "returned"]),
  reason: note,
});
type Code = { code: string; name: string; revision: number; active: boolean };
type CostLine = {
  code: string;
  name: string;
  actual: string;
  budget: string | null;
  entries: unknown[];
};
type CostGroup = {
  currency: string;
  budgetRevision: number | null;
  budget: string | null;
  actual: string;
  lines: CostLine[];
};
type OrderGroup = { currency: string; committed: string; orders: unknown[] };

async function readBasis(db: PoolClient, p: string) {
  // All source registers are read at the same database snapshot, including on writes.
  const {
    rows: [source],
  } = await db.query(
    `WITH spend AS (${varianceSql}), issued AS (${commitmentSql}),
    codes AS (SELECT DISTINCT ON(code) code,revision,name,active FROM cost_code_revisions
      WHERE project_id=$1 ORDER BY code,revision DESC)
    SELECT (SELECT currencies FROM spend) AS spend,
    coalesce((SELECT jsonb_agg(to_jsonb(i) ORDER BY currency) FROM issued i),'[]'::jsonb) AS issued,
    coalesce((SELECT jsonb_agg(to_jsonb(c) ORDER BY code) FROM codes c),'[]'::jsonb) AS codes`,
    [p],
  );
  const codes = source.codes as Code[];
  const byCode = new Map(codes.map((c) => [c.code, c]));
  const bases = currencies.map((currency) => {
    const spend = (source.spend as CostGroup[]).find(
      (g) => g.currency === currency,
    );
    const orders = (source.issued as OrderGroup[]).find(
      (g) => g.currency === currency,
    );
    const lines = (spend?.lines ?? []).map((l) => ({
      ...l,
      revision: byCode.get(l.code)!.revision,
    }));
    const basis = {
      currency,
      budgetRevision: spend?.budgetRevision ?? null,
      budget: spend?.budget ?? null,
      actual: spend?.actual ?? "0.00",
      committed: orders?.committed ?? "0.00",
      orders: orders?.orders ?? [],
      lines,
    };
    return {
      ...basis,
      basisKey: createHash("sha256")
        .update(JSON.stringify(basis))
        .digest("hex"),
    };
  });
  return { bases, codes: codes.filter((c) => c.active) };
}
type Basis = Awaited<ReturnType<typeof readBasis>>["bases"][number];
function snapshot(b: Basis, codes: Code[], v: z.infer<typeof proposal>) {
  const supplied = new Set(v.lines.map((l) => l.code));
  if (v.basisKey !== b.basisKey || b.lines.some((l) => !supplied.has(l.code)))
    throw new ConflictException(
      "Refresh the financial basis and include each budgeted or incurred cost code.",
    );
  const frozen = new Map(b.lines.map((l) => [l.code, l]));
  const catalog = new Map(codes.map((c) => [c.code, c]));
  const lines = v.lines.map(({ code, revision, etc, assumption }) => {
    const line = frozen.get(code),
      definition = line ?? catalog.get(code);
    if (!definition || definition.revision !== revision)
      throw new ConflictException("Refresh the selected cost code.");
    const actual = line?.actual ?? "0.00",
      budget = line?.budget ?? null;
    const remaining = etc === null ? null : toCents(etc),
      eac = remaining === null ? null : toCents(actual) + remaining;
    return {
      code,
      revision,
      name: definition.name,
      actual,
      budget,
      entries: line?.entries ?? [],
      assumption,
      etc: remaining === null ? null : fromCents(remaining),
      eac: eac === null ? null : fromCents(eac),
      variance:
        eac === null || budget === null
          ? null
          : fromCents(toCents(budget) - eac),
    };
  });
  const remaining = lines.some((l) => l.etc === null)
    ? null
    : lines.reduce((a, l) => a + toCents(l.etc!), 0n);
  const eac = remaining === null ? null : remaining + toCents(b.actual);
  return {
    ...b,
    lines,
    etc: remaining === null ? null : fromCents(remaining),
    eac: eac === null ? null : fromCents(eac),
    variance:
      b.budget === null || eac === null
        ? null
        : fromCents(toCents(b.budget) - eac),
  };
}
async function pinDocument(
  db: PoolClient,
  p: string,
  id: string,
  revision: number,
) {
  await db.query(
    "SELECT id FROM documents WHERE project_id=$1 AND id=$2 FOR SHARE",
    [p, id],
  );
  const {
    rows: [doc],
  } = await db.query(
    "SELECT max(revision) AS latest FROM document_revisions WHERE project_id=$1 AND document_id=$2",
    [p, id],
  );
  if (doc.latest !== revision)
    throw new ConflictException("Select the current issued evidence revision.");
}
@Controller("v1/projects/:p/cost-forecasts")
export class CostForecastsController {
  @Get() async register(@Req() req: IncomingMessage, @Param("p") p: string) {
    const user = await identity(req);
    return transaction(async (db) => {
      await db.query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ");
      await projectCapability(db, p, user.id, "commercial");
      const basis = await readBasis(db, p);
      const documents = await db.query(
        "SELECT d.id,d.name,max(r.revision) revision FROM documents d JOIN document_revisions r ON r.document_id=d.id WHERE d.project_id=$1 GROUP BY d.id ORDER BY d.name,d.id",
        [p],
      );
      const forecasts = await db.query(
        `SELECT f.snapshot,f.id,f.revision,f.actor,u.name preparer,f.assumptions,
        f.document_id document,f.document_revision "documentRevision",d.name "documentName",f.submitted_at "submittedAt",
        coalesce(r.decision,'submitted') status,r.reason,v.name reviewer,r.reviewed_at "reviewedAt"
        FROM cost_forecasts f JOIN "user" u ON u.id=f.actor JOIN documents d ON d.id=f.document_id
        LEFT JOIN cost_forecast_reviews r ON r.forecast_id=f.id LEFT JOIN "user" v ON v.id=r.actor
        WHERE f.project_id=$1 ORDER BY f.submitted_at DESC,f.id`,
        [p],
      );
      return {
        viewer: user.id,
        ...basis,
        documents: documents.rows,
        forecasts: forecasts.rows.map(({ snapshot, ...record }) => ({
          ...snapshot,
          ...record,
        })),
      };
    });
  }
  @Post() async submit(
    @Req() req: IncomingMessage,
    @Param("p") p: string,
    @Body() raw: unknown,
  ) {
    const user = await identity(req),
      v = proposal.parse(raw);
    return transaction(async (db) => {
      const access = await projectCapability(db, p, user.id, "commercial");
      const op = await qualityOperation(
        db,
        "cost_forecasts",
        p,
        user.id,
        v.operation,
        v,
      );
      if (op.existing) return op.existing;
      await db.query(
        "SELECT pg_advisory_xact_lock(hashtextextended($1::uuid::text || $2,74))",
        [p, v.currency],
      );
      const {
        rows: [latest],
      } = await db.query(
        "SELECT f.revision,r.decision FROM cost_forecasts f LEFT JOIN cost_forecast_reviews r ON r.forecast_id=f.id WHERE f.project_id=$1 AND f.currency=$2 ORDER BY f.revision DESC LIMIT 1",
        [p, v.currency],
      );
      if (
        (latest?.revision ?? 0) !== v.expectedRevision ||
        (latest && !latest.decision)
      )
        throw new ConflictException(
          "Refresh or review the outstanding forecast.",
        );
      await pinDocument(db, p, v.document, v.documentRevision);
      const source = await readBasis(db, p);
      const frozen = snapshot(
        source.bases.find((b) => b.currency === v.currency)!,
        source.codes,
        v,
      );
      const {
        rows: [row],
      } = await db.query(
        `INSERT INTO cost_forecasts(project_id,currency,revision,actor,operation,fingerprint,basis_key,snapshot,assumptions,document_id,document_revision)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING id`,
        [
          p,
          v.currency,
          v.expectedRevision + 1,
          user.id,
          v.operation,
          op.fingerprint,
          v.basisKey,
          frozen,
          v.assumptions,
          v.document,
          v.documentRevision,
        ],
      );
      await audit(
        db,
        access.company_id,
        p,
        user.id,
        "forecast.submitted",
        row.id,
        v.expectedRevision + 1,
      );
      return row;
    });
  }
  @Post(":id/review") async decide(
    @Req() req: IncomingMessage,
    @Param("p") p: string,
    @Param("id") id: string,
    @Body() raw: unknown,
  ) {
    const user = await identity(req),
      v = review.parse(raw);
    z.uuid().parse(id);
    return transaction(async (db) => {
      const access = await projectCapability(db, p, user.id, "commercial");
      const op = await qualityOperation(
        db,
        "cost_forecast_reviews",
        p,
        user.id,
        v.operation,
        [id, v],
      );
      if (op.existing) return op.existing;
      const {
        rows: [f],
      } = await db.query(
        "SELECT * FROM cost_forecasts WHERE project_id=$1 AND id=$2 FOR SHARE",
        [p, id],
      );
      if (!f) throw new NotFoundException("Forecast unavailable.");
      if (f.actor === user.id)
        throw new ForbiddenException("Independent review required.");
      await db.query(
        "SELECT pg_advisory_xact_lock(hashtextextended($1::uuid::text || $2,74))",
        [p, f.currency],
      );
      if (v.decision === "approved") {
        await pinDocument(db, p, f.document_id, f.document_revision);
        const source = await readBasis(db, p);
        const basis = source.bases.find((b) => b.currency === f.currency)!;
        if (
          basis.basisKey !== f.basis_key ||
          f.snapshot.lines.some(
            (l: { code: string; revision: number }) =>
              ![...basis.lines, ...source.codes].some(
                (c) => c.code === l.code && c.revision === l.revision,
              ),
          )
        )
          throw new ConflictException(
            "The forecast inputs changed. Return this revision and prepare a new estimate.",
          );
      }
      const {
        rows: [row],
      } = await db.query(
        `INSERT INTO cost_forecast_reviews(project_id,forecast_id,decision,reason,actor,operation,fingerprint)
        VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING id`,
        [p, id, v.decision, v.reason, user.id, v.operation, op.fingerprint],
      );
      await audit(
        db,
        access.company_id,
        p,
        user.id,
        "forecast." + v.decision,
        id,
        f.revision,
      );
      return row;
    });
  }
}
