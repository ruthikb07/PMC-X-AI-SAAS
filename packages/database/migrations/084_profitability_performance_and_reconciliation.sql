-- 1. Project Profitability Summary View (E15)
-- Strictly keeps earned revenue (net of tax), tax, actual cost, and forecast EAC separate.
CREATE VIEW project_profitability_by_currency AS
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
      SELECT project_id, currency, amount AS amt FROM expenditure_register
      WHERE invoice_id IS NULL AND bill_id IS NULL AND status IN ('posted','reversal_requested')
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

-- 2. Source-Linked Contractor Performance Summary & Persisted Reviews (H08)
CREATE VIEW contractor_performance_metrics AS
  WITH latest_profiles AS (
    SELECT DISTINCT ON (c.project_id, c.id)
      c.project_id, c.id AS contractor_id, c.code, cr.revision, cr.name, cr.trade, cr.active
    FROM contractors c
    JOIN contractor_revisions cr ON (cr.project_id,cr.contractor_id) = (c.project_id,c.id)
    ORDER BY c.project_id, c.id, cr.revision DESC
  ),
  contractor_orders AS (
    SELECT o.project_id, o.contractor_id, o.id AS order_id, o.package_id, bo.currency,
      coalesce(sum(ol.amount),0)::numeric(32,2) AS original_value,
      coalesce(sum(el.amount),0)::numeric(32,2) AS effective_value
    FROM work_orders o
    JOIN work_order_decisions d ON (d.project_id,d.order_id) = (o.project_id,o.id) AND d.decision = 'issued'
    JOIN boq_versions bo ON (bo.project_id,bo.revision) = (o.project_id,o.boq_revision)
    JOIN work_order_lines ol ON (ol.project_id,ol.order_id) = (o.project_id,o.id)
    JOIN effective_work_order_lines el ON (el.project_id,el.order_id,el.code) = (ol.project_id,ol.order_id,ol.code)
    GROUP BY o.project_id, o.contractor_id, o.id, o.package_id, bo.currency
  ),
  order_stats AS (
    SELECT project_id, contractor_id,
      count(*)::int AS issued_orders_count,
      coalesce(sum(original_value),0)::numeric(32,2) AS original_order_value,
      coalesce(sum(effective_value),0)::numeric(32,2) AS effective_order_value
    FROM contractor_orders
    GROUP BY project_id, contractor_id
  ),
  var_stats AS (
    SELECT co.project_id, co.contractor_id,
      count(*) FILTER (WHERE r.decision = 'approved')::int AS approved_variations_count,
      count(*) FILTER (WHERE r.decision = 'returned')::int AS returned_variations_count,
      coalesce(sum(v.amount_delta) FILTER (WHERE r.decision = 'approved'),0)::numeric(32,2) AS net_variation_delta
    FROM contractor_orders co
    JOIN contractor_variations v ON (v.project_id,v.order_id) = (co.project_id,co.order_id)
    LEFT JOIN contractor_variation_reviews r ON (r.project_id,r.variation_id) = (v.project_id,v.id)
    GROUP BY co.project_id, co.contractor_id
  ),
  bill_stats AS (
    SELECT co.project_id, co.contractor_id,
      count(DISTINCT b.id) FILTER (WHERE r.decision = 'accepted')::int AS accepted_bills_count,
      count(DISTINCT b.id) FILTER (WHERE r.decision = 'returned')::int AS returned_bills_count,
      count(DISTINCT b.id) FILTER (WHERE rev.decision = 'reversed')::int AS reversed_bills_count,
      coalesce(sum(b.current_gross) FILTER (WHERE eff.bill_id IS NOT NULL),0)::numeric(32,2) AS effective_billed_gross
    FROM contractor_orders co
    JOIN contractor_bills b ON (b.project_id,b.order_id) = (co.project_id,co.order_id)
    LEFT JOIN contractor_bill_reviews r ON (r.project_id,r.bill_id) = (b.project_id,b.id)
    LEFT JOIN contractor_reversal_reviews rev ON (rev.project_id,rev.bill_id) = (b.project_id,b.id)
    LEFT JOIN effective_contractor_bill_reviews eff ON (eff.project_id,eff.bill_id) = (b.project_id,b.id)
    GROUP BY co.project_id, co.contractor_id
  ),
  ipc_stats AS (
    SELECT co.project_id, co.contractor_id,
      count(DISTINCT pc.id)::int AS certified_ipcs_count,
      coalesce(sum(pc.net_payable),0)::numeric(32,2) AS certified_net_payable,
      coalesce(sum(bal.cleared_paid),0)::numeric(32,2) AS cleared_paid
    FROM contractor_orders co
    JOIN payment_certificate_register pc ON (pc.project_id,pc.order_id) = (co.project_id,co.order_id) AND pc.status IN ('certified','void_requested')
    LEFT JOIN certified_payment_balances bal ON (bal.project_id,bal.certificate_id) = (pc.project_id,pc.id)
    GROUP BY co.project_id, co.contractor_id
  ),
  contractor_pkgs AS (
    SELECT DISTINCT project_id, contractor_id, package_id FROM contractor_orders
  ),
  sched_stats AS (
    SELECT cp.project_id, cp.contractor_id,
      count(t.id)::int AS tasks_total,
      count(t.id) FILTER (WHERE t.due < CURRENT_DATE AND coalesce(ef.approved_qty,0) < t.planned)::int AS tasks_overdue,
      coalesce(sum(t.planned),0)::numeric(15,3) AS planned_qty,
      coalesce(sum(least(t.planned, coalesce(ef.approved_qty,0))),0)::numeric(15,3) AS approved_qty
    FROM contractor_pkgs cp
    JOIN tasks t ON (t.project_id,t.package_id) = (cp.project_id,cp.package_id)
    LEFT JOIN (
      SELECT project_id, task_id, sum(quantity) AS approved_qty
      FROM effective_field_reports GROUP BY project_id, task_id
    ) ef ON (ef.project_id,ef.task_id) = (t.project_id,t.id)
    GROUP BY cp.project_id, cp.contractor_id
  ),
  qual_stats AS (
    SELECT cp.project_id, cp.contractor_id,
      count(DISTINCT q.id)::int AS inspections_total,
      count(DISTINCT q.id) FILTER (WHERE ir.decision = 'recorded')::int AS inspections_recorded,
      count(DISTINCT q.id) FILTER (WHERE ir.decision = 'returned')::int AS inspections_returned,
      count(DISTINCT fd.id)::int AS defects_total
    FROM contractor_pkgs cp
    LEFT JOIN quality_inspections q ON (q.project_id,q.package_id) = (cp.project_id,cp.package_id)
    LEFT JOIN inspection_reviews ir ON (ir.project_id,ir.inspection_id) = (q.project_id,q.id)
    LEFT JOIN field_defects fd ON (fd.project_id,fd.package_id) = (cp.project_id,cp.package_id)
    GROUP BY cp.project_id, cp.contractor_id
  ),
  ncr_stats AS (
    SELECT cp.project_id, cp.contractor_id,
      count(DISTINCT n.id)::int AS ncr_total,
      count(DISTINCT n.id) FILTER (WHERE n.status <> 'closed')::int AS ncr_open
    FROM contractor_pkgs cp
    LEFT JOIN quality_inspections qi ON (qi.project_id,qi.package_id) = (cp.project_id,cp.package_id)
    LEFT JOIN field_defects fd ON (fd.project_id,fd.package_id) = (cp.project_id,cp.package_id)
    JOIN nonconformances nc ON nc.project_id = cp.project_id AND (nc.inspection_id = qi.id OR nc.defect_id = fd.id)
    JOIN nonconformance_register n ON (n.project_id,n.id) = (nc.project_id,nc.id)
    GROUP BY cp.project_id, cp.contractor_id
  ),
  safety_stats AS (
    SELECT cp.project_id, cp.contractor_id,
      count(DISTINCT so.id)::int AS safety_observations_count,
      count(DISTINCT si.id)::int AS safety_incidents_count
    FROM contractor_pkgs cp
    LEFT JOIN safety_observations so ON (so.project_id,so.package_id) = (cp.project_id,cp.package_id)
    LEFT JOIN safety_incidents si ON (si.project_id,si.package_id) = (cp.project_id,cp.package_id)
    GROUP BY cp.project_id, cp.contractor_id
  ),
  calc AS (
    SELECT lp.*,
      coalesce(os.issued_orders_count,0) AS issued_orders_count,
      coalesce(os.original_order_value,0)::numeric(32,2) AS original_order_value,
      coalesce(os.effective_order_value,0)::numeric(32,2) AS effective_order_value,
      coalesce(vs.approved_variations_count,0) AS approved_variations_count,
      coalesce(vs.returned_variations_count,0) AS returned_variations_count,
      coalesce(vs.net_variation_delta,0)::numeric(32,2) AS net_variation_delta,
      coalesce(bs.accepted_bills_count,0) AS accepted_bills_count,
      coalesce(bs.returned_bills_count,0) AS returned_bills_count,
      coalesce(bs.reversed_bills_count,0) AS reversed_bills_count,
      coalesce(bs.effective_billed_gross,0)::numeric(32,2) AS effective_billed_gross,
      coalesce(ip.certified_ipcs_count,0) AS certified_ipcs_count,
      coalesce(ip.certified_net_payable,0)::numeric(32,2) AS certified_net_payable,
      coalesce(ip.cleared_paid,0)::numeric(32,2) AS cleared_paid,
      coalesce(ss.tasks_total,0) AS tasks_total,
      coalesce(ss.tasks_overdue,0) AS tasks_overdue,
      coalesce(ss.planned_qty,0)::numeric(15,3) AS planned_qty,
      coalesce(ss.approved_qty,0)::numeric(15,3) AS approved_qty,
      coalesce(qs.inspections_total,0) AS inspections_total,
      coalesce(qs.inspections_recorded,0) AS inspections_recorded,
      coalesce(qs.inspections_returned,0) AS inspections_returned,
      coalesce(qs.defects_total,0) AS defects_total,
      coalesce(ns.ncr_total,0) AS ncr_total,
      coalesce(ns.ncr_open,0) AS ncr_open,
      coalesce(sf.safety_observations_count,0) AS safety_observations_count,
      coalesce(sf.safety_incidents_count,0) AS safety_incidents_count,
      -- Source-linked component scores (0.00 - 100.00)
      CASE WHEN coalesce(ss.tasks_total,0) = 0 THEN 100.00
        ELSE round(greatest(0, (ss.tasks_total - ss.tasks_overdue)::numeric * 100 / ss.tasks_total), 2)
      END AS schedule_score,
      CASE WHEN (coalesce(qs.inspections_recorded,0) + coalesce(qs.inspections_returned,0) + coalesce(ns.ncr_open,0) + coalesce(sf.safety_incidents_count,0)) = 0 THEN 100.00
        ELSE round(greatest(0,
          (CASE WHEN coalesce(qs.inspections_recorded,0) + coalesce(qs.inspections_returned,0) > 0
            THEN (qs.inspections_recorded::numeric * 100 / (qs.inspections_recorded + qs.inspections_returned))
            ELSE 100.00 END)
          - least(40, coalesce(ns.ncr_open,0) * 10)
          - least(30, coalesce(sf.safety_incidents_count,0) * 15)
        ), 2)
      END AS quality_score,
      CASE WHEN (coalesce(bs.accepted_bills_count,0) + coalesce(bs.returned_bills_count,0)) = 0 THEN 100.00
        ELSE round(greatest(0,
          (bs.accepted_bills_count::numeric * 100 / (bs.accepted_bills_count + bs.returned_bills_count))
          - least(25, coalesce(bs.reversed_bills_count,0) * 10)
        ), 2)
      END AS commercial_score
    FROM latest_profiles lp
    LEFT JOIN order_stats os USING (project_id, contractor_id)
    LEFT JOIN var_stats vs USING (project_id, contractor_id)
    LEFT JOIN bill_stats bs USING (project_id, contractor_id)
    LEFT JOIN ipc_stats ip USING (project_id, contractor_id)
    LEFT JOIN sched_stats ss USING (project_id, contractor_id)
    LEFT JOIN qual_stats qs USING (project_id, contractor_id)
    LEFT JOIN ncr_stats ns USING (project_id, contractor_id)
    LEFT JOIN safety_stats sf USING (project_id, contractor_id)
  )
  SELECT *,
    round(schedule_score * 0.40 + quality_score * 0.35 + commercial_score * 0.25, 2) AS composite_score
  FROM calc;

CREATE TABLE contractor_performance_reviews (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id uuid NOT NULL REFERENCES projects(id),
  contractor_id uuid NOT NULL,
  contractor_revision integer NOT NULL,
  period_from date NOT NULL,
  period_to date NOT NULL CHECK(period_to >= period_from),
  schedule_score numeric(5,2) NOT NULL CHECK(schedule_score BETWEEN 0 AND 100),
  quality_score numeric(5,2) NOT NULL CHECK(quality_score BETWEEN 0 AND 100),
  commercial_score numeric(5,2) NOT NULL CHECK(commercial_score BETWEEN 0 AND 100),
  composite_score numeric(5,2) NOT NULL CHECK(composite_score BETWEEN 0 AND 100),
  metrics_snapshot jsonb NOT NULL CHECK(jsonb_typeof(metrics_snapshot) = 'object'),
  summary text NOT NULL CHECK(length(trim(summary)) BETWEEN 1 AND 1600),
  document_id uuid NOT NULL,
  document_revision integer NOT NULL,
  actor text NOT NULL,
  operation uuid NOT NULL,
  fingerprint text NOT NULL,
  submitted_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE(project_id,id),
  UNIQUE(project_id,actor,operation),
  FOREIGN KEY(project_id,contractor_id,contractor_revision) REFERENCES contractor_revisions(project_id,contractor_id,revision),
  FOREIGN KEY(project_id,document_id) REFERENCES documents(project_id,id),
  FOREIGN KEY(document_id,document_revision) REFERENCES document_revisions(document_id,revision),
  FOREIGN KEY(project_id,actor) REFERENCES members(project_id,user_id)
);

CREATE TABLE contractor_performance_review_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id uuid NOT NULL,
  review_id uuid NOT NULL,
  version integer NOT NULL CHECK(version > 0),
  action text NOT NULL CHECK(action IN ('approve','return')),
  reason text NOT NULL CHECK(length(trim(reason)) BETWEEN 1 AND 1600),
  actor text NOT NULL,
  operation uuid NOT NULL,
  fingerprint text NOT NULL,
  recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE(project_id,id),
  UNIQUE(project_id,review_id,version),
  UNIQUE(project_id,actor,operation),
  FOREIGN KEY(project_id,review_id) REFERENCES contractor_performance_reviews(project_id,id),
  FOREIGN KEY(project_id,actor) REFERENCES members(project_id,user_id)
);

CREATE VIEW contractor_performance_review_register AS
  SELECT r.*,
    coalesce(v.version,0) AS version,
    v.actor AS last_actor,
    CASE v.action
      WHEN 'approve' THEN 'approved'
      WHEN 'return' THEN 'returned'
      ELSE 'submitted'
    END AS status,
    v.reason AS review_reason,
    v.recorded_at AS reviewed_at
  FROM contractor_performance_reviews r
  LEFT JOIN LATERAL (
    SELECT version, actor, action, reason, recorded_at FROM contractor_performance_review_events
    WHERE project_id = r.project_id AND review_id = r.id
    ORDER BY version DESC LIMIT 1
  ) v ON true;

CREATE FUNCTION validate_contractor_performance_write() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  metrics contractor_performance_metrics%ROWTYPE;
  prior contractor_performance_review_register%ROWTYPE;
  doc_rev integer;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended(NEW.project_id::text,7));
  PERFORM pg_advisory_xact_lock(hashtextextended(NEW.project_id::text,85));
  PERFORM 1 FROM members WHERE project_id = NEW.project_id AND user_id = NEW.actor AND role = 'manager' AND revoked_at IS NULL FOR SHARE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Project manager required' USING ERRCODE = 'P0403';
  END IF;

  IF TG_TABLE_NAME = 'contractor_performance_reviews' THEN
    IF NEW.period_to > ((now() AT TIME ZONE 'UTC') + interval '14 hours')::date THEN
      RAISE EXCEPTION 'Evaluation period end date cannot be in the future' USING ERRCODE = '23514';
    END IF;
    SELECT * INTO metrics FROM contractor_performance_metrics
      WHERE project_id = NEW.project_id AND contractor_id = NEW.contractor_id;
    IF NOT FOUND OR metrics.revision <> NEW.contractor_revision THEN
      RAISE EXCEPTION 'Select a current project contractor for performance evaluation' USING ERRCODE = 'P0409';
    END IF;
    PERFORM 1 FROM documents WHERE project_id = NEW.project_id AND id = NEW.document_id FOR SHARE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Performance review evidence document unavailable' USING ERRCODE = 'P0409';
    END IF;
    SELECT max(revision) INTO doc_rev FROM document_revisions WHERE project_id = NEW.project_id AND document_id = NEW.document_id;
    IF doc_rev IS DISTINCT FROM NEW.document_revision THEN
      RAISE EXCEPTION 'Select the current issued revision of the evaluation evidence' USING ERRCODE = 'P0409';
    END IF;
    NEW.schedule_score := metrics.schedule_score;
    NEW.quality_score := metrics.quality_score;
    NEW.commercial_score := metrics.commercial_score;
    NEW.composite_score := metrics.composite_score;
    NEW.metrics_snapshot := to_jsonb(metrics);

  ELSE
    SELECT * INTO prior FROM contractor_performance_review_register WHERE project_id = NEW.project_id AND id = NEW.review_id;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Contractor performance review unavailable' USING ERRCODE = 'P0409';
    END IF;
    IF prior.status <> 'submitted' OR prior.version + 1 <> NEW.version THEN
      RAISE EXCEPTION 'This contractor performance review has already been decided' USING ERRCODE = 'P0409';
    END IF;
    IF prior.actor = NEW.actor THEN
      RAISE EXCEPTION 'A different project manager must approve or return this contractor review' USING ERRCODE = 'P0403';
    END IF;
    IF NEW.action = 'approve' THEN
      SELECT max(revision) INTO doc_rev FROM document_revisions WHERE project_id = NEW.project_id AND document_id = prior.document_id;
      IF doc_rev IS DISTINCT FROM prior.document_revision THEN
        RAISE EXCEPTION 'Evaluation evidence document was superseded; return and resubmit against current revision' USING ERRCODE = 'P0409';
      END IF;
    END IF;
  END IF;
  RETURN NEW;
END $$;

CREATE TRIGGER validate_contractor_performance_review BEFORE INSERT ON contractor_performance_reviews FOR EACH ROW EXECUTE FUNCTION validate_contractor_performance_write();
CREATE TRIGGER validate_contractor_performance_event BEFORE INSERT ON contractor_performance_review_events FOR EACH ROW EXECUTE FUNCTION validate_contractor_performance_write();
CREATE TRIGGER immutable_contractor_performance_reviews BEFORE UPDATE OR DELETE ON contractor_performance_reviews FOR EACH ROW EXECUTE FUNCTION deny_change();
CREATE TRIGGER immutable_contractor_performance_events BEFORE UPDATE OR DELETE ON contractor_performance_review_events FOR EACH ROW EXECUTE FUNCTION deny_change();
