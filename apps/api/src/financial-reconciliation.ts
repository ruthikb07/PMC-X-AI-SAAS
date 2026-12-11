import { Controller, Get, Header, Param, Req } from "@nestjs/common";
import type { IncomingMessage } from "node:http";
import { identity, projectCapability, transaction } from "./access.ts";

@Controller("v1/projects/:p/financial-reconciliation")
export class FinancialReconciliationController {
  @Get()
  @Header("Cache-Control", "private, no-store")
  async report(@Req() req: IncomingMessage, @Param("p") p: string) {
    const user = await identity(req);
    return transaction(async (db) => {
      await db.query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ");
      await projectCapability(db, p, user.id, "commercial");

      const stages = (
        await db.query(
          `WITH boq AS (
            SELECT DISTINCT ON (v.project_id) v.currency, v.revision AS boq_revision, v.total AS boq_total
            FROM boq_versions v JOIN boq_approvals a ON (a.project_id,a.revision)=(v.project_id,v.revision)
            WHERE v.project_id=$1 ORDER BY v.project_id, v.revision DESC
          ), est AS (
            SELECT DISTINCT ON (project_id) currency, revision AS estimate_revision, grand_total AS estimate_total
            FROM project_estimate_register WHERE project_id=$1 AND status='approved'
            ORDER BY project_id, revision DESC
          ), bgt AS (
            SELECT DISTINCT ON (b.project_id) b.currency, b.revision AS budget_revision, b.total AS budget_total
            FROM project_budget_proposals b JOIN project_budget_reviews r ON (r.project_id,r.proposal_id)=(b.project_id,b.id)
            WHERE b.project_id=$1 AND r.decision='approved'
            ORDER BY b.project_id, b.revision DESC
          ), wo AS (
            SELECT b.currency,
              coalesce(sum(ol.amount),0)::numeric(32,2) AS original_orders,
              coalesce(sum(el.amount),0)::numeric(32,2) AS effective_orders
            FROM work_orders o
            JOIN work_order_decisions wd ON (wd.project_id,wd.order_id)=(o.project_id,o.id) AND wd.decision='issued'
            JOIN boq_versions b ON (b.project_id,b.revision)=(o.project_id,o.boq_revision)
            JOIN work_order_lines ol ON (ol.project_id,ol.order_id)=(o.project_id,o.id)
            JOIN effective_work_order_lines el ON (el.project_id,el.order_id,el.code)=(ol.project_id,ol.order_id,ol.code)
            WHERE o.project_id=$1 GROUP BY b.currency
          ), po AS (
            SELECT s.currency, coalesce(sum(s.total),0)::numeric(32,2) AS po_total
            FROM purchase_orders p JOIN purchase_order_decisions wd ON (wd.project_id,wd.order_id)=(p.project_id,p.id) AND wd.decision='issued'
            JOIN purchase_offer_terms s ON s.offer=p.offer_id
            WHERE p.project_id=$1 GROUP BY s.currency
          ), meas AS (
            SELECT b.currency,
              coalesce(sum(round(m.quantity * (item->>'rate')::numeric, 2)),0)::numeric(32,2) AS approved_measurements_boq_value
            FROM measurements m
            JOIN measurement_reviews mr ON (mr.project_id,mr.measurement_id)=(m.project_id,m.id) AND mr.decision='approved'
            JOIN reports r ON (r.project_id,r.id)=(m.project_id,m.report_id)
            JOIN boq_versions b ON (b.project_id,b.revision)=(m.project_id,m.boq_revision)
            CROSS JOIN LATERAL jsonb_array_elements(b.items) item
            WHERE m.project_id=$1 AND item->>'code'=m.item_code
              AND NOT EXISTS (SELECT 1 FROM replacements x WHERE x.previous_id=r.id)
            GROUP BY b.currency
          ), bills AS (
            SELECT b.currency, coalesce(sum(cb.current_gross),0)::numeric(32,2) AS accepted_bills_gross
            FROM contractor_bills cb
            JOIN effective_contractor_bill_reviews ev ON (ev.project_id,ev.bill_id)=(cb.project_id,cb.id)
            JOIN work_orders o ON (o.project_id,o.id)=(cb.project_id,cb.order_id)
            JOIN boq_versions b ON (b.project_id,b.revision)=(o.project_id,o.boq_revision)
            WHERE cb.project_id=$1 GROUP BY b.currency
          ), certs AS (
            SELECT currency,
              coalesce(sum(gross_certified),0)::numeric(32,2) AS certified_gross,
              coalesce(sum(tax_amount),0)::numeric(32,2) AS certified_tax,
              coalesce(sum(total_recoveries),0)::numeric(32,2) AS certified_recoveries,
              coalesce(sum(withheld_amount),0)::numeric(32,2) AS certified_withheld,
              coalesce(sum(net_payable),0)::numeric(32,2) AS certified_net
            FROM payment_certificate_register
            WHERE project_id=$1 AND status IN ('certified','void_requested')
            GROUP BY currency
          ), disp AS (
            SELECT currency,
              coalesce(sum(amount) FILTER (WHERE status='recorded'),0)::numeric(32,2) AS contractor_pending_paid,
              coalesce(sum(amount) FILTER (WHERE status IN ('cleared','void_requested')),0)::numeric(32,2) AS contractor_cleared_paid
            FROM payment_disbursement_register WHERE project_id=$1 GROUP BY currency
          ), ret AS (
            SELECT currency,
              coalesce(sum(retained),0)::numeric(32,2) AS retention_withheld,
              coalesce(sum(approved_released),0)::numeric(32,2) AS retention_released,
              coalesce(sum(cleared_payout),0)::numeric(32,2) AS retention_cleared_paid
            FROM contractor_retention_balances WHERE project_id=$1 GROUP BY currency
          ), sinv AS (
            SELECT currency,
              coalesce(sum(stated_total),0)::numeric(32,2) AS matched_supplier_total,
              coalesce(sum(cleared_paid),0)::numeric(32,2) AS supplier_cleared_paid,
              coalesce(sum(outstanding_payable),0)::numeric(32,2) AS supplier_outstanding
            FROM supplier_invoice_balances WHERE project_id=$1 GROUP BY currency
          ), exp AS (
            SELECT currency,
              coalesce(sum(amount),0)::numeric(32,2) AS total_posted_expenditure,
              coalesce(sum(amount) FILTER (WHERE bill_id IS NOT NULL),0)::numeric(32,2) AS bill_posted_expenditure,
              coalesce(sum(amount) FILTER (WHERE invoice_id IS NOT NULL),0)::numeric(32,2) AS invoice_posted_expenditure,
              coalesce(sum(amount) FILTER (WHERE bill_id IS NULL AND invoice_id IS NULL),0)::numeric(32,2) AS direct_posted_expenditure
            FROM expenditure_register WHERE project_id=$1 AND status IN ('posted','reversal_requested') GROUP BY currency
          ), direct_cash AS (
            SELECT currency, coalesce(sum(amount),0)::numeric(32,2) AS cleared FROM direct_expense_payment_register
            WHERE project_id=$1 AND status IN ('cleared','void_requested') GROUP BY currency
          ), ar AS (
            SELECT currency,
              coalesce(sum(gross),0)::numeric(32,2) AS receivable_gross,
              coalesce(sum(cleared),0)::numeric(32,2) AS customer_receipts_cleared,
              coalesce(sum(outstanding),0)::numeric(32,2) AS receivable_outstanding
            FROM customer_invoice_balances WHERE project_id=$1 GROUP BY currency
          ), currencies AS (
            SELECT currency FROM boq UNION SELECT currency FROM est UNION SELECT currency FROM bgt
            UNION SELECT currency FROM wo UNION SELECT currency FROM po UNION SELECT currency FROM meas
            UNION SELECT currency FROM bills UNION SELECT currency FROM certs UNION SELECT currency FROM disp
            UNION SELECT currency FROM ret UNION SELECT currency FROM sinv UNION SELECT currency FROM exp UNION SELECT currency FROM ar
          )
          SELECT c.currency,
            boq.boq_revision AS "boqRevision",
            coalesce(boq.boq_total,0)::text AS "boqTotal",
            est.estimate_revision AS "estimateRevision",
            coalesce(est.estimate_total,0)::text AS "estimateTotal",
            bgt.budget_revision AS "budgetRevision",
            coalesce(bgt.budget_total,0)::text AS "budgetTotal",
            coalesce(wo.original_orders,0)::text AS "workOrdersOriginal",
            coalesce(wo.effective_orders,0)::text AS "workOrdersEffective",
            coalesce(po.po_total,0)::text AS "purchaseOrdersTotal",
            (coalesce(wo.effective_orders,0) + coalesce(po.po_total,0))::numeric(32,2)::text AS "totalCommitments",
            coalesce(meas.approved_measurements_boq_value,0)::text AS "approvedMeasurementsBoqValue",
            coalesce(bills.accepted_bills_gross,0)::text AS "acceptedBillsGross",
            coalesce(certs.certified_gross,0)::text AS "certifiedIpcGross",
            coalesce(certs.certified_tax,0)::text AS "certifiedIpcTax",
            coalesce(certs.certified_recoveries,0)::text AS "certifiedIpcRecoveries",
            coalesce(certs.certified_withheld,0)::text AS "certifiedIpcWithheld",
            coalesce(certs.certified_net,0)::text AS "certifiedIpcNet",
            coalesce(disp.contractor_pending_paid,0)::text AS "contractorPendingPaid",
            coalesce(disp.contractor_cleared_paid,0)::text AS "contractorClearedPaid",
            coalesce(ret.retention_withheld,0)::text AS "retentionWithheld",
            coalesce(ret.retention_released,0)::text AS "retentionReleased",
            coalesce(ret.retention_cleared_paid,0)::text AS "retentionClearedPaid",
            coalesce(sinv.matched_supplier_total,0)::text AS "matchedSupplierInvoices",
            coalesce(sinv.supplier_cleared_paid,0)::text AS "supplierClearedPaid",
            coalesce(sinv.supplier_outstanding,0)::text AS "supplierOutstanding",
            coalesce(exp.total_posted_expenditure,0)::text AS "postedExpenditureTotal",
            coalesce(exp.bill_posted_expenditure,0)::text AS "postedExpenditureFromBills",
            coalesce(exp.invoice_posted_expenditure,0)::text AS "postedExpenditureFromInvoices",
            coalesce(exp.direct_posted_expenditure,0)::text AS "postedDirectExpenditure",
            coalesce(direct_cash.cleared,0)::numeric(32,2)::text AS "clearedDirectExpenditure",
            (coalesce(exp.direct_posted_expenditure,0) - coalesce(direct_cash.cleared,0))::numeric(32,2)::text AS "remainingDirectPayable",
            coalesce(ar.receivable_gross,0)::text AS "receivableGross",
            coalesce(ar.customer_receipts_cleared,0)::text AS "customerReceiptsCleared",
            coalesce(ar.receivable_outstanding,0)::text AS "receivableOutstanding",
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
          LEFT JOIN meas USING (currency)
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

      const discrepancies = (
        await db.query(
          `SELECT 'uncertified_ra_bill'::text AS category,
            'Accepted RA bill awaits payment certification'::text AS message,
            bill_reference AS reference, currency, current_gross::text AS amount
          FROM eligible_certification_bills WHERE project_id=$1
          UNION ALL
          SELECT 'unposted_accrual', 'Eligible accepted bill or matched invoice not yet posted to cost-code expenditure',
            s.reference, s.currency, s.amount::text
          FROM eligible_expenditure_sources s
          WHERE s.project_id=$1 AND NOT EXISTS (
            SELECT 1 FROM expenditure_register e
            WHERE e.project_id=s.project_id AND e.status NOT IN ('returned','reversed')
              AND CASE WHEN s.kind='supplier_invoice' THEN e.invoice_id=s.id ELSE e.bill_id=s.id END
          )
          UNION ALL
          SELECT 'unpaid_direct_expense', 'Posted direct expense awaits cleared bank payment',
            e.reference,e.currency,(e.amount-coalesce(bank.cleared,0))::text
          FROM expenditure_register e LEFT JOIN LATERAL (
            SELECT sum(p.amount) AS cleared FROM direct_expense_payment_register p
            WHERE (p.project_id,p.entry_id)=(e.project_id,e.id) AND p.status IN ('cleared','void_requested')
          ) bank ON true
          WHERE e.project_id=$1 AND e.invoice_id IS NULL AND e.bill_id IS NULL
            AND e.status IN ('posted','reversal_requested') AND e.amount>coalesce(bank.cleared,0)
          UNION ALL
          SELECT 'unsettled_certified_ipc', 'Certified payment certificate has unpaid net payable balance',
            certificate_reference, currency, outstanding_payable::text
          FROM certified_payment_balances WHERE project_id=$1 AND outstanding_payable>0
          UNION ALL
          SELECT 'unpaid_matched_supplier_invoice', 'Matched supplier invoice has unpaid balance',
            invoice_reference, currency, outstanding_payable::text
          FROM supplier_invoice_balances WHERE project_id=$1 AND outstanding_payable>0
          UNION ALL
          SELECT 'unpaid_retention_release', 'Approved retention release awaits bank payout',
            bill_reference || ' (' || work_order || ')', currency, payable_released_balance::text
          FROM contractor_retention_balances WHERE project_id=$1 AND payable_released_balance>0
          UNION ALL
          SELECT 'superseded_bill_measurement', 'Accepted RA bill links to a corrected field measurement report',
            b.reference, bo.currency, b.current_gross::text
          FROM contractor_bills b
          JOIN effective_contractor_bill_reviews ev ON (ev.project_id,ev.bill_id)=(b.project_id,b.id)
          JOIN work_orders o ON (o.project_id,o.id)=(b.project_id,b.order_id)
          JOIN boq_versions bo ON (bo.project_id,bo.revision)=(o.project_id,o.boq_revision)
          WHERE b.project_id=$1 AND EXISTS (
            SELECT 1 FROM contractor_bill_allocations a
            JOIN measurements m ON (m.project_id,m.id)=(a.project_id,a.measurement_id)
            JOIN replacements rx ON rx.previous_id=m.report_id
            WHERE (a.project_id,a.bill_id)=(b.project_id,b.id)
          )
          ORDER BY category, reference`,
          [p],
        )
      ).rows;

      return { asOf: new Date().toISOString(), stages, discrepancies };
    });
  }
}
