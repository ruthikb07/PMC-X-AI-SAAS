import { requireExternalExports } from "./export-policy.ts";
import {
  Controller,
  Body,
  Get,
  Post,
  Param,
  Req,
  ConflictException,
  NotFoundException,
} from "@nestjs/common";
import type { IncomingMessage } from "node:http";
import type { PoolClient } from "pg";
import { z } from "zod";
import { createHash } from "node:crypto";
import {
  audit,
  identity,
  projectAccess,
  transaction,
  lockMembership,
} from "./access.ts";
import { task, id } from "../../../packages/contracts/input.ts";

export async function insertTask(
  db: PoolClient,
  p: string,
  actor: string,
  company: string,
  v: z.infer<typeof task>,
) {
  if (
    !(
      await db.query(
        "SELECT 1 FROM members WHERE project_id=$1 AND user_id=$2 AND role='engineer' AND revoked_at IS NULL FOR SHARE",
        [p, v.assignee],
      )
    ).rowCount
  )
    throw new ConflictException("Select an active project engineer.");
  const row = (
    await db.query(
      "INSERT INTO tasks(project_id,name,assignee,location_id,package_id,unit,planned,due) VALUES($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id",
      [
        p,
        v.name,
        v.assignee,
        v.location_id,
        v.package_id,
        v.unit,
        v.planned,
        v.due,
      ],
    )
  ).rows[0];
  await audit(db, company, p, actor, "task.assigned", row.id);
  return row;
}
const batch = z.strictObject({
  operation: id,
  tasks: z.array(task).min(1).max(200),
});
@Controller("v1/projects/:p")
export class TransferController {
  @Post("task-imports") async import(
    @Req() req: IncomingMessage,
    @Param("p") p: string,
    @Body() body: unknown,
  ) {
    const user = await identity(req),
      v = batch.parse(body);
    return transaction(async (db) => {
      const ac = await projectAccess(db, p, user.id, true);
      const hash = createHash("sha256")
        .update(JSON.stringify(v.tasks))
        .digest("hex");
      await db.query(
        "SELECT pg_advisory_xact_lock(hashtextextended($1::uuid::text || $2::uuid::text,2))",
        [p, v.operation],
      );
      const existing = (
        await db.query(
          "SELECT fingerprint,task_ids FROM task_imports WHERE project_id=$1 AND operation=$2",
          [p, v.operation],
        )
      ).rows[0];
      if (existing) {
        if (existing.fingerprint !== hash)
          throw new ConflictException(
            "Import ID already used for different rows.",
          );
        return { ids: existing.task_ids };
      }
      const ids = [];
      for (const row of v.tasks)
        ids.push((await insertTask(db, p, user.id, ac.company_id, row)).id);
      await db.query("INSERT INTO task_imports VALUES($1,$2,$3,$4,$5)", [
        v.operation,
        p,
        user.id,
        hash,
        ids,
      ]);
      return { ids };
    });
  }
  @Get("export") async export(
    @Req() req: IncomingMessage,
    @Param("p") p: string,
  ) {
    const u = await identity(req);
    return transaction(async (db) => {
      await db.query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ");
      const access = await projectAccess(db, p, u.id, true);
      await requireExternalExports(db, access.company_id);
      const out: Record<string, unknown> = {
        version: 1,
        project: p,
        exported_at: new Date().toISOString(),
      };
      for (const table of [
        "locations",
        "packages",
        "tasks",
        "reviews",
        "replacements",
        "documents",
        "document_review_chains",
        "document_review_chain_steps",
        "document_folders",
        "document_filings",
        "workflow_actor_authorities",
        "ai_project_memory_notes",
        "ai_commercial_simulations",
        "ai_intelligence_logs",
        "handover_packages",
        "handover_package_approvals",
        "project_archive_events",
        "project_legal_holds",
        "wbs_nodes",
        "task_subtasks",
        "task_board_states",
        "task_board_events",
        "project_issues",
        "project_issue_events",
        "site_instructions",
        "site_instruction_events",
        "daily_work_logs",
        "entity_comments",
        "boq_versions",
        "boq_approvals",
        "measurements",
        "measurement_reviews",
        "suppliers",
        "supplier_revisions",
        "contractors",
        "contractor_revisions",
        "work_orders",
        "work_order_lines",
        "work_order_decisions",
        "contractor_bills",
        "contractor_bill_allocations",
        "contractor_bill_reviews",
        "contractor_bill_reversals",
        "contractor_reversal_reviews",
        "contractor_bill_withholdings",
        "retention_requests",
        "retention_reviews",
        "materials",
        "material_revisions",
        "material_requisitions",
        "requisition_lines",
        "requisition_reviews",
        "warehouse_revisions",
        "delivery_schedules",
        "project_calendars",
        "activity_revisions",
        "schedule_baselines",
        "schedule_baseline_reviews",
        "schedule_scenarios",
        "schedule_delay_revisions",
        "schedule_recovery_plans",
        "schedule_recovery_reviews",
        "schedule_imports",
        "planning_resources",
        "planning_allocations",
        "workforce_roster",
        "crew_attendance",
        "equipment_assets",
        "equipment_shifts",
        "equipment_maintenance",
        "equipment_hires",
        "inspection_templates",
        "material_samples",
        "material_lab_results",
        "material_lab_reviews",
        "nonconformances",
        "nonconformance_events",
        "corrective_actions",
        "corrective_action_events",
        "snag_lists",
        "snag_items",
        "snag_closures",
        "warranty_revisions",
        "handover_checklists",
        "handover_check_events",
        "handover_checklist_closures",
        "final_inspection_appointments",
        "final_inspection_cancellations",
        "handover_certificate_revisions",
        "handover_certificate_withdrawals",
        "cost_code_revisions",
        "boq_cost_classification_sets",
        "boq_cost_classifications",
        "budget_review_limits",
        "project_budget_proposals",
        "project_budget_reviews",
        "expenditure_entries",
        "expenditure_events",
        "direct_expense_payments",
        "direct_expense_payment_events",
        "contractor_variations",
        "contractor_variation_reviews",
        "variation_review_limits",
        "cost_forecasts",
        "boq_rate_analyses",
        "project_customers",
        "customer_invoices",
        "customer_invoice_events",
        "customer_receipts",
        "customer_receipt_events",
        "cost_forecast_reviews",
        "payment_certification_limits",
        "payment_certificates",
        "payment_certificate_events",
        "payment_disbursements",
        "payment_disbursement_events",
        "project_estimates",
        "project_estimate_reviews",
        "contractor_contracts",
        "contractor_contract_events",
        "contractor_contract_amendments",
        "contractor_contract_amendment_reviews",
        "supplier_payments",
        "supplier_payment_events",
        "retention_payouts",
        "retention_payout_events",
        "contractor_final_accounts",
        "contractor_final_account_events",
        "contractor_source_assignments",
        "contractor_performance_reviews",
        "contractor_performance_review_events",
        "safety_observation_events",
        "safety_incident_events",
        "permit_appointments",
        "work_permits",
        "permit_decisions",
        "information_requests",
        "information_request_events",
        "submittals",
        "submittal_revisions",
        "submittal_reviews",
        "submittal_files",
        "meeting_minutes",
        "meeting_actions",
        "meeting_attendees",
        "meeting_action_events",
        "transmittals",
        "transmittal_files",
        "transmittal_recipients",
        "transmittal_events",
        "controlled_distributions",
        "controlled_distribution_recipients",
        "controlled_distribution_events",
        "inspection_reviews",
        "goods_receipts",
        "goods_receipt_lines",
        "stock_dispatches",
        "package_material_use",
        "material_use_reversals",
        "package_material_returns",
        "physical_stock_counts",
        "warehouse_reorder_levels",
        "stock_count_reviews",
        "purchase_orders",
        "purchase_order_decisions",
        "purchase_approval_limits",
        "purchase_approval_policies",
        "purchase_policy_limit_links",
        "purchase_order_approval_events",
        "supplier_invoices",
        "supplier_invoice_lines",
        "supplier_invoice_allocations",
        "supplier_invoice_reviews",
        "supplier_offers",
        "supplier_offer_lines",
        "supplier_offer_awards",
        "quotation_requests",
        "quotation_recipients",
        "audit",
      ]) {
        out[table] = (
          await db.query(
            "SELECT * FROM " + table + " WHERE project_id=$1 ORDER BY 1",
            [p],
          )
        ).rows;
      }
      out.reports = (
        await db.query(
          "SELECT id,task_id,actor,work_date::text,quantity,notes,photo_hash,created_at,corrects FROM reports WHERE project_id=$1 ORDER BY created_at",
          [p],
        )
      ).rows;
      out.quality_inspections = (
        await db.query(
          "SELECT id,code,template_revision,package_id,work_date::text,area,outcomes,notes,photo_hash,previous_id,final_appointment_id,actor,submitted_at FROM quality_inspections WHERE project_id=$1 ORDER BY submitted_at,id",
          [p],
        )
      ).rows;
      out.field_defects = (
        await db.query(
          "SELECT id,title,description,severity,observed_on::text,offset_minutes,location_id,package_id,photo_hash,actor,reported_at FROM field_defects WHERE project_id=$1 ORDER BY reported_at,id",
          [p],
        )
      ).rows;
      out.safety_incidents = (
        await db.query(
          "SELECT id,reference,category,location_id,package_id,observation_id,occurred_at,offset_minutes,account,actual_impact,immediate_action,photo_hash,actor,recorded_at FROM safety_incidents WHERE project_id=$1 ORDER BY occurred_at,id",
          [p],
        )
      ).rows;
      out.safety_observations = (
        await db.query(
          "SELECT id,location_id,package_id,observed_at,observed_offset_minutes,hazard,severity,immediate_action,photo_hash,actor,recorded_at FROM safety_observations WHERE project_id=$1 ORDER BY observed_at,id",
          [p],
        )
      ).rows;
      out.snag_item_events = (
        await db.query(
          "SELECT id,project_id,item_id,revision,action,reason,assignee,due_on,document_id,document_revision,photo_hash,actor,operation,fingerprint,recorded_at FROM snag_item_events WHERE project_id=$1 ORDER BY item_id,revision",
          [p],
        )
      ).rows;
      out.document_revisions = (
        await db.query(
          "SELECT document_id,revision,digest,actor,issued_at,media_type,page_count,approval_candidate_id FROM document_revisions WHERE project_id=$1 ORDER BY document_id,revision",
          [p],
        )
      ).rows;
      out.document_candidates = (
        await db.query(
          "SELECT id,name,audience,attempt,base_revision,actor,reviewer,note,digest,media_type,page_count,submitted_at,chain_id FROM document_candidates WHERE project_id=$1 ORDER BY name,audience,attempt",
          [p],
        )
      ).rows;
      out.document_candidate_reviews = (
        await db.query(
          "SELECT id,candidate_id,step,actor,outcome,reason,reviewed_at FROM document_candidate_reviews WHERE project_id=$1 ORDER BY reviewed_at,id",
          [p],
        )
      ).rows;
      return out;
    });
  }
  @Post("members/:member/revoke") async revoke(
    @Req() req: IncomingMessage,
    @Param("p") p: string,
    @Param("member") member: string,
  ) {
    const u = await identity(req);
    return transaction(async (db) => {
      await lockMembership(db, p);
      const ac = await projectAccess(db, p, u.id, true);
      const changed = await db.query(
        "UPDATE members SET revoked_at=now() WHERE project_id=$1 AND user_id=$2 AND user_id<>$3 AND (role<>'manager' OR $4) AND revoked_at IS NULL RETURNING user_id",
        [p, member, ac.owner_id, ac.owner_id === u.id],
      );
      if (!changed.rowCount)
        throw new NotFoundException(
          "Revocable project membership unavailable.",
        );
      await db.query(
        'UPDATE invitations SET cancelled_at=now() WHERE project_id=$1 AND (issuer=$2 OR email=(SELECT email FROM "user" WHERE id=$2)) AND redeemed_at IS NULL AND cancelled_at IS NULL',
        [p, member],
      );
      await audit(db, ac.company_id, p, u.id, "membership.revoked", p, 1, {
        member,
      });
      return { id: member };
    });
  }
}
