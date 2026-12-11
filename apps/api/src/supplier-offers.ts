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
import { createHash, randomUUID } from "node:crypto";
import type { IncomingMessage } from "node:http";
import { z } from "zod";
import { identity, projectCapability, transaction, audit } from "./access.ts";
import { boqItem } from "./boq-import.ts";
const money = z.string().regex(/^\d{1,13}(\.\d{1,2})?$/);
const details = z
  .strictObject({
    supplier: z.uuid(),
    operation: z.uuid(),
    expectedRevision: z.number().int().min(0).max(2147483646),
    reference: z.string().trim().min(1).max(140),
    currency: z.enum(["AED", "EUR", "GBP", "INR", "USD"]),
    receivedOn: z.iso.date(),
    validUntil: z.iso.date(),
    freight: money,
    tax: money,
    terms: z.string().trim().min(1).max(3000),
    document: z.uuid(),
    documentRevision: z.number().int().positive(),
    lines: z
      .array(
        z.strictObject({
          material: z.uuid(),
          quantity: boqItem.shape.quantity,
          rate: boqItem.shape.rate,
        }),
      )
      .min(1)
      .max(200)
      .refine(
        (v) => new Set(v.map((x) => x.material)).size === v.length,
        "List each quoted material once.",
      ),
  })
  .refine(
    (v) => v.validUntil >= v.receivedOn,
    "Validity cannot expire before receipt.",
  );
const awardSchema = z.strictObject({
  operation: z.uuid(),
  expectedRevision: z.number().int().min(0).max(2147483646),
  basis: z.string().trim().min(1).max(1500),
});
@Controller("v1/projects/:p/rfqs/:e/offers")
export class SupplierOffersController {
  @Get() async list(
    @Req() req: IncomingMessage,
    @Param("p") p: string,
    @Param("e") raw: string,
  ) {
    const user = await identity(req),
      e = z.uuid().parse(raw);
    return transaction(async (db) => {
      await db.query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ");
      await projectCapability(db, p, user.id, "procurement");
      const enquiry = await db.query(
        "SELECT id FROM quotation_requests WHERE project_id=$1 AND id=$2",
        [p, e],
      );
      if (!enquiry.rowCount)
        throw new NotFoundException("Enquiry unavailable.");
      const offers = (
        await db.query(
          `SELECT o.id,o.supplier_id,o.revision,o.reference,o.currency,o.received_on::text,o.valid_until::text,
       o.received_on>e.closing_date late,o.valid_until<(now() AT TIME ZONE 'UTC')::date expired,o.freight::text,o.tax::text,o.terms,
       o.document_id,o.document_revision,d.name document_name,u.name recorder,o.recorded_at,
       sum(l.amount)::text subtotal,(sum(l.amount)+o.freight+o.tax)::text total,
       bool_and(l.quantity=q.quantity) AND count(*)=(SELECT count(*) FROM requisition_lines r WHERE r.requisition_id=e.requisition_id) complete,
       jsonb_agg(jsonb_build_object('material',l.material_id,'code',m.code,'quantity',l.quantity::text,'rate',l.rate::text,'amount',l.amount::text) ORDER BY m.code) lines
       FROM supplier_offers o JOIN quotation_requests e ON e.id=o.enquiry_id JOIN documents d ON d.id=o.document_id
       JOIN "user" u ON u.id=o.actor JOIN supplier_offer_lines l ON l.offer_id=o.id JOIN materials m ON m.id=l.material_id
       JOIN requisition_lines q ON (q.requisition_id,q.material_id)=(e.requisition_id,l.material_id)
       WHERE o.project_id=$1 AND o.enquiry_id=$2 GROUP BY o.id,e.id,d.name,u.name ORDER BY o.supplier_id,o.revision DESC`,
          [p, e],
        )
      ).rows;
      const documents = (
        await db.query(
          "SELECT d.id,d.name,r.revision FROM documents d JOIN document_revisions r ON r.document_id=d.id WHERE d.project_id=$1 AND d.audience='procurement' ORDER BY d.name,r.revision DESC",
          [p],
        )
      ).rows;
      const awards = (
        await db.query(
          `SELECT a.id,a.offer_id,a.revision,a.basis,a.recorded_at,u.name author,o.reference,o.currency,s.code supplier_code
          FROM supplier_offer_awards a
          JOIN supplier_offers o ON (o.project_id,o.id)=(a.project_id,a.offer_id)
          JOIN suppliers s ON (s.project_id,s.id)=(o.project_id,o.supplier_id)
          JOIN "user" u ON u.id=a.actor
          WHERE a.project_id=$1 AND a.enquiry_id=$2
          ORDER BY a.revision DESC`,
          [p, e],
        )
      ).rows;
      return { offers, documents, awards };
    });
  }
  @Post() async record(
    @Req() req: IncomingMessage,
    @Param("p") p: string,
    @Param("e") raw: string,
    @Body() body: unknown,
  ) {
    const user = await identity(req),
      e = z.uuid().parse(raw),
      { operation, ...v } = details.parse(body);
    v.lines.sort((a, b) => a.material.localeCompare(b.material));
    const fingerprint = createHash("sha256")
      .update(JSON.stringify([e, v]))
      .digest("hex");
    return transaction(async (db) => {
      const ac = await projectCapability(db, p, user.id, "procurement");
      await db.query(
        "SELECT pg_advisory_xact_lock(hashtextextended($1::uuid::text,18))",
        [p],
      );
      const prior = (
        await db.query(
          "SELECT id,revision,fingerprint FROM supplier_offers WHERE project_id=$1 AND actor=$2 AND operation=$3",
          [p, user.id, operation],
        )
      ).rows[0];
      if (prior) {
        if (prior.fingerprint !== fingerprint)
          throw new ConflictException(
            "This operation already recorded a different quotation.",
          );
        return { id: prior.id, revision: prior.revision };
      }
      const eligible = await db.query(
        `SELECT e.id FROM quotation_requests e JOIN quotation_recipients r ON e.id=r.enquiry_id
       WHERE e.project_id=$1 AND e.id=$2 AND r.supplier_id=$3 AND $4::date BETWEEN (e.issued_at AT TIME ZONE 'UTC')::date AND (now() AT TIME ZONE 'UTC')::date`,
        [p, e, v.supplier, v.receivedOn],
      );
      if (!eligible.rowCount)
        throw new ConflictException(
          "Choose an invited supplier and a receipt date between issue and today (UTC).",
        );
      const current = (
        await db.query(
          "SELECT coalesce(max(revision),0) AS revision FROM supplier_offers WHERE project_id=$1 AND enquiry_id=$2 AND supplier_id=$3",
          [p, e, v.supplier],
        )
      ).rows[0].revision;
      if (current !== v.expectedRevision)
        throw new ConflictException(
          "The supplier quotation changed. Refresh before saving.",
        );
      const id = randomUUID(),
        revision = current + 1;
      await db.query(
        `INSERT INTO supplier_offer_lines(project_id,offer_id,material_id,quantity,rate)
       SELECT $1,$2,x.material,x.quantity,x.rate FROM jsonb_to_recordset($3::jsonb) x(material uuid,quantity numeric,rate numeric)`,
        [p, id, JSON.stringify(v.lines)],
      );
      await db.query(
        `INSERT INTO supplier_offers(id,project_id,enquiry_id,supplier_id,revision,reference,currency,received_on,valid_until,freight,tax,terms,document_id,document_revision,actor,operation,fingerprint)
       VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17)`,
        [
          id,
          p,
          e,
          v.supplier,
          revision,
          v.reference,
          v.currency,
          v.receivedOn,
          v.validUntil,
          v.freight,
          v.tax,
          v.terms,
          v.document,
          v.documentRevision,
          user.id,
          operation,
          fingerprint,
        ],
      );
      await audit(
        db,
        ac.company_id,
        p,
        user.id,
        "supplier.offer.recorded",
        id,
        revision,
        { enquiry: e, supplier: v.supplier },
      );
      return { id, revision };
    });
  }
  @Post(":o/recommend") async recommend(
    @Req() req: IncomingMessage,
    @Param("p") p: string,
    @Param("e") rawEnquiry: string,
    @Param("o") rawOffer: string,
    @Body() body: unknown,
  ) {
    const user = await identity(req),
      e = z.uuid().parse(rawEnquiry),
      o = z.uuid().parse(rawOffer),
      { operation, ...v } = awardSchema.parse(body),
      fingerprint = createHash("sha256")
        .update(JSON.stringify([e, o, v]))
        .digest("hex");
    return transaction(async (db) => {
      const ac = await projectCapability(db, p, user.id, "procurement");
      for (const seed of [18, 85])
        await db.query(
          "SELECT pg_advisory_xact_lock(hashtextextended($1::uuid::text,$2))",
          [p, seed],
        );
      const prior = (
        await db.query(
          "SELECT id,revision,fingerprint FROM supplier_offer_awards WHERE project_id=$1 AND actor=$2 AND operation=$3",
          [p, user.id, operation],
        )
      ).rows[0];
      if (prior) {
        if (prior.fingerprint !== fingerprint)
          throw new ConflictException(
            "Recommendation retry differs from the saved award.",
          );
        return { id: prior.id, revision: prior.revision };
      }
      const offer = (
        await db.query(
          "SELECT supplier_id,revision FROM supplier_offers WHERE project_id=$1 AND enquiry_id=$2 AND id=$3",
          [p, e, o],
        )
      ).rows[0];
      if (!offer)
        throw new NotFoundException(
          "Supplier offer unavailable for recommendation.",
        );
      const n = (
        await db.query(
          "SELECT coalesce(max(revision),0) revision FROM supplier_offer_awards WHERE project_id=$1 AND enquiry_id=$2",
          [p, e],
        )
      ).rows[0].revision;
      if (n !== v.expectedRevision)
        throw new ConflictException(
          "The commercial award recommendation changed. Refresh before saving.",
        );
      const saved = (
        await db.query(
          `INSERT INTO supplier_offer_awards(project_id,enquiry_id,offer_id,revision,actor,basis,operation,fingerprint)
          VALUES($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id,revision`,
          [p, e, o, n + 1, user.id, v.basis, operation, fingerprint],
        )
      ).rows[0];
      await audit(
        db,
        ac.company_id,
        p,
        user.id,
        "supplier.offer.recommended",
        saved.id,
        saved.revision,
        { enquiry: e, offer: o },
      );
      return saved;
    });
  }
}
