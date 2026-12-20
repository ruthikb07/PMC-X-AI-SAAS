import { ConflictException } from "@nestjs/common";
import type { PoolClient } from "pg";
import { createHash } from "node:crypto";

export async function qualityOperation(
  db: PoolClient,
  table:
    | "nonconformances"
    | "nonconformance_events"
    | "corrective_actions"
    | "corrective_action_events"
    | "snag_lists"
    | "snag_items"
    | "snag_item_events"
    | "snag_closures"
    | "safety_observations"
    | "safety_observation_events"
    | "safety_incidents"
    | "safety_incident_events"
    | "permit_appointments"
    | "work_permits"
    | "permit_decisions"
    | "information_requests"
    | "information_request_events"
    | "submittals"
    | "submittal_revisions"
    | "submittal_reviews"
    | "meeting_minutes"
    | "document_candidates"
    | "document_review_chains"
    | "document_candidate_reviews"
    | "document_folders"
    | "document_filings"
    | "controlled_distributions"
    | "contractor_drawing_copies"
    | "project_email_captures"
    | "controlled_distribution_events"
    | "workflow_actor_authorities"
    | "ai_project_memory_notes"
    | "ai_commercial_simulations"
    | "ai_intelligence_logs"
    | "meeting_action_events"
    | "transmittals"
    | "handover_checklists"
    | "final_inspection_appointments"
    | "final_inspection_cancellations"
    | "handover_certificate_revisions"
    | "handover_certificate_withdrawals"
    | "handover_packages"
    | "handover_package_approvals"
    | "project_archive_events"
    | "project_legal_holds"
    | "cost_code_revisions"
    | "boq_cost_classification_sets"
    | "boq_rate_analyses"
    | "project_customers"
    | "customer_invoices"
    | "customer_invoice_events"
    | "customer_receipts"
    | "customer_receipt_events"
    | "budget_review_limits"
    | "project_budget_proposals"
    | "project_budget_reviews"
    | "expenditure_entries"
    | "expenditure_events"
    | "direct_expense_payments"
    | "direct_expense_payment_events"
    | "contractor_variations"
    | "contractor_variation_reviews"
    | "variation_review_limits"
    | "cost_forecasts"
    | "cost_forecast_reviews"
    | "payment_certification_limits"
    | "payment_certificates"
    | "payment_certificate_events"
    | "payment_disbursements"
    | "payment_disbursement_events"
    | "project_estimates"
    | "project_estimate_reviews"
    | "contractor_contracts"
    | "contractor_contract_events"
    | "contractor_contract_amendments"
    | "contractor_contract_amendment_reviews"
    | "supplier_payments"
    | "supplier_payment_events"
    | "retention_payouts"
    | "retention_payout_events"
    | "contractor_final_accounts"
    | "contractor_final_account_events"
    | "contractor_source_assignments"
    | "contractor_performance_reviews"
    | "contractor_performance_review_events"
    | "handover_check_events"
    | "handover_checklist_closures"
    | "transmittal_events"
    | "wbs_nodes"
    | "task_subtasks"
    | "task_board_events"
    | "project_issues"
    | "project_issue_events"
    | "site_instructions"
    | "site_instruction_events"
    | "daily_work_logs"
    | "entity_comments",
  p: string,
  user: string,
  key: string,
  body: unknown,
) {
  await db.query(
    "SELECT pg_advisory_xact_lock(hashtextextended($1::uuid::text || $2 || $3::uuid::text,46))",
    [p, user, key],
  );
  const fingerprint = createHash("sha256")
    .update(JSON.stringify(body))
    .digest("hex");
  const old = (
    await db.query(
      "SELECT id,fingerprint FROM " +
        table +
        " WHERE project_id=$1 AND actor=$2 AND operation=$3",
      [p, user, key],
    )
  ).rows[0];
  if (old && old.fingerprint !== fingerprint)
    throw new ConflictException("This retry changed its original content.");
  return { existing: old ? { id: old.id } : null, fingerprint };
}
