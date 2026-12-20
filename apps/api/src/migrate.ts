import { readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { getMigrations } from "better-auth/db/migration";
import { auth, pool } from "./config.ts";

const client = await pool.connect();
try {
  await client.query("SELECT pg_advisory_lock(661230927)");
  const identity = await getMigrations(auth.options);
  await identity.runMigrations();
  await client.query("BEGIN");
  await client.query(
    "CREATE TABLE IF NOT EXISTS schema_migrations (name text PRIMARY KEY, digest text NOT NULL, applied_at timestamptz DEFAULT now())",
  );
  for (const name of [
    "001_pilot.sql",
    "002_documents.sql",
    "003_corrections.sql",
    "004_members_and_imports.sql",
    "005_boq.sql",
    "006_measurements.sql",
    "007_contractors.sql",
    "008_work_orders.sql",
    "009_project_invitations.sql",
    "010_contractor_bills.sql",
    "011_bill_reconciliation.sql",
    "012_contract_withholdings.sql",
    "013_retention_releases.sql",
    "014_material_register.sql",
    "015_material_requisitions.sql",
    "016_suppliers.sql",
    "017_quotation_requests.sql",
    "018_supplier_offers.sql",
    "019_purchase_orders.sql",
    "020_warehouse_receipts.sql",
    "021_stock_dispatches.sql",
    "022_package_material_use.sql",
    "023_package_returns.sql",
    "024_physical_stock_counts.sql",
    "025_batch_history.sql",
    "026_warehouse_reorder_levels.sql",
    "027_supplier_invoices.sql",
    "028_purchase_reconciliation.sql",
    "029_delivery_schedules.sql",
    "030_project_calendars.sql",
    "031_activity_network.sql",
    "032_schedule_baselines.sql",
    "033_schedule_scenarios.sql",
    "034_effective_field_reports.sql",
    "035_schedule_delays.sql",
    "036_schedule_recovery.sql",
    "037_schedule_exchange.sql",
    "038_planning_resources.sql",
    "039_crew_attendance.sql",
    "040_equipment_shifts.sql",
    "041_equipment_maintenance.sql",
    "042_equipment_hires.sql",
    "043_workforce_productivity.sql",
    "044_quality_inspections.sql",
    "045_material_tests.sql",
    "046_nonconformance.sql",
    "047_field_defects.sql",
    "048_defect_local_day.sql",
    "049_corrective_actions.sql",
    "050_snag_lists.sql",
    "051_snag_repair_photos.sql",
    "052_safety_observations.sql",
    "053_safety_incidents.sql",
    "054_work_permits.sql",
    "055_information_requests.sql",
    "056_submittals.sql",
    "057_transmittals.sql",
    "058_meeting_minutes.sql",
    "059_pdf_documents.sql",
    "060_document_approvals.sql",
    "061_document_review_chains.sql",
    "062_document_review_inbox.sql",
    "063_document_review_escalations.sql",
    "064_conditional_document_routes.sql",
    "065_delivery_line_performance.sql",
    "066_handover_warranties.sql",
    "067_as_built_handover.sql",
    "068_handover_checklists.sql",
    "069_final_inspection_appointments.sql",
    "070_handover_certificates.sql",
    "071_cost_codes.sql",
    "072_project_budgets.sql",
    "073_actual_expenditure.sql",
    "074_cost_forecasts.sql",
    "075_contractor_variations.sql",
    "076_payment_certificates.sql",
    "077_payment_disbursements.sql",
    "078_boq_rate_analyses.sql",
    "079_customer_receivables.sql",
    "080_customer_receipts.sql",
    "081_project_estimates.sql",
    "082_contractor_contracts.sql",
    "083_settlements_retention_and_final_billing.sql",
    "084_profitability_performance_and_reconciliation.sql",
    "085_procurement_approval_chains.sql",
    "086_activity_dependency_links.sql",
    "087_document_repository_and_workflow_engine.sql",
    "088_ai_project_intelligence.sql",
    "089_handover_and_enterprise.sql",
    "090_security_operations_and_retention.sql",
    "091_phase15_wbs_boards_issues_collaboration.sql",
    "092_session_mfa.sql",
    "093_contractor_performance_evidence.sql",
    "094_direct_expense_settlements.sql",
    "095_intelligence_responses.sql",
    "096_controlled_instruction_withdrawal.sql",
    "097_contractor_drawing_copies.sql",
    "098_recovery_delivery_outbox.sql",
    "099_project_reporting_timezone.sql",
    "100_granular_project_roles.sql",
    "101_setup_receipts.sql",
    "102_project_email.sql",
  ]) {
    const source = await readFile(
      new URL("../../../packages/database/migrations/" + name, import.meta.url),
      "utf8",
    );
    const canonical = source.replace(/\r\n/g, "\n");
    const digest = createHash("sha256").update(canonical).digest("hex");
    const legacyWindowsDigest = createHash("sha256")
      .update(canonical.replace(/\n/g, "\r\n"))
      .digest("hex");
    const existing = await client.query(
      "SELECT digest FROM schema_migrations WHERE name=$1",
      [name],
    );
    if (!existing.rowCount) {
      await client.query(source);
      await client.query(
        "INSERT INTO schema_migrations(name,digest) VALUES ($1,$2)",
        [name, digest],
      );
    } else if (
      existing.rows[0].digest === legacyWindowsDigest &&
      legacyWindowsDigest !== digest
    ) {
      await client.query(
        "UPDATE schema_migrations SET digest=$2 WHERE name=$1",
        [name, digest],
      );
    } else if (existing.rows[0].digest !== digest)
      throw Error("Previously applied migration changed.");
  }
  await client.query("COMMIT");
  console.log("Identity and project migrations are current.");
} catch (error) {
  await client.query("ROLLBACK");
  throw error;
} finally {
  await client.query("SELECT pg_advisory_unlock(661230927)");
  client.release();
  await pool.end();
}
