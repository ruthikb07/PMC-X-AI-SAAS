import { requireExternalExports } from "./export-policy.ts";
import { commitmentSql } from "./budget-commitments.ts";
import {
  Controller,
  Get,
  Header,
  NotFoundException,
  Param,
  Req,
  StreamableFile,
} from "@nestjs/common";
import { createHash } from "node:crypto";
import type { IncomingMessage } from "node:http";
import { z } from "zod";
import { audit, identity, projectAccess, transaction } from "./access.ts";
import { renderCommercialWorkbook } from "./export-excel.ts";
import { renderIpcPdf } from "./export-pdf.ts";

@Controller("v1/projects/:p")
export class ExportsController {
  @Get("payment-certificates/:id/export.pdf")
  @Header("Cache-Control", "private, no-store")
  @Header("X-Content-Type-Options", "nosniff")
  async certificatePdf(
    @Req() req: IncomingMessage,
    @Param("p") p: string,
    @Param("id") id: string,
  ) {
    const user = await identity(req);
    z.uuid().parse(id);
    const { buffer, filename } = await transaction(async (db) => {
      // Explicit READ WRITE under REPEATABLE READ so audit() succeeds cleanly.
      await db.query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ");
      const ac = await projectAccess(db, p, user.id, true);
      await requireExternalExports(db, ac.company_id);
      const {
        rows: [cert],
      } = await db.query(
        `SELECT c.id, c.version, c.certificate_number AS "certificateNumber", c.reference, c.status,
          c.period_from::text AS "periodFrom", c.period_to::text AS "periodTo", c.currency,
          c.gross_certified::text AS "grossCertified", c.tax_percent::text AS "taxPercent",
          c.tax_amount::text AS "taxAmount", c.gross_including_tax::text AS "grossIncludingTax",
          c.contract_retention::text AS "contractRetention", c.contract_deduction::text AS "contractDeduction",
          c.advance_recovery::text AS "advanceRecovery", c.tds_percent::text AS "tdsPercent",
          c.tds_amount::text AS "tdsAmount", c.gst_tds_percent::text AS "gstTdsPercent",
          c.gst_tds_amount::text AS "gstTdsAmount", c.labour_cess_percent::text AS "labourCessPercent",
          c.labour_cess_amount::text AS "labourCessAmount", c.total_recoveries::text AS "totalRecoveries",
          c.withheld_amount::text AS "withheldAmount", c.withheld_reason AS "withheldReason",
          c.net_payable::text AS "netPayable", c.note, c.submitted_at::text AS "submittedAt",
          c.document_revision AS "documentRevision", d.name AS "documentName",
          pr.name AS "projectName", co.name AS "companyName",
          o.reference AS "orderReference",
          (SELECT coalesce(sum(amount),0)::numeric(32,2)::text FROM effective_work_order_lines WHERE project_id=c.project_id AND order_id=c.order_id) AS "effectiveOrderAmount",
          ct.code AS "contractorCode", cr.name AS "contractorName", cr.trade AS "contractorTrade",
          b.id AS "billId", b.reference AS "billReference",
          sup.reference AS "supersedesReference",
          author.name AS preparer,
          certifier.name AS "certifierName", c.certified_at::text AS "certifiedAt",
          lim.ceiling::text AS "certifiedCeiling", lim.revision AS "limitRevision",
          coalesce(bal.cleared_paid,0)::numeric(32,2)::text AS "clearedPaid",
          coalesce(bal.pending_disbursement,0)::numeric(32,2)::text AS "pendingDisbursement",
          coalesce(bal.outstanding_payable, CASE WHEN c.status IN ('certified','void_requested') THEN c.net_payable ELSE 0 END)::numeric(32,2)::text AS "outstandingPayable"
        FROM payment_certificate_register c
        JOIN projects pr ON pr.id=c.project_id
        JOIN companies co ON co.id=pr.company_id
        JOIN work_orders o ON (o.project_id,o.id)=(c.project_id,c.order_id)
        JOIN contractors ct ON (ct.project_id,ct.id)=(o.project_id,o.contractor_id)
        JOIN contractor_revisions cr ON (cr.project_id,cr.contractor_id,cr.revision)=(o.project_id,o.contractor_id,o.contractor_revision)
        JOIN contractor_bills b ON (b.project_id,b.id)=(c.project_id,c.bill_id)
        JOIN documents d ON (d.project_id,d.id)=(c.project_id,c.document_id)
        JOIN "user" author ON author.id=c.actor
        LEFT JOIN payment_certificates sup ON (sup.project_id,sup.id)=(c.project_id,c.supersedes_id)
        LEFT JOIN "user" certifier ON certifier.id=c.certified_by
        LEFT JOIN payment_certification_limits lim ON (lim.project_id,lim.id)=(c.project_id,c.certified_limit_id)
        LEFT JOIN certified_payment_balances bal ON (bal.project_id,bal.certificate_id)=(c.project_id,c.id)
        WHERE c.project_id=$1 AND c.id=$2`,
        [p, id],
      );
      if (!cert) {
        throw new NotFoundException("Payment certificate unavailable.");
      }
      const allocations = (
        await db.query(
          `SELECT a.code, m.particulars, m.unit, a.quantity::numeric(15,3)::text AS quantity,
            a.rate::numeric(16,4)::text AS rate, a.amount::numeric(32,2)::text AS amount
          FROM contractor_bill_allocations a
          JOIN measurements m ON (m.project_id,m.id)=(a.project_id,a.measurement_id)
          WHERE a.project_id=$1 AND a.bill_id=$2
          ORDER BY a.code, m.id`,
          [p, cert.billId],
        )
      ).rows;
      const tranches = (
        await db.query(
          `SELECT tranche_number AS "trancheNumber", payment_mode AS "paymentMode",
            instrument_reference AS "instrumentReference", disbursed_on::text AS "disbursedOn",
            settled_on::text AS "settledOn", status, amount::text
          FROM payment_disbursement_register
          WHERE project_id=$1 AND certificate_id=$2
          ORDER BY tranche_number`,
          [p, id],
        )
      ).rows;
      const events = (
        await db.query(
          `SELECT e.version, e.action, e.reason, u.name, e.recorded_at::text AS at
          FROM payment_certificate_events e JOIN "user" u ON u.id=e.actor
          WHERE e.project_id=$1 AND e.certificate_id=$2
          ORDER BY e.version`,
          [p, id],
        )
      ).rows;
      const digest = createHash("sha256")
        .update(JSON.stringify({ cert, allocations, tranches, events }))
        .digest("hex");
      const pdfBuffer = await renderIpcPdf({
        ...cert,
        digest,
        allocations,
        tranches,
        events,
      });
      await audit(
        db,
        ac.company_id,
        p,
        user.id,
        "payment-certificate.exported_pdf",
        id,
        cert.version,
        { reference: cert.reference, digest },
      );
      const safeRef = String(cert.reference).replace(/[^A-Za-z0-9._-]+/g, "-");
      return { buffer: pdfBuffer, filename: `${safeRef}.pdf` };
    });
    return new StreamableFile(buffer, {
      type: "application/pdf",
      disposition: `attachment; filename="${filename}"`,
    });
  }

  @Get("exports/commercial.xlsx")
  @Header("Cache-Control", "private, no-store")
  @Header("X-Content-Type-Options", "nosniff")
  async commercialWorkbook(@Req() req: IncomingMessage, @Param("p") p: string) {
    const user = await identity(req);
    const buffer = await transaction(async (db) => {
      await db.query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ");
      const ac = await projectAccess(db, p, user.id, true);
      await requireExternalExports(db, ac.company_id);
      const {
        rows: [proj],
      } = await db.query("SELECT name FROM projects WHERE id=$1", [p]);
      if (!proj) throw new NotFoundException("Project unavailable.");

      const summary = (
        await db.query(
          `WITH register AS (${commitmentSql}), commits AS (
            SELECT currency, committed AS issued_commitment FROM register
          ), uncert AS (
            SELECT currency, count(*)::int AS uncertified_bills, coalesce(sum(current_gross),0)::numeric(32,2) AS uncertified_gross
            FROM eligible_certification_bills WHERE project_id=$1 GROUP BY currency
          ), cert AS (
            SELECT currency, count(*)::int AS certified_count,
              coalesce(sum(certified_payable),0)::numeric(32,2) AS certified_payable,
              coalesce(sum(cleared_paid),0)::numeric(32,2) AS cleared_paid,
              coalesce(sum(pending_disbursement),0)::numeric(32,2) AS pending_disbursement,
              coalesce(sum(past_due_in_flight),0)::numeric(32,2) AS past_due_in_flight,
              coalesce(sum(outstanding_payable),0)::numeric(32,2) AS outstanding_payable
            FROM certified_payment_balances WHERE project_id=$1 GROUP BY currency
          ), currencies AS (
            SELECT currency FROM commits UNION SELECT currency FROM uncert UNION SELECT currency FROM cert
          )
          SELECT cur.currency,
            coalesce(cm.issued_commitment,'0.00') AS "issuedCommitment",
            coalesce(uc.uncertified_bills,0) AS "uncertifiedBills",
            coalesce(uc.uncertified_gross,0)::text AS "uncertifiedGross",
            coalesce(ct.certified_count,0) AS "certifiedCount",
            coalesce(ct.certified_payable,0)::text AS "certifiedPayable",
            coalesce(ct.cleared_paid,0)::text AS "clearedPaid",
            coalesce(ct.pending_disbursement,0)::text AS "pendingDisbursement",
            coalesce(ct.past_due_in_flight,0)::text AS "pastDueInFlight",
            coalesce(ct.outstanding_payable,0)::text AS "outstandingPayable"
          FROM currencies cur
          LEFT JOIN commits cm USING(currency)
          LEFT JOIN uncert uc USING(currency)
          LEFT JOIN cert ct USING(currency)
          ORDER BY cur.currency`,
          [p],
        )
      ).rows;

      const boqVariations = (
        await db.query(
          `WITH approved_boq AS (
            SELECT v.project_id, v.currency, item->>'code' AS code, item->>'description' AS description,
              item->>'unit' AS unit, (item->>'quantity')::numeric(15,3) AS qty,
              (item->>'rate')::numeric(16,4) AS rate,
              round((item->>'quantity')::numeric * (item->>'rate')::numeric, 2) AS amount
            FROM boq_versions v
            JOIN boq_approvals a ON (a.project_id,a.revision)=(v.project_id,v.revision)
            CROSS JOIN LATERAL jsonb_array_elements(v.items) item
            WHERE v.project_id=$1 AND a.revision=(SELECT max(revision) FROM boq_approvals WHERE project_id=$1)
          )
          SELECT b.code, b.description, b.unit, b.currency,
            b.qty::text AS "boqQty", b.rate::text AS "boqRate", b.amount::text AS "boqAmount",
            issued.reference AS "orderReference",
            issued.issued_qty::text AS "issuedQty",
            issued.quantity::text AS "effectiveQty",
            issued.rate::text AS "effectiveRate",
            issued.amount::text AS "effectiveAmount",
            (issued.quantity - issued.issued_qty)::numeric(15,3)::text AS "qtyDelta",
            (issued.amount - issued.original_amount)::numeric(32,2)::text AS "amountDelta"
          FROM approved_boq b
          LEFT JOIN (
            SELECT ol.project_id, ol.code, ol.unit, original.currency, o.reference, ol.quantity AS issued_qty,
              eff.quantity, eff.rate, eff.amount, ol.amount AS original_amount
            FROM work_order_lines ol JOIN work_orders o ON (o.project_id,o.id)=(ol.project_id,ol.order_id)
            JOIN work_order_decisions d ON (d.project_id,d.order_id)=(o.project_id,o.id) AND d.decision='issued'
            JOIN boq_versions original ON (original.project_id,original.revision)=(o.project_id,o.boq_revision)
            JOIN effective_work_order_lines eff ON (eff.project_id,eff.order_id,eff.code)=(ol.project_id,ol.order_id,ol.code)
            WHERE ol.project_id=$1
          ) issued ON (issued.project_id,issued.code,issued.unit,issued.currency)=(b.project_id,b.code,b.unit,b.currency)
          ORDER BY b.code, issued.reference NULLS LAST`,
          [p],
        )
      ).rows;

      const measurementBook = (
        await db.query(
          `WITH boq_rates AS (
            SELECT b.project_id, b.revision, item->>'code' AS code, item->>'description' AS description,
              item->>'unit' AS unit, (item->>'rate')::numeric(16,4) AS rate
            FROM boq_versions b
            CROSS JOIN LATERAL jsonb_array_elements(b.items) item
            WHERE b.project_id=$1
          ), current_meas AS (
            SELECT m.id AS measurement_id, m.item_code, coalesce(br.description, m.item_code) AS description,
              m.unit, m.particulars, m.quantity AS meas_qty, coalesce(br.rate,0) AS boq_rate,
              r.work_date, m.submitted_at,
              loc.name || ' / ' || pkg.name || ' (' || r.work_date::text || ')' AS location_ref
            FROM measurements m
            JOIN measurement_reviews mr ON (mr.project_id,mr.measurement_id)=(m.project_id,m.id) AND mr.decision='approved'
            JOIN reports r ON (r.project_id,r.id)=(m.project_id,m.report_id)
            JOIN tasks t ON (t.project_id,t.id)=(r.project_id,r.task_id)
            JOIN locations loc ON (loc.project_id,loc.id)=(t.project_id,t.location_id)
            JOIN packages pkg ON (pkg.project_id,pkg.id)=(t.project_id,t.package_id)
            LEFT JOIN boq_rates br ON (br.project_id,br.revision,br.code,br.unit)=(m.project_id,m.boq_revision,m.item_code,m.unit)
            WHERE m.project_id=$1 AND NOT EXISTS (SELECT 1 FROM replacements x WHERE x.previous_id=r.id)
          ), billed_rows AS (
            SELECT cm.item_code, cm.description || ' — ' || cm.particulars AS full_desc, cm.unit,
              cm.location_ref, cm.work_date, cm.submitted_at, cm.measurement_id, b.id AS sort_id,
              a.quantity AS current_qty, a.rate, a.amount,
              b.reference || ' (Accepted RA Bill)' AS bill_status
            FROM current_meas cm
            JOIN contractor_bill_allocations a ON a.project_id=$1 AND a.measurement_id=cm.measurement_id
            JOIN effective_contractor_bill_reviews v ON (v.project_id,v.bill_id)=(a.project_id,a.bill_id)
            JOIN contractor_bills b ON (b.project_id,b.id)=(a.project_id,a.bill_id)
          ), billed_sums AS (
            SELECT measurement_id, coalesce(sum(current_qty),0) AS billed_qty
            FROM billed_rows GROUP BY measurement_id
          ), unbilled_rows AS (
            SELECT cm.item_code, cm.description || ' — ' || cm.particulars AS full_desc, cm.unit,
              cm.location_ref, cm.work_date, cm.submitted_at, cm.measurement_id, NULL::uuid AS sort_id,
              (cm.meas_qty - coalesce(bs.billed_qty,0))::numeric(15,3) AS current_qty,
              cm.boq_rate AS rate,
              round((cm.meas_qty - coalesce(bs.billed_qty,0)) * cm.boq_rate, 2) AS amount,
              'Approved (Unbilled)'::text AS bill_status
            FROM current_meas cm
            LEFT JOIN billed_sums bs ON bs.measurement_id=cm.measurement_id
            WHERE cm.meas_qty - coalesce(bs.billed_qty,0) > 0
          ), combined AS (
            SELECT * FROM billed_rows UNION ALL SELECT * FROM unbilled_rows
          ), running AS (
            SELECT *,
              sum(current_qty) OVER (PARTITION BY item_code, unit ORDER BY work_date, submitted_at, measurement_id, sort_id NULLS LAST)::numeric(15,3) AS cumulative_qty
            FROM combined
          )
          SELECT item_code AS "itemCode", full_desc AS description, unit, location_ref AS "locationReference",
            (cumulative_qty - current_qty)::numeric(15,3)::text AS "previousQty",
            current_qty::numeric(15,3)::text AS "currentQty",
            cumulative_qty::numeric(15,3)::text AS "cumulativeQty",
            rate::numeric(16,4)::text AS rate,
            amount::numeric(32,2)::text AS amount,
            bill_status AS "billStatus"
          FROM running
          ORDER BY item_code, work_date, submitted_at, measurement_id, sort_id NULLS LAST`,
          [p],
        )
      ).rows;

      const certificates = (
        await db.query(
          `SELECT c.certificate_number AS "certificateNumber", c.reference, b.reference AS "billReference",
            o.reference AS "orderReference", cr.name AS contractor,
            c.period_from::text || ' to ' || c.period_to::text AS period, c.currency,
            c.gross_certified::text AS "grossCertified", c.tax_percent::text AS "taxPercent",
            c.tax_amount::text AS "taxAmount", c.gross_including_tax::text AS "grossIncludingTax",
            c.contract_retention::text AS "contractRetention", c.contract_deduction::text AS "contractDeduction",
            c.advance_recovery::text AS "advanceRecovery", c.tds_amount::text AS "tdsAmount",
            c.gst_tds_amount::text AS "gstTdsAmount", c.labour_cess_amount::text AS "labourCessAmount",
            c.total_recoveries::text AS "totalRecoveries", c.withheld_amount::text AS "withheldAmount",
            c.net_payable::text AS "netPayable", c.status, author.name AS preparer,
            certifier.name AS "certifierName"
          FROM payment_certificate_register c
          JOIN work_orders o ON (o.project_id,o.id)=(c.project_id,c.order_id)
          JOIN contractor_revisions cr ON (cr.project_id,cr.contractor_id,cr.revision)=(o.project_id,o.contractor_id,o.contractor_revision)
          JOIN contractor_bills b ON (b.project_id,b.id)=(c.project_id,c.bill_id)
          JOIN "user" author ON author.id=c.actor
          LEFT JOIN "user" certifier ON certifier.id=c.certified_by
          WHERE c.project_id=$1
          ORDER BY c.certificate_number, c.submitted_at, c.id`,
          [p],
        )
      ).rows;

      const disbursements = (
        await db.query(
          `SELECT c.reference AS "certificateReference", c.certificate_number AS "certificateNumber",
            cr.name AS contractor, d.tranche_number AS "trancheNumber",
            d.payment_mode AS "paymentMode", d.instrument_reference AS "instrumentReference",
            d.disbursed_on::text AS "disbursedOn", d.due_date::text AS "dueDate",
            d.settled_on::text AS "settledOn", d.status, d.currency, d.amount::text,
            d.account_note AS "accountNote", author.name AS preparer,
            clearer.name AS "clearedByName"
          FROM payment_disbursement_register d
          JOIN payment_certificates c ON (c.project_id,c.id)=(d.project_id,d.certificate_id)
          JOIN work_orders o ON (o.project_id,o.id)=(c.project_id,c.order_id)
          JOIN contractor_revisions cr ON (cr.project_id,cr.contractor_id,cr.revision)=(o.project_id,o.contractor_id,o.contractor_revision)
          JOIN "user" author ON author.id=d.actor
          LEFT JOIN "user" clearer ON clearer.id=d.cleared_by
          WHERE d.project_id=$1
          ORDER BY d.recorded_at, d.tranche_number, d.id`,
          [p],
        )
      ).rows;

      const profitability = (
        await db.query(
          `SELECT currency,
            estimate_total::text AS "estimateTotal",
            budget_total::text AS "budgetTotal",
            committed_cost::text AS "committedCost",
            actual_cost::text AS "actualCost",
            billed_revenue_net::text AS "billedRevenueNet",
            billed_revenue_tax::text AS "billedRevenueTax",
            collected_cash::text AS "collectedCash",
            cleared_cash_outflows::text AS "clearedCashOutflows",
            actual_margin::text AS "actualMargin",
            actual_margin_percent::text AS "actualMarginPercent",
            cash_margin::text AS "cashMargin",
            forecast_eac::text AS "forecastEac",
            forecast_margin_against_billed::text AS "forecastMargin"
          FROM project_profitability_by_currency WHERE project_id=$1 ORDER BY currency`,
          [p],
        )
      ).rows;

      const reconciliation = (
        await db.query(
          `WITH boq AS (
            SELECT DISTINCT ON (v.project_id) v.currency, v.total AS boq_total
            FROM boq_versions v JOIN boq_approvals a ON (a.project_id,a.revision)=(v.project_id,v.revision)
            WHERE v.project_id=$1 ORDER BY v.project_id, v.revision DESC
          ), est AS (
            SELECT DISTINCT ON (project_id) currency, grand_total AS estimate_total
            FROM project_estimate_register WHERE project_id=$1 AND status='approved'
            ORDER BY project_id, revision DESC
          ), bgt AS (
            SELECT DISTINCT ON (b.project_id) b.currency, b.total AS budget_total
            FROM project_budget_proposals b JOIN project_budget_reviews r ON (r.project_id,r.proposal_id)=(b.project_id,b.id)
            WHERE b.project_id=$1 AND r.decision='approved'
            ORDER BY b.project_id, b.revision DESC
          ), wo AS (
            SELECT b.currency, coalesce(sum(el.amount),0)::numeric(32,2) AS effective_orders
            FROM work_orders o
            JOIN work_order_decisions wd ON (wd.project_id,wd.order_id)=(o.project_id,o.id) AND wd.decision='issued'
            JOIN boq_versions b ON (b.project_id,b.revision)=(o.project_id,o.boq_revision)
            JOIN effective_work_order_lines el ON (el.project_id,el.order_id)=(o.project_id,o.id)
            WHERE o.project_id=$1 GROUP BY b.currency
          ), po AS (
            SELECT s.currency, coalesce(sum(s.total),0)::numeric(32,2) AS po_total
            FROM purchase_orders p JOIN purchase_order_decisions wd ON (wd.project_id,wd.order_id)=(p.project_id,p.id) AND wd.decision='issued'
            JOIN purchase_offer_terms s ON s.offer=p.offer_id
            WHERE p.project_id=$1 GROUP BY s.currency
          ), bills AS (
            SELECT b.currency, coalesce(sum(cb.current_gross),0)::numeric(32,2) AS accepted_bills_gross
            FROM contractor_bills cb
            JOIN effective_contractor_bill_reviews ev ON (ev.project_id,ev.bill_id)=(cb.project_id,cb.id)
            JOIN work_orders o ON (o.project_id,o.id)=(cb.project_id,cb.order_id)
            JOIN boq_versions b ON (b.project_id,b.revision)=(o.project_id,o.boq_revision)
            WHERE cb.project_id=$1 GROUP BY b.currency
          ), certs AS (
            SELECT currency, coalesce(sum(net_payable),0)::numeric(32,2) AS certified_net
            FROM payment_certificate_register WHERE project_id=$1 AND status IN ('certified','void_requested') GROUP BY currency
          ), disp AS (
            SELECT currency, coalesce(sum(amount) FILTER (WHERE status IN ('cleared','void_requested')),0)::numeric(32,2) AS contractor_cleared_paid
            FROM payment_disbursement_register WHERE project_id=$1 GROUP BY currency
          ), ret AS (
            SELECT currency, coalesce(sum(retained),0)::numeric(32,2) AS retention_withheld,
              coalesce(sum(cleared_payout),0)::numeric(32,2) AS retention_cleared_paid
            FROM contractor_retention_balances WHERE project_id=$1 GROUP BY currency
          ), sinv AS (
            SELECT currency, coalesce(sum(stated_total),0)::numeric(32,2) AS matched_supplier_total,
              coalesce(sum(cleared_paid),0)::numeric(32,2) AS supplier_cleared_paid
            FROM supplier_invoice_balances WHERE project_id=$1 GROUP BY currency
          ), exp AS (
            SELECT currency, coalesce(sum(amount) FILTER (WHERE bill_id IS NULL AND invoice_id IS NULL),0)::numeric(32,2) AS direct_posted_expenditure
            FROM expenditure_register WHERE project_id=$1 AND status IN ('posted','reversal_requested') GROUP BY currency
          ), direct_cash AS (
            SELECT currency, coalesce(sum(amount),0)::numeric(32,2) AS cleared
            FROM direct_expense_payment_register WHERE project_id=$1 AND status IN ('cleared','void_requested') GROUP BY currency
          ), ar AS (
            SELECT currency, coalesce(sum(gross),0)::numeric(32,2) AS receivable_gross,
              coalesce(sum(cleared),0)::numeric(32,2) AS customer_receipts_cleared
            FROM customer_invoice_balances WHERE project_id=$1 GROUP BY currency
          ), currencies AS (
            SELECT currency FROM boq UNION SELECT currency FROM est UNION SELECT currency FROM bgt
            UNION SELECT currency FROM wo UNION SELECT currency FROM po UNION SELECT currency FROM bills
            UNION SELECT currency FROM certs UNION SELECT currency FROM disp UNION SELECT currency FROM ret
            UNION SELECT currency FROM sinv UNION SELECT currency FROM exp UNION SELECT currency FROM ar
          )
          SELECT c.currency,
            coalesce(boq.boq_total,0)::numeric(32,2)::text AS "boqTotal",
            coalesce(est.estimate_total,0)::numeric(32,2)::text AS "estimateTotal",
            coalesce(bgt.budget_total,0)::numeric(32,2)::text AS "budgetTotal",
            (coalesce(wo.effective_orders,0) + coalesce(po.po_total,0))::numeric(32,2)::text AS "totalCommitments",
            coalesce(bills.accepted_bills_gross,0)::numeric(32,2)::text AS "acceptedBillsGross",
            coalesce(certs.certified_net,0)::numeric(32,2)::text AS "certifiedIpcNet",
            coalesce(disp.contractor_cleared_paid,0)::numeric(32,2)::text AS "contractorClearedPaid",
            coalesce(ret.retention_withheld,0)::numeric(32,2)::text AS "retentionWithheld",
            coalesce(ret.retention_cleared_paid,0)::numeric(32,2)::text AS "retentionClearedPaid",
            coalesce(sinv.matched_supplier_total,0)::numeric(32,2)::text AS "matchedSupplierInvoices",
            coalesce(sinv.supplier_cleared_paid,0)::numeric(32,2)::text AS "supplierClearedPaid",
            coalesce(exp.direct_posted_expenditure,0)::numeric(32,2)::text AS "postedDirectExpenditure",
            coalesce(direct_cash.cleared,0)::numeric(32,2)::text AS "clearedDirectExpenditure",
            (coalesce(exp.direct_posted_expenditure,0) - coalesce(direct_cash.cleared,0))::numeric(32,2)::text AS "remainingDirectPayable",
            coalesce(ar.receivable_gross,0)::numeric(32,2)::text AS "receivableGross",
            coalesce(ar.customer_receipts_cleared,0)::numeric(32,2)::text AS "customerReceiptsCleared",
            (coalesce(ar.customer_receipts_cleared,0)
              - coalesce(disp.contractor_cleared_paid,0)
              - coalesce(ret.retention_cleared_paid,0)
              - coalesce(sinv.supplier_cleared_paid,0)
              - coalesce(direct_cash.cleared,0))::numeric(32,2)::text AS "netProjectCash"
          FROM currencies c
          LEFT JOIN boq USING (currency)
          LEFT JOIN est USING (currency)
          LEFT JOIN bgt USING (currency)
          LEFT JOIN wo USING (currency)
          LEFT JOIN po USING (currency)
          LEFT JOIN bills USING (currency)
          LEFT JOIN certs USING (currency)
          LEFT JOIN disp USING (currency)
          LEFT JOIN ret USING (currency)
          LEFT JOIN sinv USING (currency)
          LEFT JOIN exp USING (currency)
          LEFT JOIN direct_cash USING (currency)
          LEFT JOIN ar USING (currency)
          ORDER BY c.currency`,
          [p],
        )
      ).rows;

      const xlsxBuffer = await renderCommercialWorkbook({
        projectName: proj.name,
        summary,
        boqVariations,
        measurementBook,
        certificates,
        disbursements,
        profitability,
        reconciliation,
      });
      const digest = createHash("sha256").update(xlsxBuffer).digest("hex");
      await audit(
        db,
        ac.company_id,
        p,
        user.id,
        "commercial.exported_xlsx",
        p,
        1,
        { digest },
      );
      return xlsxBuffer;
    });
    return new StreamableFile(buffer, {
      type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      disposition: 'attachment; filename="commercial-ledger.xlsx"',
    });
  }
}
