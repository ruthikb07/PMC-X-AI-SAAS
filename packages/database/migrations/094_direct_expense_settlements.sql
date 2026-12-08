-- Direct costs remain accruals until a separately reviewed bank settlement is cleared.
CREATE TABLE direct_expense_payments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id uuid NOT NULL, entry_id uuid NOT NULL,
  amount numeric(32,2) NOT NULL CHECK(amount>0),
  bank_reference text NOT NULL CHECK(length(trim(bank_reference)) BETWEEN 1 AND 140),
  settled_on date NOT NULL, document_id uuid NOT NULL, document_revision integer NOT NULL,
  actor text NOT NULL, operation uuid NOT NULL, fingerprint text NOT NULL,
  recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE(project_id,id), UNIQUE(project_id,actor,operation),
  FOREIGN KEY(project_id,entry_id) REFERENCES expenditure_entries(project_id,id),
  FOREIGN KEY(project_id,actor) REFERENCES members(project_id,user_id),
  FOREIGN KEY(project_id,document_id) REFERENCES documents(project_id,id),
  FOREIGN KEY(document_id,document_revision) REFERENCES document_revisions(document_id,revision)
);
CREATE INDEX direct_payment_entry ON direct_expense_payments(project_id,entry_id);
CREATE TABLE direct_expense_payment_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id uuid NOT NULL, payment_id uuid NOT NULL, version integer NOT NULL CHECK(version>0),
  action text NOT NULL CHECK(action IN ('clear','return','request_void','void','decline_void')),
  reason text NOT NULL CHECK(length(trim(reason)) BETWEEN 1 AND 1600),
  actor text NOT NULL, operation uuid NOT NULL, fingerprint text NOT NULL,
  recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE(project_id,payment_id,version), UNIQUE(project_id,actor,operation),
  FOREIGN KEY(project_id,payment_id) REFERENCES direct_expense_payments(project_id,id),
  FOREIGN KEY(project_id,actor) REFERENCES members(project_id,user_id)
);
CREATE VIEW direct_expense_payment_register AS
SELECT p.*,e.currency,e.reference AS expense_reference,coalesce(v.version,0) AS version,v.actor AS last_actor,
  CASE v.action WHEN 'clear' THEN 'cleared' WHEN 'return' THEN 'returned' WHEN 'request_void' THEN 'void_requested'
    WHEN 'void' THEN 'voided' WHEN 'decline_void' THEN 'cleared' ELSE 'recorded' END AS status
FROM direct_expense_payments p JOIN expenditure_entries e ON (e.project_id,e.id)=(p.project_id,p.entry_id)
LEFT JOIN LATERAL (SELECT version,action,actor FROM direct_expense_payment_events
  WHERE project_id=p.project_id AND payment_id=p.id ORDER BY version DESC LIMIT 1) v ON true;

CREATE FUNCTION validate_direct_expense_payment() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE prior direct_expense_payment_register%ROWTYPE; expense expenditure_register%ROWTYPE; allocated numeric;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended(NEW.project_id::text,73));
  PERFORM 1 FROM members WHERE project_id=NEW.project_id AND user_id=NEW.actor AND role='manager' AND revoked_at IS NULL FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Project manager required' USING ERRCODE='P0403'; END IF;
  IF TG_TABLE_NAME='direct_expense_payments' THEN
    SELECT * INTO expense FROM expenditure_register WHERE project_id=NEW.project_id AND id=NEW.entry_id;
    IF NOT FOUND OR expense.status<>'posted' OR expense.bill_id IS NOT NULL OR expense.invoice_id IS NOT NULL
    THEN RAISE EXCEPTION 'A posted direct expense is required' USING ERRCODE='P0409'; END IF;
    IF NEW.settled_on>(now() AT TIME ZONE 'UTC')::date THEN RAISE EXCEPTION 'Settlement date is in the future' USING ERRCODE='23514'; END IF;
    PERFORM check_customer_invoice_evidence(NEW.project_id,NEW.document_id,NEW.document_revision);
    SELECT coalesce(sum(amount),0) INTO allocated FROM direct_expense_payment_register
      WHERE project_id=NEW.project_id AND entry_id=NEW.entry_id AND status IN ('recorded','cleared','void_requested');
    IF allocated+NEW.amount>expense.amount THEN RAISE EXCEPTION 'Payment exceeds the available expense balance' USING ERRCODE='P0409'; END IF;
    IF EXISTS(SELECT 1 FROM direct_expense_payment_register WHERE project_id=NEW.project_id AND entry_id=NEW.entry_id
      AND upper(trim(bank_reference))=upper(trim(NEW.bank_reference)) AND status IN ('recorded','cleared','void_requested'))
    THEN RAISE EXCEPTION 'Bank reference already assigned to this expense' USING ERRCODE='P0409'; END IF;
  ELSE
    SELECT * INTO prior FROM direct_expense_payment_register WHERE project_id=NEW.project_id AND id=NEW.payment_id;
    IF NOT FOUND OR prior.version+1<>NEW.version THEN RAISE EXCEPTION 'Refresh the payment before deciding' USING ERRCODE='P0409'; END IF;
    IF prior.status='recorded' AND NEW.action IN ('clear','return') THEN
      IF NEW.actor=prior.actor THEN RAISE EXCEPTION 'A different manager must review the payment' USING ERRCODE='P0403'; END IF;
      IF NEW.action='clear' THEN PERFORM check_customer_invoice_evidence(NEW.project_id,prior.document_id,prior.document_revision); END IF;
    ELSIF prior.status='cleared' AND NEW.action='request_void' THEN NULL;
    ELSIF prior.status='void_requested' AND NEW.action IN ('void','decline_void') THEN
      IF NEW.actor=prior.last_actor THEN RAISE EXCEPTION 'A different manager must review the correction' USING ERRCODE='P0403'; END IF;
    ELSE RAISE EXCEPTION 'This payment decision is unavailable' USING ERRCODE='P0409'; END IF;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER direct_payment_validate BEFORE INSERT ON direct_expense_payments FOR EACH ROW EXECUTE FUNCTION validate_direct_expense_payment();
CREATE TRIGGER direct_payment_event_validate BEFORE INSERT ON direct_expense_payment_events FOR EACH ROW EXECUTE FUNCTION validate_direct_expense_payment();
CREATE TRIGGER immutable_direct_payments BEFORE UPDATE OR DELETE ON direct_expense_payments FOR EACH ROW EXECUTE FUNCTION deny_change();
CREATE TRIGGER immutable_direct_payment_events BEFORE UPDATE OR DELETE ON direct_expense_payment_events FOR EACH ROW EXECUTE FUNCTION deny_change();
CREATE FUNCTION guard_settled_expense_reversal() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended(NEW.project_id::text,73));
  IF EXISTS(SELECT 1 FROM direct_expense_payment_register WHERE project_id=NEW.project_id AND entry_id=NEW.entry_id
    AND status IN ('recorded','cleared','void_requested'))
  THEN RAISE EXCEPTION 'Resolve the active bank payments before reversing the expense' USING ERRCODE='P0409'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER guard_direct_expense_reversal BEFORE INSERT ON expenditure_events FOR EACH ROW
  WHEN (NEW.action IN ('request_reversal','reverse')) EXECUTE FUNCTION guard_settled_expense_reversal();

CREATE OR REPLACE VIEW project_profitability_by_currency AS
  WITH approved_est AS (
    SELECT DISTINCT ON (project_id) project_id, currency, revision AS estimate_revision, grand_total AS estimate_total
    FROM project_estimate_register
    WHERE status = 'approved'
    ORDER BY project_id, revision DESC
  ),
  approved_bgt AS (
    SELECT DISTINCT ON (b.project_id) b.project_id, b.currency, b.revision AS budget_revision, b.total AS budget_total
    FROM project_budget_proposals b
    JOIN project_budget_reviews r ON (r.project_id,r.proposal_id) = (b.project_id,b.id)
    WHERE r.decision = 'approved'
    ORDER BY b.project_id, b.revision DESC
  ),
  wo_commit AS (
    SELECT o.project_id, b.currency,
      coalesce(sum(l.amount),0)::numeric(32,2) AS work_order_committed
    FROM work_orders o
    JOIN work_order_decisions d ON (d.project_id,d.order_id) = (o.project_id,o.id) AND d.decision = 'issued'
    JOIN boq_versions b ON (b.project_id,b.revision) = (o.project_id,o.boq_revision)
    JOIN effective_work_order_lines l ON (l.project_id,l.order_id) = (o.project_id,o.id)
    GROUP BY o.project_id, b.currency
  ),
  po_commit AS (
    SELECT p.project_id, o.currency,
      coalesce(sum(o.total),0)::numeric(32,2) AS purchase_committed
    FROM purchase_orders p
    JOIN purchase_order_decisions d ON (d.project_id,d.order_id) = (p.project_id,p.id) AND d.decision = 'issued'
    JOIN purchase_offer_terms o ON o.offer = p.offer_id
    GROUP BY p.project_id, o.currency
  ),
  actual_exp AS (
    SELECT project_id, currency,
      coalesce(sum(amount),0)::numeric(32,2) AS actual_expenditure
    FROM expenditure_register
    WHERE status IN ('posted','reversal_requested')
    GROUP BY project_id, currency
  ),
  cert_costs AS (
    SELECT project_id, currency,
      coalesce(sum(gross_certified),0)::numeric(32,2) AS certified_gross,
      coalesce(sum(tax_amount),0)::numeric(32,2) AS certified_tax,
      coalesce(sum(net_payable),0)::numeric(32,2) AS certified_net
    FROM payment_certificate_register
    WHERE status IN ('certified','void_requested')
    GROUP BY project_id, currency
  ),
  sup_inv AS (
    SELECT project_id, currency,
      coalesce(sum(stated_total - tax),0)::numeric(32,2) AS supplier_net,
      coalesce(sum(tax),0)::numeric(32,2) AS supplier_tax,
      coalesce(sum(stated_total),0)::numeric(32,2) AS supplier_gross
    FROM supplier_invoice_balances
    GROUP BY project_id, currency
  ),
  cleared_out AS (
    SELECT project_id, currency, sum(amt)::numeric(32,2) AS cleared_outflows
    FROM (
      SELECT project_id, currency, amount AS amt FROM payment_disbursement_register WHERE status IN ('cleared','void_requested')
      UNION ALL
      SELECT project_id, currency, amount AS amt FROM supplier_payment_register WHERE status IN ('cleared','void_requested')
      UNION ALL
      SELECT project_id, currency, amount AS amt FROM retention_payout_register WHERE status IN ('cleared','void_requested')
      UNION ALL
      SELECT project_id, currency, amount AS amt FROM direct_expense_payment_register
      WHERE status IN ('cleared','void_requested')
    ) q
    GROUP BY project_id, currency
  ),
  rev_ar AS (
    SELECT project_id, currency,
      coalesce(sum(net),0)::numeric(32,2) AS billed_revenue_net,
      coalesce(sum(tax),0)::numeric(32,2) AS billed_revenue_tax,
      coalesce(sum(gross),0)::numeric(32,2) AS billed_revenue_gross
    FROM customer_invoice_register
    WHERE status IN ('posted','reversal_requested')
    GROUP BY project_id, currency
  ),
  rcpt AS (
    SELECT project_id, currency,
      coalesce(sum(amount),0)::numeric(32,2) AS cleared_receipts
    FROM customer_receipt_register
    WHERE status IN ('cleared','void_requested')
    GROUP BY project_id, currency
  ),
  latest_forecast AS (
    SELECT DISTINCT ON (f.project_id, f.currency) f.project_id, f.currency,
      f.revision AS forecast_revision,
      (f.snapshot->>'eac')::numeric(32,2) AS forecast_eac,
      (f.snapshot->>'etc')::numeric(32,2) AS forecast_etc
    FROM cost_forecasts f
    JOIN cost_forecast_reviews r ON (r.project_id,r.forecast_id) = (f.project_id,f.id)
    WHERE r.decision = 'approved'
    ORDER BY f.project_id, f.currency, f.revision DESC
  ),
  keys AS (
    SELECT project_id, currency FROM approved_est
    UNION SELECT project_id, currency FROM approved_bgt
    UNION SELECT project_id, currency FROM wo_commit
    UNION SELECT project_id, currency FROM po_commit
    UNION SELECT project_id, currency FROM actual_exp
    UNION SELECT project_id, currency FROM cert_costs
    UNION SELECT project_id, currency FROM sup_inv
    UNION SELECT project_id, currency FROM rev_ar
    UNION SELECT project_id, currency FROM rcpt
    UNION SELECT project_id, currency FROM latest_forecast
  )
  SELECT k.project_id, k.currency,
    e.estimate_revision, e.estimate_total,
    b.budget_revision, b.budget_total,
    (coalesce(w.work_order_committed,0) + coalesce(p.purchase_committed,0))::numeric(32,2) AS committed_cost,
    coalesce(a.actual_expenditure,0)::numeric(32,2) AS actual_cost,
    coalesce(c.certified_gross,0)::numeric(32,2) AS certified_contractor_gross,
    coalesce(c.certified_tax,0)::numeric(32,2) AS certified_contractor_tax,
    coalesce(s.supplier_net,0)::numeric(32,2) AS matched_supplier_net,
    coalesce(s.supplier_tax,0)::numeric(32,2) AS matched_supplier_tax,
    coalesce(co.cleared_outflows,0)::numeric(32,2) AS cleared_cash_outflows,
    coalesce(rv.billed_revenue_net,0)::numeric(32,2) AS billed_revenue_net,
    coalesce(rv.billed_revenue_tax,0)::numeric(32,2) AS billed_revenue_tax,
    coalesce(rv.billed_revenue_gross,0)::numeric(32,2) AS billed_revenue_gross,
    coalesce(rc.cleared_receipts,0)::numeric(32,2) AS collected_cash,
    lf.forecast_revision,
    lf.forecast_eac,
    lf.forecast_etc,
    (coalesce(rv.billed_revenue_net,0) - coalesce(a.actual_expenditure,0))::numeric(32,2) AS actual_margin,
    CASE WHEN coalesce(rv.billed_revenue_net,0) > 0
      THEN round((rv.billed_revenue_net - coalesce(a.actual_expenditure,0)) * 100 / rv.billed_revenue_net, 2)
      ELSE NULL END AS actual_margin_percent,
    (coalesce(rc.cleared_receipts,0) - coalesce(co.cleared_outflows,0))::numeric(32,2) AS cash_margin,
    CASE WHEN lf.forecast_eac IS NOT NULL
      THEN (coalesce(rv.billed_revenue_net,0) - lf.forecast_eac)::numeric(32,2)
      ELSE NULL END AS forecast_margin_against_billed,
    CASE WHEN lf.forecast_eac IS NOT NULL AND coalesce(rv.billed_revenue_net,0) > 0
      THEN round((rv.billed_revenue_net - lf.forecast_eac) * 100 / rv.billed_revenue_net, 2)
      ELSE NULL END AS forecast_margin_percent,
    CASE WHEN lf.forecast_eac IS NOT NULL AND b.budget_total IS NOT NULL
      THEN (b.budget_total - lf.forecast_eac)::numeric(32,2)
      ELSE NULL END AS forecast_budget_variance
  FROM keys k
  LEFT JOIN approved_est e USING (project_id, currency)
  LEFT JOIN approved_bgt b USING (project_id, currency)
  LEFT JOIN wo_commit w USING (project_id, currency)
  LEFT JOIN po_commit p USING (project_id, currency)
  LEFT JOIN actual_exp a USING (project_id, currency)
  LEFT JOIN cert_costs c USING (project_id, currency)
  LEFT JOIN sup_inv s USING (project_id, currency)
  LEFT JOIN cleared_out co USING (project_id, currency)
  LEFT JOIN rev_ar rv USING (project_id, currency)
  LEFT JOIN rcpt rc USING (project_id, currency)
  LEFT JOIN latest_forecast lf USING (project_id, currency);
