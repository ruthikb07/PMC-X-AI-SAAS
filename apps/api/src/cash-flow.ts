import { Controller, Get, Header, Param, Query, Req } from "@nestjs/common";
import type { IncomingMessage } from "node:http";
import { z } from "zod";
import { identity, projectCapability, transaction } from "./access.ts";

const month = z.string().regex(/^(?!0000)[0-9]{4}-(0[1-9]|1[0-2])$/);
const filters = z
  .strictObject({
    currency: z.enum(["AED", "EUR", "GBP", "INR", "USD"]).optional(),
    from: month.optional(),
    to: month.optional(),
  })
  .refine(
    ({ from, to }) => !from || !to || from <= to,
    "Start month must precede or equal end month.",
  );

// These columns represent separate stages of a contract, procurement purchase,
// supplier invoice, retention payout, or direct expenditure. Only cleared
// bank settlements enter cleared cash outflows.
const cashFlow = `
WITH budget AS (
  SELECT DISTINCT ON (b.currency) b.id,b.currency,b.revision,b.total
  FROM project_budget_proposals b JOIN project_budget_reviews r
    ON (r.project_id,r.proposal_id)=(b.project_id,b.id)
  WHERE b.project_id=$1 AND r.decision='approved' ORDER BY b.currency,b.revision DESC
), issued_contracts AS (
  SELECT w.project_id,w.id,w.reference,b.currency,d.decided_at
  FROM work_orders w JOIN work_order_decisions d ON (d.project_id,d.order_id)=(w.project_id,w.id)
  JOIN boq_versions b ON (b.project_id,b.revision)=(w.project_id,w.boq_revision)
  WHERE w.project_id=$1 AND d.decision='issued'
), orders AS (
  SELECT p.project_id,p.id,p.number,p.delivery_on,s.id AS offer,s.currency,s.tax+s.freight AS charges,
    s.document_id,s.document_revision
  FROM purchase_orders p JOIN purchase_order_decisions d ON (d.project_id,d.order_id)=(p.project_id,p.id)
  JOIN supplier_offers s ON (s.project_id,s.id)=(p.project_id,p.offer_id)
  WHERE p.project_id=$1 AND d.decision='issued'
), deliveries AS (
  SELECT o.*,m.code,sch.due,sch.quantity,l.rate,
    sum(sch.quantity) OVER(PARTITION BY o.id,l.material_id ORDER BY sch.due,sch.ord
      ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW) AS cumulative
  FROM orders o JOIN supplier_offer_lines l ON (l.project_id,l.offer_id)=(o.project_id,o.offer)
  JOIN materials m ON (m.project_id,m.id)=(l.project_id,l.material_id)
  LEFT JOIN LATERAL (
    SELECT d.tranches FROM delivery_schedules d
    WHERE (d.project_id,d.order_id,d.material_id)=(o.project_id,o.id,l.material_id)
    ORDER BY d.revision DESC LIMIT 1
  ) current_schedule ON true
  CROSS JOIN LATERAL ROWS FROM (jsonb_to_recordset(coalesce(current_schedule.tranches,
    jsonb_build_array(jsonb_build_object('due',o.delivery_on,'quantity',l.quantity))))
    AS (due date,quantity numeric)) WITH ORDINALITY AS sch(due,quantity,ord)
), certs AS (
  SELECT id,reference,currency,net_payable,certified_at,document_id,document_revision
  FROM payment_certificate_register WHERE project_id=$1 AND status IN ('certified','void_requested')
), tranches AS (
  SELECT d.id,d.certificate_id,d.instrument_reference,d.currency,d.amount,d.due_date,
    d.settled_on,d.status,d.document_id,d.document_revision
  FROM payment_disbursement_register d JOIN certs c ON c.id=d.certificate_id
  WHERE d.project_id=$1 AND d.status IN ('recorded','cleared','void_requested')
), dated_or_paid AS (
  SELECT certificate_id,sum(amount) AS amount FROM tranches
  WHERE status IN ('cleared','void_requested') OR due_date IS NOT NULL GROUP BY certificate_id
), sup_invs AS (
  SELECT invoice_id AS id,invoice_reference AS reference,currency,stated_total,issued_on,document_id,document_revision
  FROM supplier_invoice_balances WHERE project_id=$1
), sup_pays AS (
  SELECT d.id,d.invoice_id,d.instrument_reference,d.currency,d.amount,d.due_date,
    d.settled_on,d.status,d.document_id,d.document_revision
  FROM supplier_payment_register d JOIN sup_invs s ON s.id=d.invoice_id
  WHERE d.project_id=$1 AND d.status IN ('recorded','cleared','void_requested')
), sup_dated_or_paid AS (
  SELECT invoice_id,sum(amount) AS amount FROM sup_pays
  WHERE status IN ('cleared','void_requested') OR due_date IS NOT NULL GROUP BY invoice_id
), ret_rels AS (
  SELECT bill_id AS id,bill_reference AS reference,currency,approved_released,
    release_document_id AS document_id,release_document_revision AS document_revision
  FROM contractor_retention_balances WHERE project_id=$1 AND approved_released>0
), ret_pays AS (
  SELECT d.id,d.bill_id,d.instrument_reference,d.currency,d.amount,d.due_date,
    d.settled_on,d.status,d.document_id,d.document_revision
  FROM retention_payout_register d JOIN ret_rels r ON r.id=d.bill_id
  WHERE d.project_id=$1 AND d.status IN ('recorded','cleared','void_requested')
), ret_dated_or_paid AS (
  SELECT bill_id,sum(amount) AS amount FROM ret_pays
  WHERE status IN ('cleared','void_requested') OR due_date IS NOT NULL GROUP BY bill_id
), direct_exp AS (
  SELECT id,entry_id,bank_reference AS reference,currency,amount,settled_on,document_id,document_revision
  FROM direct_expense_payment_register WHERE project_id=$1 AND status IN ('cleared','void_requested')
), direct_due AS (
  SELECT e.id,e.reference,e.currency,e.document_id,e.document_revision,
    e.amount-coalesce((SELECT sum(p.amount) FROM direct_exp p WHERE p.entry_id=e.id),0) AS remaining
  FROM expenditure_register e WHERE e.project_id=$1 AND e.invoice_id IS NULL AND e.bill_id IS NULL AND e.status IN ('posted','reversal_requested')
), entries(kind,id,reference,currency,amount,day,document,revision,stage) AS (
  SELECT 'budget',id,'Budget R'||revision,currency,total,NULL::date,NULL::uuid,NULL::integer,'budget'
    FROM budget
  UNION ALL SELECT 'work_order',w.id,w.reference,w.currency,sum(l.amount),(w.decided_at AT TIME ZONE 'UTC')::date,NULL,NULL,'committed'
    FROM issued_contracts w JOIN work_order_lines l ON (l.project_id,l.order_id)=(w.project_id,w.id)
    GROUP BY w.id,w.reference,w.currency,w.decided_at
  UNION ALL SELECT 'variation',v.id,v.reference,w.currency,v.amount_delta,(r.reviewed_at AT TIME ZONE 'UTC')::date,
    v.document_id,v.document_revision,'committed'
    FROM contractor_variations v JOIN issued_contracts w ON (w.project_id,w.id)=(v.project_id,v.order_id)
    JOIN contractor_variation_reviews r ON (r.project_id,r.variation_id)=(v.project_id,v.id) AND r.decision='approved'
  UNION ALL SELECT 'purchase_delivery',id,'PO-'||number||' Â· '||code,currency,
    round(cumulative*rate,2)-round((cumulative-quantity)*rate,2),due,document_id,document_revision,'committed'
    FROM deliveries
  UNION ALL SELECT 'purchase_charges',id,'PO-'||number||' Â· freight and tax',currency,charges,
    delivery_on,document_id,document_revision,'committed' FROM orders WHERE charges<>0
  UNION ALL SELECT 'certificate',id,reference,currency,net_payable,(certified_at AT TIME ZONE 'UTC')::date,
    document_id,document_revision,'certified' FROM certs
  UNION ALL SELECT 'scheduled_tranche',id,instrument_reference,currency,amount,due_date,document_id,document_revision,'scheduled'
    FROM tranches WHERE status='recorded' AND due_date IS NOT NULL
  UNION ALL SELECT 'cleared_tranche',id,instrument_reference,currency,amount,settled_on,document_id,document_revision,'cleared'
    FROM tranches WHERE status IN ('cleared','void_requested')
  UNION ALL SELECT 'undated_payable',c.id,c.reference,c.currency,c.net_payable-coalesce(t.amount,0),NULL,
    c.document_id,c.document_revision,'unscheduled'
    FROM certs c LEFT JOIN dated_or_paid t ON t.certificate_id=c.id WHERE c.net_payable>coalesce(t.amount,0)
  UNION ALL SELECT 'supplier_invoice',id,reference,currency,stated_total,issued_on,document_id,document_revision,'supplier_payable'
    FROM sup_invs
  UNION ALL SELECT 'scheduled_supplier_payment',id,instrument_reference,currency,amount,due_date,document_id,document_revision,'supplier_scheduled'
    FROM sup_pays WHERE status='recorded' AND due_date IS NOT NULL
  UNION ALL SELECT 'cleared_supplier_payment',id,instrument_reference,currency,amount,settled_on,document_id,document_revision,'supplier_cleared'
    FROM sup_pays WHERE status IN ('cleared','void_requested')
  UNION ALL SELECT 'undated_supplier_payable',s.id,s.reference,s.currency,s.stated_total-coalesce(p.amount,0),NULL,
    s.document_id,s.document_revision,'supplier_unscheduled'
    FROM sup_invs s LEFT JOIN sup_dated_or_paid p ON p.invoice_id=s.id WHERE s.stated_total>coalesce(p.amount,0)
  UNION ALL SELECT 'retention_release',id,'Retention Â· '||reference,currency,approved_released,NULL::date,document_id,document_revision,'retention_payable'
    FROM ret_rels
  UNION ALL SELECT 'scheduled_retention_payout',id,instrument_reference,currency,amount,due_date,document_id,document_revision,'retention_scheduled'
    FROM ret_pays WHERE status='recorded' AND due_date IS NOT NULL
  UNION ALL SELECT 'cleared_retention_payout',id,instrument_reference,currency,amount,settled_on,document_id,document_revision,'retention_cleared'
    FROM ret_pays WHERE status IN ('cleared','void_requested')
  UNION ALL SELECT 'undated_retention_payout',r.id,'Retention Â· '||r.reference,r.currency,r.approved_released-coalesce(p.amount,0),NULL,
    r.document_id,r.document_revision,'retention_unscheduled'
    FROM ret_rels r LEFT JOIN ret_dated_or_paid p ON p.bill_id=r.id WHERE r.approved_released>coalesce(p.amount,0)
  UNION ALL SELECT 'undated_direct_payable',id,reference,currency,remaining,NULL,document_id,document_revision,'direct_outstanding'
    FROM direct_due WHERE remaining>0
  UNION ALL SELECT 'direct_expenditure',id,reference,currency,amount,settled_on,document_id,document_revision,'direct_expenditure'
    FROM direct_exp
  UNION ALL SELECT 'expected_collection',id,reference,currency,outstanding,due_on,document_id,document_revision,'expected'
    FROM customer_invoice_balances WHERE project_id=$1 AND outstanding>0
  UNION ALL SELECT 'customer_receipt',id,reference,currency,amount,settled_on,document_id,document_revision,'received'
    FROM customer_receipt_register WHERE project_id=$1 AND status IN ('cleared','void_requested')
), selected AS (
  SELECT * FROM entries WHERE $2::text IS NULL OR currency=$2
), displayed AS (
  SELECT * FROM selected WHERE day IS NULL OR (
    ($3::text IS NULL OR day>=($3||'-01')::date) AND
    ($4::text IS NULL OR day<(($4||'-01')::date+interval '1 month')))
), summary AS (
  SELECT currency,max(amount) FILTER(WHERE stage='budget')::text AS budget,
    coalesce(sum(amount) FILTER(WHERE stage='expected'),0.00)::text AS "expectedCollections",
    coalesce(sum(amount) FILTER(WHERE stage='received'),0.00)::text AS received,
    (coalesce(sum(amount) FILTER(WHERE stage='received'),0.00)
      - coalesce(sum(amount) FILTER(WHERE stage IN ('cleared','supplier_cleared','retention_cleared','direct_expenditure')),0.00))::text AS "netCleared",
    (SELECT revision FROM budget b WHERE b.currency=e.currency) AS "budgetRevision",
    coalesce(sum(amount) FILTER(WHERE stage='committed'),0.00)::text AS committed,
    coalesce(sum(amount) FILTER(WHERE stage='certified'),0.00)::text AS certified,
    coalesce(sum(amount) FILTER(WHERE stage='scheduled'),0.00)::text AS scheduled,
    coalesce(sum(amount) FILTER(WHERE stage='cleared'),0.00)::text AS cleared,
    coalesce(sum(amount) FILTER(WHERE stage='unscheduled'),0.00)::text AS unscheduled,
    coalesce(sum(amount) FILTER(WHERE stage IN ('scheduled','unscheduled')),0.00)::text AS outstanding,
    coalesce(sum(amount) FILTER(WHERE stage='supplier_payable'),0.00)::text AS "supplierPayable",
    coalesce(sum(amount) FILTER(WHERE stage='supplier_scheduled'),0.00)::text AS "supplierScheduled",
    coalesce(sum(amount) FILTER(WHERE stage='supplier_cleared'),0.00)::text AS "supplierCleared",
    coalesce(sum(amount) FILTER(WHERE stage IN ('supplier_scheduled','supplier_unscheduled')),0.00)::text AS "supplierOutstanding",
    coalesce(sum(amount) FILTER(WHERE stage='retention_payable'),0.00)::text AS "retentionPayable",
    coalesce(sum(amount) FILTER(WHERE stage='retention_scheduled'),0.00)::text AS "retentionScheduled",
    coalesce(sum(amount) FILTER(WHERE stage='retention_cleared'),0.00)::text AS "retentionCleared",
    coalesce(sum(amount) FILTER(WHERE stage IN ('retention_scheduled','retention_unscheduled')),0.00)::text AS "retentionOutstanding",
    coalesce(sum(amount) FILTER(WHERE stage='direct_expenditure'),0.00)::text AS "directExpenditure",
    coalesce(sum(amount) FILTER(WHERE stage IN ('cleared','supplier_cleared','retention_cleared','direct_expenditure')),0.00)::text AS "totalClearedOutflows",
    coalesce(sum(amount) FILTER(WHERE stage='direct_outstanding'),0.00)::text AS "directOutstanding",
    coalesce(sum(amount) FILTER(WHERE stage IN ('scheduled','unscheduled','supplier_scheduled','supplier_unscheduled','retention_scheduled','retention_unscheduled','direct_outstanding')),0.00)::text AS "totalOutstandingPayables"
  FROM selected e GROUP BY currency
), months AS (
  SELECT to_char(day,'YYYY-MM') AS month,currency,
    coalesce(sum(amount) FILTER(WHERE stage='expected'),0.00)::text AS "expectedCollections",
    coalesce(sum(amount) FILTER(WHERE stage='received'),0.00)::text AS received,
    (coalesce(sum(amount) FILTER(WHERE stage='received'),0.00)
      - coalesce(sum(amount) FILTER(WHERE stage IN ('cleared','supplier_cleared','retention_cleared','direct_expenditure')),0.00))::text AS "netCleared",
    coalesce(sum(amount) FILTER(WHERE stage='committed'),0.00)::text AS committed,
    coalesce(sum(amount) FILTER(WHERE stage='certified'),0.00)::text AS certified,
    coalesce(sum(amount) FILTER(WHERE stage='scheduled'),0.00)::text AS scheduled,
    coalesce(sum(amount) FILTER(WHERE stage='cleared'),0.00)::text AS cleared,
    coalesce(sum(amount) FILTER(WHERE stage='supplier_cleared'),0.00)::text AS "supplierCleared",
    coalesce(sum(amount) FILTER(WHERE stage='retention_cleared'),0.00)::text AS "retentionCleared",
    coalesce(sum(amount) FILTER(WHERE stage='direct_expenditure'),0.00)::text AS "directExpenditure",
    coalesce(sum(amount) FILTER(WHERE stage IN ('cleared','supplier_cleared','retention_cleared','direct_expenditure')),0.00)::text AS "totalClearedOutflows"
  FROM displayed WHERE day IS NOT NULL GROUP BY 1,2
)
SELECT transaction_timestamp() AS "asOf",
  coalesce((SELECT jsonb_agg(to_jsonb(s) ORDER BY currency) FROM summary s),'[]') AS currencies,
  coalesce((SELECT jsonb_agg(to_jsonb(m) ORDER BY month,currency) FROM months m),'[]') AS periods,
  coalesce((SELECT jsonb_agg(jsonb_build_object('kind',kind,'id',id,'reference',reference,'currency',currency,
    'amount',amount::text,'date',day::text,'document',document,'documentRevision',revision)
    ORDER BY day NULLS LAST,currency,kind,reference,id) FROM displayed),'[]') AS sources`;

@Controller("v1/projects/:p/cash-flow")
export class CashFlowController {
  @Get()
  @Header("Cache-Control", "private, no-store")
  async report(
    @Req() req: IncomingMessage,
    @Param("p") project: string,
    @Query() query: unknown,
  ) {
    const user = await identity(req);
    const filter = filters.parse(query);
    return transaction(async (db) => {
      await db.query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ");
      await projectCapability(db, project, user.id, "commercial");
      const {
        rows: [report],
      } = await db.query(cashFlow, [
        project,
        filter.currency ?? null,
        filter.from ?? null,
        filter.to ?? null,
      ]);
      return report;
    });
  }
}
