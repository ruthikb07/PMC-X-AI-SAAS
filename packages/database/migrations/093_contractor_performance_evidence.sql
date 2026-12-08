-- Deterministic money totals have a currency dimension. Historical approved snapshots are retained.
CREATE VIEW contractor_order_currencies AS
SELECT o.project_id,o.id AS order_id,o.contractor_id,o.package_id,o.reference,b.currency,
       (d.decided_at AT TIME ZONE 'UTC')::date AS issued_on
FROM work_orders o JOIN work_order_decisions d ON d.order_id=o.id AND d.decision='issued'
JOIN boq_versions b ON (b.project_id,b.revision)=(o.project_id,o.boq_revision);

CREATE VIEW contractor_currency_metrics AS
WITH orders AS (
 SELECT o.*, (SELECT sum(l.amount) FROM work_order_lines l WHERE l.order_id=o.order_id) original,
   (SELECT sum(l.amount) FROM effective_work_order_lines l WHERE l.order_id=o.order_id) effective
 FROM contractor_order_currencies o
), money AS (
 SELECT project_id,contractor_id,currency,'order' AS kind,original AS amount FROM orders
 UNION ALL SELECT project_id,contractor_id,currency,'effective',effective FROM orders
 UNION ALL SELECT o.project_id,o.contractor_id,o.currency,'variation',v.amount_delta FROM orders o
   JOIN contractor_variations v USING(project_id,order_id) JOIN contractor_variation_reviews r ON r.variation_id=v.id AND r.decision='approved'
 UNION ALL SELECT o.project_id,o.contractor_id,o.currency,'returned_variation',0 FROM orders o
   JOIN contractor_variations v USING(project_id,order_id) JOIN contractor_variation_reviews r ON r.variation_id=v.id AND r.decision='returned'
 UNION ALL SELECT o.project_id,o.contractor_id,o.currency,'bill',b.current_gross FROM orders o
   JOIN contractor_bills b USING(project_id,order_id) JOIN effective_contractor_bill_reviews r ON r.bill_id=b.id
 UNION ALL SELECT o.project_id,o.contractor_id,o.currency,'reversal',0 FROM orders o
   JOIN contractor_bills b USING(project_id,order_id) JOIN contractor_reversal_reviews r ON r.bill_id=b.id AND r.decision='reversed'
 UNION ALL SELECT o.project_id,o.contractor_id,o.currency,'certified',p.net_payable FROM orders o
   JOIN payment_certificate_register p USING(project_id,order_id) WHERE p.status IN ('certified','void_requested')
 UNION ALL SELECT o.project_id,o.contractor_id,o.currency,'paid',b.cleared_paid FROM orders o
   JOIN payment_certificate_register p USING(project_id,order_id) JOIN certified_payment_balances b ON b.certificate_id=p.id
   WHERE p.status IN ('certified','void_requested')
)
SELECT project_id,contractor_id,currency,count(*) FILTER(WHERE kind='order')::int issued_orders_count,
 count(*) FILTER(WHERE kind='variation')::int approved_variations_count,
 count(*) FILTER(WHERE kind='returned_variation')::int returned_variations_count,
 count(*) FILTER(WHERE kind='reversal')::int reversed_bills_count,
 count(*) FILTER(WHERE kind='certified')::int certified_ipcs_count,
 coalesce(sum(amount) FILTER(WHERE kind='order'),0)::numeric(32,2) original_order_value,
 coalesce(sum(amount) FILTER(WHERE kind='effective'),0)::numeric(32,2) effective_order_value,
 coalesce(sum(amount) FILTER(WHERE kind='variation'),0)::numeric(32,2) net_variation_delta,
 coalesce(sum(amount) FILTER(WHERE kind='bill'),0)::numeric(32,2) effective_billed_gross,
 coalesce(sum(amount) FILTER(WHERE kind='certified'),0)::numeric(32,2) certified_net_payable,
 coalesce(sum(amount) FILTER(WHERE kind='paid'),0)::numeric(32,2) cleared_paid
FROM money GROUP BY project_id,contractor_id,currency;

CREATE VIEW contractor_field_sources AS
 SELECT project_id,'task'::text AS kind,id,package_id,name AS label,due AS day FROM tasks
 UNION ALL SELECT project_id,'inspection',id,package_id,area,work_date FROM quality_inspections
 UNION ALL SELECT project_id,'defect',id,package_id,title,observed_on FROM field_defects
 UNION ALL SELECT project_id,'observation',id,package_id,hazard,((observed_at AT TIME ZONE 'UTC')+observed_offset_minutes * interval '1 minute')::date FROM safety_observations
 UNION ALL SELECT project_id,'incident',id,package_id,reference,((occurred_at AT TIME ZONE 'UTC')+offset_minutes * interval '1 minute')::date FROM safety_incidents;

CREATE TABLE contractor_source_assignments (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), project_id uuid NOT NULL, source_kind text NOT NULL, source_id uuid NOT NULL,
 revision int NOT NULL CHECK(revision>0), order_id uuid NOT NULL, reason text NOT NULL CHECK(length(trim(reason)) BETWEEN 1 AND 1600),
 actor text NOT NULL, operation uuid NOT NULL, fingerprint text NOT NULL, recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 UNIQUE(project_id,source_kind,source_id,revision), UNIQUE(project_id,actor,operation),
 FOREIGN KEY(project_id,actor) REFERENCES members(project_id,user_id), FOREIGN KEY(project_id,order_id) REFERENCES work_orders(project_id,id)
);
CREATE FUNCTION validate_contractor_source_assignment() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 PERFORM pg_advisory_xact_lock(hashtextextended(NEW.project_id::text,85));
 PERFORM 1 FROM members WHERE project_id=NEW.project_id AND user_id=NEW.actor AND role='manager' AND revoked_at IS NULL FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Project manager required' USING ERRCODE='P0403'; END IF;
 IF NOT EXISTS(SELECT 1 FROM contractor_field_sources f JOIN contractor_order_currencies o USING(project_id,package_id)
     WHERE f.project_id=NEW.project_id AND f.kind=NEW.source_kind AND f.id=NEW.source_id AND o.order_id=NEW.order_id) THEN
   RAISE EXCEPTION 'Select an issued work order for the source package' USING ERRCODE='23514';
 END IF;
 IF NEW.revision <> (SELECT coalesce(max(revision),0)+1 FROM contractor_source_assignments WHERE project_id=NEW.project_id AND source_kind=NEW.source_kind AND source_id=NEW.source_id) THEN
   RAISE EXCEPTION 'Refresh contractor attribution before assigning' USING ERRCODE='P0409';
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER validate_contractor_source_assignment BEFORE INSERT ON contractor_source_assignments FOR EACH ROW EXECUTE FUNCTION validate_contractor_source_assignment();
CREATE TRIGGER immutable_contractor_source_assignments BEFORE UPDATE OR DELETE ON contractor_source_assignments FOR EACH ROW EXECUTE FUNCTION deny_change();

-- A package shared by multiple contractors requires a manager's explicit source-to-order link.
CREATE VIEW contractor_attributed_sources AS
WITH package_owner AS (
 SELECT project_id,package_id,CASE WHEN count(DISTINCT contractor_id)=1 THEN min(contractor_id::text)::uuid END contractor_id
 FROM contractor_order_currencies GROUP BY project_id,package_id
), assignments AS (
 SELECT DISTINCT ON(project_id,source_kind,source_id) * FROM contractor_source_assignments
 ORDER BY project_id,source_kind,source_id,revision DESC
)
SELECT f.*,coalesce(o.contractor_id,po.contractor_id) contractor_id,a.order_id,a.revision AS assignment_revision
FROM contractor_field_sources f LEFT JOIN package_owner po USING(project_id,package_id)
LEFT JOIN assignments a ON (a.project_id,a.source_kind,a.source_id)=(f.project_id,f.kind,f.id)
LEFT JOIN contractor_order_currencies o ON (o.project_id,o.order_id)=(a.project_id,a.order_id);

-- Scoring dates use task due date, inspection work date, local incident date and UTC bill decision date.
-- Late site work never retrospectively makes an overdue task on time.
CREATE FUNCTION contractor_period_metrics(p uuid,c uuid,period_start date,period_end date)
RETURNS TABLE(tasks_total int,tasks_overdue int,quantities_by_unit jsonb,inspections_total int,
 inspections_recorded int,inspections_returned int,defects_total int,ncr_total int,ncr_open int,
 safety_observations_count int,safety_incidents_count int,accepted_bills_count int,returned_bills_count int,
 reversed_bills_count int,schedule_score numeric,quality_score numeric,commercial_score numeric,composite_score numeric,
 evidence jsonb) LANGUAGE sql STABLE AS $$
 WITH bounds AS (
    SELECT coalesce(period_start,'-infinity'::date) lo,coalesce(period_end,(now() AT TIME ZONE 'UTC')::date) hi
 ), sources AS MATERIALIZED (
    SELECT s.* FROM contractor_attributed_sources s WHERE s.project_id=p AND s.contractor_id=c
 ), scoped AS (
    SELECT s.* FROM sources s,bounds b WHERE s.day BETWEEN b.lo AND b.hi
 ), tasks_due AS (
    SELECT t.id,t.unit,t.planned,least(t.planned,coalesce(sum(r.quantity),0)) approved_qty
    FROM scoped s JOIN tasks t ON s.kind='task' AND s.id=t.id CROSS JOIN bounds b
    LEFT JOIN LATERAL (
       SELECT r.quantity FROM reports r JOIN reviews v ON v.report_id=r.id AND v.decision='approved'
       WHERE r.task_id=t.id AND r.work_date<=t.due AND (v.created_at AT TIME ZONE 'UTC')::date<=b.hi
         AND NOT EXISTS (SELECT 1 FROM replacements x JOIN reports replacement ON replacement.id=x.next_id
                         WHERE x.previous_id=r.id AND (replacement.created_at AT TIME ZONE 'UTC')::date<=b.hi)
    ) r ON true
    GROUP BY t.id
 ), units AS (
    SELECT unit,sum(planned)::text planned,sum(approved_qty)::text approved FROM tasks_due GROUP BY unit
 ), inspections AS (
    SELECT q.id,r.decision,('fail'=ANY(q.outcomes)) has_failure FROM scoped s JOIN quality_inspections q ON s.kind='inspection' AND s.id=q.id
    CROSS JOIN bounds b LEFT JOIN inspection_reviews r ON r.inspection_id=q.id AND (r.reviewed_at AT TIME ZONE 'UTC')::date<=b.hi
 ), cases AS (
    SELECT n.id,coalesce(last.action,'opened') <> 'closed' AS open FROM nonconformances n
    JOIN sources s ON (s.kind='inspection' AND s.id=n.inspection_id) OR (s.kind='defect' AND s.id=n.defect_id)
    CROSS JOIN bounds b
    LEFT JOIN LATERAL (SELECT e.action FROM nonconformance_events e
      WHERE e.case_id=n.id AND (e.recorded_at AT TIME ZONE 'UTC')::date<=b.hi ORDER BY e.revision DESC LIMIT 1) last ON true
    WHERE n.project_id=p AND (n.opened_at AT TIME ZONE 'UTC')::date BETWEEN b.lo AND b.hi
 ), decisions AS (
    SELECT b.id,r.decision FROM contractor_order_currencies o JOIN contractor_bills b USING(project_id,order_id)
    JOIN contractor_bill_reviews r ON r.bill_id=b.id CROSS JOIN bounds t
    WHERE o.project_id=p AND o.contractor_id=c AND (r.reviewed_at AT TIME ZONE 'UTC')::date BETWEEN t.lo AND t.hi
 ), reversals AS (
    SELECT b.id FROM contractor_order_currencies o JOIN contractor_bills b USING(project_id,order_id)
    JOIN contractor_reversal_reviews r ON r.bill_id=b.id AND r.decision='reversed' CROSS JOIN bounds t
    WHERE o.project_id=p AND o.contractor_id=c AND (r.reviewed_at AT TIME ZONE 'UTC')::date BETWEEN t.lo AND t.hi
 ), tallies AS (
 SELECT (SELECT count(*)::int FROM tasks_due) tasks_total,(SELECT count(*)::int FROM tasks_due WHERE approved_qty<planned) tasks_overdue,
   coalesce((SELECT jsonb_agg(to_jsonb(u) ORDER BY u.unit) FROM units u),'[]') quantities_by_unit,
   (SELECT count(*)::int FROM inspections) inspections_total,(SELECT count(*)::int FROM inspections WHERE decision='recorded') inspections_recorded,
   (SELECT count(*)::int FROM inspections WHERE decision='returned') inspections_returned,
   (SELECT count(*)::int FROM scoped WHERE kind='defect') defects_total,
   (SELECT count(*)::int FROM cases) ncr_total,(SELECT count(*)::int FROM cases WHERE open) ncr_open,
   (SELECT count(*)::int FROM scoped WHERE kind='observation') safety_observations_count,
   (SELECT count(*)::int FROM scoped WHERE kind='incident') safety_incidents_count,
   (SELECT count(*)::int FROM decisions WHERE decision='accepted') accepted_bills_count,
   (SELECT count(*)::int FROM decisions WHERE decision='returned') returned_bills_count,
   (SELECT count(*)::int FROM reversals) reversed_bills_count,
   (SELECT count(*) FROM inspections WHERE decision='recorded' AND NOT has_failure) inspections_passed
 ), scores AS (
 SELECT t.*, round(100.0*(tasks_total-tasks_overdue)/nullif(tasks_total,0),2) schedule_score,
    CASE WHEN inspections_recorded>0 THEN round(greatest(0,100.0*inspections_passed/inspections_recorded
      -least(40,10*ncr_open)-least(30,15*safety_incidents_count)),2) END quality_score,
    CASE WHEN accepted_bills_count+returned_bills_count>0 THEN round(greatest(0,100.0*accepted_bills_count/(accepted_bills_count+returned_bills_count)
      -least(25,10*reversed_bills_count)),2) END commercial_score
 FROM tallies t
 )
 SELECT tasks_total,tasks_overdue,quantities_by_unit,inspections_total,inspections_recorded,inspections_returned,
    defects_total,ncr_total,ncr_open,safety_observations_count,safety_incidents_count,accepted_bills_count,returned_bills_count,reversed_bills_count,
    schedule_score,quality_score,commercial_score,round(schedule_score*.40+quality_score*.35+commercial_score*.25,2),
    jsonb_build_object('attributedSources',coalesce((SELECT jsonb_agg(jsonb_build_object('kind',kind,'id',id,'day',day,'order',order_id,'assignmentRevision',assignment_revision) ORDER BY kind,id) FROM scoped),'[]'),
      'billDecisions',coalesce((SELECT jsonb_agg(to_jsonb(d) ORDER BY id) FROM decisions d),'[]'),
      'reversedBills',coalesce((SELECT jsonb_agg(id ORDER BY id) FROM reversals),'[]'),
      'nonconformances',coalesce((SELECT jsonb_agg(to_jsonb(n) ORDER BY id) FROM cases n),'[]'))
 FROM scores
$$;

ALTER TABLE contractor_performance_reviews
 ALTER schedule_score DROP NOT NULL, ALTER quality_score DROP NOT NULL,
 ALTER commercial_score DROP NOT NULL, ALTER composite_score DROP NOT NULL;

-- Existing ledger rows retain their original figures. New entries capture the selected period.
CREATE OR REPLACE VIEW contractor_performance_metrics AS
 SELECT c.project_id,c.id AS contractor_id,c.code,cr.revision,cr.name,cr.trade,cr.active,
   coalesce(f.issued_orders,0) issued_orders_count, f.original_order_value, f.effective_order_value,
   coalesce(f.approved_variations,0) approved_variations_count,coalesce(f.returned_variations,0) returned_variations_count,
   f.net_variation_delta,s.accepted_bills_count,s.returned_bills_count,s.reversed_bills_count,
   f.effective_billed_gross,coalesce(f.certified_ipcs,0) certified_ipcs_count,f.certified_net_payable,f.cleared_paid,
   s.tasks_total,s.tasks_overdue,
   (CASE WHEN jsonb_array_length(s.quantities_by_unit)=1 THEN s.quantities_by_unit->0->>'planned' END)::numeric(15,3) planned_qty,
   (CASE WHEN jsonb_array_length(s.quantities_by_unit)=1 THEN s.quantities_by_unit->0->>'approved' END)::numeric(15,3) approved_qty,
   s.inspections_total,s.inspections_recorded,s.inspections_returned,s.defects_total,s.ncr_total,s.ncr_open,
   s.safety_observations_count,s.safety_incidents_count,s.schedule_score,s.quality_score,s.commercial_score,s.composite_score,
   coalesce(f.currency_totals,'[]') AS currency_totals,s.quantities_by_unit
 FROM contractors c
 JOIN LATERAL (SELECT revision,name,trade,active FROM contractor_revisions
   WHERE project_id=c.project_id AND contractor_id=c.id ORDER BY revision DESC LIMIT 1) cr ON true
 CROSS JOIN LATERAL contractor_period_metrics(c.project_id,c.id,NULL,NULL) s
 LEFT JOIN LATERAL (
   SELECT sum(issued_orders_count)::int AS issued_orders,sum(approved_variations_count)::int approved_variations,
     sum(returned_variations_count)::int returned_variations,sum(certified_ipcs_count)::int certified_ipcs,
     (CASE WHEN count(*)=1 THEN max(original_order_value) END)::numeric(32,2) original_order_value,
     (CASE WHEN count(*)=1 THEN max(effective_order_value) END)::numeric(32,2) effective_order_value,
     (CASE WHEN count(*)=1 THEN max(net_variation_delta) END)::numeric(32,2) net_variation_delta,
     (CASE WHEN count(*)=1 THEN max(effective_billed_gross) END)::numeric(32,2) effective_billed_gross,
     (CASE WHEN count(*)=1 THEN max(certified_net_payable) END)::numeric(32,2) certified_net_payable,
     (CASE WHEN count(*)=1 THEN max(cleared_paid) END)::numeric(32,2) cleared_paid,
     jsonb_agg(jsonb_build_object('currency',currency,'originalOrderValue',original_order_value::text,'effectiveOrderValue',effective_order_value::text,
       'netVariationDelta',net_variation_delta::text,'effectiveBilledGross',effective_billed_gross::text,
       'certifiedNetPayable',certified_net_payable::text,'clearedPaid',cleared_paid::text) ORDER BY currency) currency_totals
   FROM contractor_currency_metrics WHERE project_id=c.project_id AND contractor_id=c.id
 ) f ON true;

CREATE OR REPLACE FUNCTION validate_contractor_performance_write() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  metrics record;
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
    SELECT s.*,cr.revision INTO metrics FROM contractor_period_metrics(NEW.project_id,NEW.contractor_id,NEW.period_from,NEW.period_to) s
      CROSS JOIN LATERAL (SELECT revision FROM contractor_revisions WHERE project_id=NEW.project_id AND contractor_id=NEW.contractor_id ORDER BY revision DESC LIMIT 1) cr;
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
    NEW.metrics_snapshot := to_jsonb(metrics) || jsonb_build_object('method', 'dated-v2', 'periodFrom', NEW.period_from, 'periodTo', NEW.period_to);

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

