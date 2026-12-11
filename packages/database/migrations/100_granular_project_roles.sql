ALTER TABLE members DROP CONSTRAINT members_role_check,
  ADD CONSTRAINT members_role_check CHECK (role IN
    ('manager','engineer','commercial_manager','planner','qa_hse','procurement_store','client_viewer'));
ALTER TABLE invitations DROP CONSTRAINT invitations_role_check,
  ADD CONSTRAINT invitations_role_check CHECK (role IN
    ('manager','engineer','commercial_manager','planner','qa_hse','procurement_store','client_viewer'));

-- Earlier migrations pinned these functions, sometimes replacing a definition more
-- than once. Change just their domain-specific role predicates on the installed
-- definition, retaining approval limits, maker-checker rules, locks and triggers.
DO $migration$
DECLARE
  rule record;
  original text;
  revised text;
BEGIN
  FOR rule IN SELECT domain_role, unnest(routines) AS signature FROM (VALUES
    ('commercial_manager', ARRAY[
      'validate_cost_code_revision()', 'validate_cost_classification_set()', 'validate_project_budget_write()',
      'validate_expenditure_write()', 'validate_payment_certificate_write()', 'validate_payment_disbursement_write()',
      'derive_boq_rate_analysis()', 'check_customer_receivable()', 'check_customer_receipt()',
      'validate_project_estimate_write()', 'validate_contractor_contract_write()', 'validate_supplier_payment_write()',
      'validate_retention_payout_write()', 'validate_contractor_final_account_write()', 'validate_contractor_performance_write()',
      'validate_contractor_source_assignment()', 'validate_direct_expense_payment()'
    ]),
    ('procurement_store', ARRAY['validate_physical_stock_count()', 'validate_purchase_approval_event()',
      'validate_supplier_offer_award()', 'check_purchase_issue()']),
    ('qa_hse', ARRAY['validate_lab_review()', 'check_nonconformance()', 'check_nonconformance_event()',
      'check_corrective_plan()', 'check_corrective_event()', 'snag_manager(uuid,text)',
      'check_safety_follow_up()', 'check_incident_event()', 'permit_actions(work_permit_register,text)'])
  ) AS domains(domain_role,routines)
  LOOP
    original := pg_get_functiondef(rule.signature::regprocedure);
    revised := regexp_replace(original, '(\mrole|\mmember_role)\s*=\s*''manager''',
      format('\1 IN (''manager'',%L)', rule.domain_role), 'g');
    revised := regexp_replace(revised, '(\mrole|\mmember_role)\s*<>\s*''manager''',
      format('\1 NOT IN (''manager'',%L)', rule.domain_role), 'g');
    IF revised = original THEN RAISE EXCEPTION 'Missing role predicate in %', rule.signature; END IF;
    EXECUTE revised;
  END LOOP;
END
$migration$;
