import { dashboardReader } from "./dashboard-read.ts";
import { toCents, fromCents } from "../../../packages/contracts/money.ts";
import { requireExternalExports } from "./export-policy.ts";
import {
  BadRequestException,
  Controller,
  Get,
  Header,
  NotFoundException,
  Param,
  Query,
  Req,
  StreamableFile,
} from "@nestjs/common";
import { createHash } from "node:crypto";
import type { IncomingMessage } from "node:http";
import type { PoolClient } from "pg";
import { z } from "zod";
import {
  calculateNetwork,
  calendarDayVariance,
} from "../../../packages/contracts/critical-path.ts";
import { audit, identity, projectAccess, transaction } from "./access.ts";
import {
  renderControlTowerWorkbook,
  type ControlTowerContractorRow,
  type ControlTowerCurrencyRow,
  type ControlTowerKpiMeta,
  type ControlTowerOperationalRow,
  type ControlTowerProcurementRow,
  type ControlTowerProjectFinanceRow,
} from "./export-excel.ts";
import { renderControlTowerPdf } from "./export-pdf.ts";

const filterSchema = z.strictObject({
  projectId: z.uuid().optional(),
  currency: z.enum(["all", "AED", "EUR", "GBP", "INR", "USD"]).default("all"),
  healthStatus: z.enum(["all", "healthy", "watch", "critical"]).default("all"),
  from: z.iso.date().optional(),
  to: z.iso.date().optional(),
});

export const CONTROL_TOWER_KPI_DICTIONARY: ControlTowerKpiMeta[] = [
  {
    key: "budgetVariance",
    label: "Approved Budget Variance",
    formula: "Approved Budget Total - Posted Non-Reversed Actual Expenditure",
    dateBasis: "expenditure_register.incurred_on (all-time or [from, to])",
    sourceRecords:
      "project_budget_proposals, project_budget_reviews, expenditure_register",
    correctionRule:
      "Latest approved budget revision; reversed expenditures are excluded from actual cost.",
    missingDataRule:
      "Actual cost is zero when no expenditure exists. Budget and budget variance are unavailable until each contributing project has an approved budget in that currency.",
  },
  {
    key: "forecastEac",
    label: "Financial Forecast Estimate at Completion (EAC)",
    formula:
      "Latest Manager-Approved Cost Forecast (Actual + Approved Remaining ETC)",
    dateBasis: "cost_forecasts.recorded_at (latest approved snapshot)",
    sourceRecords: "cost_forecasts, cost_forecast_reviews",
    correctionRule:
      "Returned forecasts are excluded; a new approved revision replaces earlier forecast snapshots.",
    missingDataRule:
      "Explicit null with missingForecastReason ('No approved cost forecast'); never zero-filled.",
  },
  {
    key: "forecastVariance",
    label: "Forecast Variance at Completion",
    formula:
      "Approved Budget Total - Approved Forecast EAC (+ underrun / - overrun)",
    dateBasis: "Latest approved budget and latest approved cost forecast",
    sourceRecords: "project_budget_proposals, cost_forecasts",
    correctionRule:
      "Recomputes immediately when budget or cost forecast revision changes.",
    missingDataRule:
      "Explicit null when no approved cost forecast or approved budget exists for the currency.",
  },
  {
    key: "actualMargin",
    label: "Actual Earned Margin",
    formula:
      "Billed Earned Revenue (Net of Output Tax) - Actual Non-Reversed Cost",
    dateBasis:
      "customer_invoice_register.issued_on and expenditure_register.incurred_on",
    sourceRecords:
      "customer_invoice_register, expenditure_register, project_profitability_by_currency",
    correctionRule:
      "Reversed customer invoices and reversed expenditures excluded; taxes kept separate.",
    missingDataRule: "0.00 in currencies with posted commercial activity.",
  },
  {
    key: "forecastMargin",
    label: "Projected Forecast Margin",
    formula:
      "Billed Earned Revenue (Net of Output Tax) - Approved Forecast EAC",
    dateBasis:
      "Lifetime posted invoices net of tax and lifetime approved forecast EAC. Project and portfolio forecast margins are null when either date filter is supplied.",
    sourceRecords: "customer_invoice_register, cost_forecasts",
    correctionRule:
      "Updated when customer invoices post/reverse or forecast EAC revision updates.",
    missingDataRule:
      "Explicit null when no approved cost forecast is available for the project currency.",
  },
  {
    key: "netCashFlow",
    label: "Net Project Cash Flow",
    formula:
      "Cleared Customer Receipts - (Cleared Contractor Disbursements + Cleared Retention Payouts + Cleared Supplier Payments + Cleared Direct Expense Payments)",
    dateBasis: "Bank settlement date for every cleared receipt and payment",
    sourceRecords:
      "customer_receipt_register, payment_disbursement_register, retention_payout_register, supplier_payment_register, direct_expense_payment_register",
    correctionRule:
      "Pending, returned, and voided entries excluded; cleared settlements follow [from, to] date filter.",
    missingDataRule:
      "0.00 when no cleared cash inflows or outflows occur in range.",
  },
  {
    key: "scheduleFinishVarianceDays",
    label: "Schedule Finish Variance (Calendar Days)",
    formula:
      "CPM Forecast Finish Date - Approved Baseline Finish Date (+ later / - earlier)",
    dateBasis:
      "Latest approved baseline vs. current activity dependency network (FS/SS/FF/SF + lags)",
    sourceRecords: "schedule_baselines, activity_revisions, project_calendars",
    correctionRule:
      "Recomputes deterministically from latest approved baseline and latest activity revisions.",
    missingDataRule:
      "Explicit null ('Baseline or scheduled activities unavailable').",
  },
  {
    key: "procurementOnTimeRate",
    label: "Procurement On-Time Delivery Rate (%)",
    formula: "(On-Time Completed PO Lines / Total Scheduled Lines) * 100",
    dateBasis: "delivery_schedules vs. inspected goods_receipts",
    sourceRecords: "purchase_delivery_performance",
    correctionRule:
      "Follows latest delivery schedule revision and inspected accepted quantities.",
    missingDataRule: "Explicit null when no scheduled PO delivery lines exist.",
  },
];

async function computeControlTower(
  db: PoolClient,
  anchorProjectId: string,
  userId: string,
  rawQuery: unknown,
) {
  const filters = filterSchema.parse(rawQuery);
  if (filters.from && filters.to && filters.from > filters.to) {
    throw new BadRequestException(
      "Filter 'from' date must precede or equal 'to' date.",
    );
  }
  const ac = await projectAccess(db, anchorProjectId, userId, true);

  const visibleProjects = (
    await db.query(
      `SELECT p.id, p.name, c.name AS company_name
       FROM projects p
       JOIN companies c ON c.id = p.company_id
       JOIN members m ON m.project_id = p.id
       WHERE p.company_id = $1 AND m.user_id = $2 AND m.role = 'manager' AND m.revoked_at IS NULL
       ORDER BY lower(p.name), p.id`,
      [ac.company_id, userId],
    )
  ).rows;

  const companyName: string =
    visibleProjects[0]?.company_name ?? "Construction OS";
  let targetProjects = visibleProjects;
  if (filters.projectId) {
    targetProjects = visibleProjects.filter(
      (row) => row.id === filters.projectId,
    );
    if (!targetProjects.length) {
      throw new NotFoundException("Filtered project is not accessible.");
    }
  }
  const projectIds = targetProjects.map((row) => row.id);
  const projectMap = new Map(targetProjects.map((row) => [row.id, row.name]));

  if (!projectIds.length) {
    return {
      asOf: new Date().toISOString(),
      companyName,
      filters,
      filtersSummary: "No authorized projects",
      availableProjects: [],
      kpiDictionary: CONTROL_TOWER_KPI_DICTIONARY,
      currencyTotals: [],
      projects: [],
      procurementAnalytics: [],
      contractorAnalytics: [],
      operationalSummary: [],
    };
  }

  const fromDate = filters.from ?? null;
  const toDate = filters.to ?? null;

  // A register with no source rows cannot affect this snapshot. Check only the
  // authorized project IDs. Every caller uses REPEATABLE READ, including exports.
  const availability = (
    await db.query(
      `SELECT
        (EXISTS (SELECT FROM quality_inspections WHERE project_id=ANY($1::uuid[]))
          OR EXISTS (SELECT FROM nonconformances WHERE project_id=ANY($1::uuid[]))
          OR EXISTS (SELECT FROM field_defects WHERE project_id=ANY($1::uuid[]))
          OR EXISTS (SELECT FROM safety_incidents WHERE project_id=ANY($1::uuid[]))
          OR EXISTS (SELECT FROM work_permits WHERE project_id=ANY($1::uuid[]))
          OR EXISTS (SELECT FROM information_requests WHERE project_id=ANY($1::uuid[]))) AS site,
        EXISTS (SELECT FROM warehouse_reorder_levels WHERE project_id=ANY($1::uuid[])) AS stock,
        EXISTS (SELECT FROM contractors WHERE project_id=ANY($1::uuid[])) AS contractors,
        EXISTS (SELECT FROM payment_disbursements WHERE project_id=ANY($1::uuid[])) AS payments,
        (EXISTS (SELECT FROM purchase_orders WHERE project_id=ANY($1::uuid[]))
          OR EXISTS (SELECT FROM supplier_invoices WHERE project_id=ANY($1::uuid[]))) AS procurement,
        (EXISTS (SELECT FROM project_estimates WHERE project_id=ANY($1::uuid[]))
          OR EXISTS (SELECT FROM work_orders WHERE project_id=ANY($1::uuid[]))
          OR EXISTS (SELECT FROM payment_certificates WHERE project_id=ANY($1::uuid[]))
          OR EXISTS (SELECT FROM customer_invoices WHERE project_id=ANY($1::uuid[]))
          OR EXISTS (SELECT FROM customer_receipts WHERE project_id=ANY($1::uuid[]))
          OR EXISTS (SELECT FROM cost_forecasts WHERE project_id=ANY($1::uuid[]))
          OR EXISTS (SELECT FROM supplier_payments WHERE project_id=ANY($1::uuid[]))
          OR EXISTS (SELECT FROM retention_payouts WHERE project_id=ANY($1::uuid[]))
          OR EXISTS (SELECT FROM direct_expense_payments WHERE project_id=ANY($1::uuid[]))) AS commercial`,
      [projectIds],
    )
  ).rows[0];

  // Schedule, Operational & Health Signals per authorized project
  const opsRows = (
    await db.query({
      text: `WITH scope AS (
        SELECT id, name, reporting_timezone FROM projects WHERE id = ANY($1::uuid[])
      ), approved_reports AS (
        SELECT r.project_id, r.task_id, sum(r.quantity) AS quantity
        FROM effective_field_reports r WHERE r.project_id = ANY($1::uuid[])
        GROUP BY r.project_id, r.task_id
      ), task_stats AS (
        SELECT t.project_id,
          count(*)::int AS tasks_total,
          count(*) FILTER (WHERE t.due < (CURRENT_TIMESTAMP AT TIME ZONE p.reporting_timezone)::date AND coalesce(a.quantity,0) < t.planned)::int AS overdue_tasks
        FROM tasks t JOIN scope p ON p.id = t.project_id
        LEFT JOIN approved_reports a ON a.project_id = t.project_id AND a.task_id = t.id
        WHERE t.project_id = ANY($1::uuid[])
        GROUP BY t.project_id
      ), pending_rep AS (
        SELECT r.project_id, count(*)::int AS reports_pending
        FROM reports r
        WHERE r.project_id = ANY($1::uuid[])
          AND NOT EXISTS (SELECT 1 FROM reviews d WHERE d.report_id = r.id)
          AND NOT EXISTS (SELECT 1 FROM replacements x WHERE x.previous_id = r.id)
        GROUP BY r.project_id
      )${
        availability.site
          ? `, insp_stats AS (
        SELECT qi.project_id,
          count(*) FILTER (
            WHERE NOT EXISTS (
              SELECT 1 FROM inspection_reviews ir
              WHERE ir.project_id = qi.project_id AND ir.inspection_id = qi.id AND ir.decision = 'recorded'
            )
          )::int AS inspections_open
        FROM quality_inspections qi WHERE qi.project_id = ANY($1::uuid[])
        GROUP BY qi.project_id
      ), ncr_stats AS (
        SELECT project_id, count(*) FILTER (WHERE status <> 'closed')::int AS ncrs_open
        FROM nonconformance_register WHERE project_id = ANY($1::uuid[])
        GROUP BY project_id
      ), defect_stats AS (
        SELECT project_id, count(*) FILTER (WHERE case_status IS NULL OR case_status <> 'closed')::int AS defects_open
        FROM field_defect_register WHERE project_id = ANY($1::uuid[])
        GROUP BY project_id
      ), inc_stats AS (
        SELECT project_id, count(*) FILTER (WHERE status <> 'reviewed')::int AS incidents_open
        FROM safety_incident_register WHERE project_id = ANY($1::uuid[])
        GROUP BY project_id
      ), permit_stats AS (
        SELECT project_id, count(*) FILTER (WHERE status = 'active')::int AS active_permits
        FROM work_permit_register WHERE project_id = ANY($1::uuid[])
        GROUP BY project_id
      ), rfi_stats AS (
        SELECT project_id, count(*) FILTER (WHERE status <> 'closed')::int AS open_rfis
        FROM information_request_register WHERE project_id = ANY($1::uuid[])
        GROUP BY project_id
      )`
          : ""
      }${
        availability.stock
          ? `, stock_stats AS (
        SELECT project_id, count(*) FILTER (WHERE alert)::int AS shortages
        FROM warehouse_reorder_status WHERE project_id = ANY($1::uuid[])
        GROUP BY project_id
      )`
          : ""
      }, past_due_disp AS (
        SELECT d.project_id, count(*) FILTER (WHERE d.status = 'recorded' AND d.due_date < (CURRENT_TIMESTAMP AT TIME ZONE p.reporting_timezone)::date)::int AS past_due_disbursements
        FROM payment_disbursement_register d JOIN scope p ON p.id = d.project_id
        GROUP BY d.project_id
      ), activities AS (
        SELECT a.project_id, a.code, a.earliest_start, a.duration, a.predecessors, a.dependency_links, a.calendar_code, a.calendar_revision
        FROM current_activities a WHERE a.project_id = ANY($1::uuid[])
      ), act_agg AS (
        SELECT project_id,
          jsonb_agg(to_jsonb(a) - 'project_id' ORDER BY code) AS activities,
          count(*)::int AS activity_count
        FROM activities a GROUP BY project_id
      ), cal_agg AS (
        SELECT c.project_id,
          jsonb_agg(jsonb_build_object('code', c.code, 'revision', c.revision, 'working_days', c.working_days, 'exceptions', c.exceptions)) AS calendars
        FROM project_calendars c
        JOIN (SELECT DISTINCT project_id, calendar_code, calendar_revision FROM activities) a
          ON (c.project_id, c.code, c.revision) = (a.project_id, a.calendar_code, a.calendar_revision)
        GROUP BY c.project_id
      ), base AS (
        SELECT DISTINCT ON (b.project_id) b.project_id, b.version, b.finish::text AS finish
        FROM schedule_baselines b
        JOIN schedule_baseline_reviews r USING (project_id, version)
        WHERE b.project_id = ANY($1::uuid[]) AND r.decision = 'approved'
        ORDER BY b.project_id, b.version DESC
      )
      SELECT s.id, s.name,
        coalesce(ts.tasks_total, 0) AS tasks_total,
        coalesce(ts.overdue_tasks, 0) AS overdue_tasks,
        coalesce(pr.reports_pending, 0) AS reports_pending,
        ${
          availability.site
            ? `coalesce(ins.inspections_open, 0) AS inspections_open,
        coalesce(nc.ncrs_open, 0) AS ncrs_open,
        coalesce(df.defects_open, 0) AS defects_open,
        coalesce(ic.incidents_open, 0) AS incidents_open,
        coalesce(pm.active_permits, 0) AS active_permits,
        coalesce(rf.open_rfis, 0) AS open_rfis,`
            : `0 AS inspections_open, 0 AS ncrs_open, 0 AS defects_open, 0 AS incidents_open,
         0 AS active_permits, 0 AS open_rfis,`
        }
        ${availability.stock ? "coalesce(st.shortages, 0)" : "0"} AS shortages,
        coalesce(pd.past_due_disbursements, 0) AS past_due_disbursements,
        coalesce(aa.activity_count, 0) AS activity_count,
        aa.activities, ca.calendars,
        b.version AS baseline_version, b.finish AS baseline_finish
      FROM scope s
      LEFT JOIN task_stats ts ON ts.project_id = s.id
      LEFT JOIN pending_rep pr ON pr.project_id = s.id
      ${
        availability.site
          ? `LEFT JOIN insp_stats ins ON ins.project_id = s.id
      LEFT JOIN ncr_stats nc ON nc.project_id = s.id
      LEFT JOIN defect_stats df ON df.project_id = s.id
      LEFT JOIN inc_stats ic ON ic.project_id = s.id
      LEFT JOIN permit_stats pm ON pm.project_id = s.id
      LEFT JOIN rfi_stats rf ON rf.project_id = s.id`
          : ""
      }
      ${availability.stock ? "LEFT JOIN stock_stats st ON st.project_id = s.id" : ""}
      LEFT JOIN past_due_disp pd ON pd.project_id = s.id
      LEFT JOIN act_agg aa ON aa.project_id = s.id
      LEFT JOIN cal_agg ca ON ca.project_id = s.id
      LEFT JOIN base b ON b.project_id = s.id
      ORDER BY lower(s.name), s.id`,
      values: [projectIds],
    })
  ).rows;

  // Financial & Forecast Rows (Phase 4 exact definitions + optional [from, to] transaction window)
  // The all-time view already supplies these four totals. Only build
  // the ledger scans and joins when the caller requested a date range.
  // All SQL fragments are constants. Bind user filters as parameters.
  const windowed = fromDate !== null || toDate !== null;
  const windowTotals = windowed
    ? `win_exp AS (
        SELECT project_id, currency, coalesce(sum(amount),0)::numeric(32,2) AS amt
        FROM expenditure_register
        WHERE project_id = ANY($1::uuid[]) AND status IN ('posted','reversal_requested')
          AND ($3::date IS NULL OR incurred_on >= $3)
          AND ($4::date IS NULL OR incurred_on <= $4)
        GROUP BY project_id, currency
      ), win_rev AS (
        SELECT project_id, currency, coalesce(sum(net),0)::numeric(32,2) AS net_amt
        FROM customer_invoice_register
        WHERE project_id = ANY($1::uuid[]) AND status IN ('posted','reversal_requested')
          AND ($3::date IS NULL OR issued_on >= $3)
          AND ($4::date IS NULL OR issued_on <= $4)
        GROUP BY project_id, currency
      ), win_in AS (
        SELECT project_id, currency, coalesce(sum(amount),0)::numeric(32,2) AS amt
        FROM customer_receipt_register
        WHERE project_id = ANY($1::uuid[]) AND status IN ('cleared','void_requested')
          AND ($3::date IS NULL OR settled_on >= $3)
          AND ($4::date IS NULL OR settled_on <= $4)
        GROUP BY project_id, currency
      ), win_out AS (
        SELECT project_id, currency, coalesce(sum(amt),0)::numeric(32,2) AS amt
        FROM (
          SELECT project_id, currency, amount AS amt FROM payment_disbursement_register
          WHERE project_id = ANY($1::uuid[]) AND status IN ('cleared','void_requested')
            AND ($3::date IS NULL OR settled_on >= $3) AND ($4::date IS NULL OR settled_on <= $4)
          UNION ALL
          SELECT project_id, currency, amount AS amt FROM supplier_payment_register
          WHERE project_id = ANY($1::uuid[]) AND status IN ('cleared','void_requested')
            AND ($3::date IS NULL OR settled_on >= $3) AND ($4::date IS NULL OR settled_on <= $4)
          UNION ALL
          SELECT project_id, currency, amount AS amt FROM retention_payout_register
          WHERE project_id = ANY($1::uuid[]) AND status IN ('cleared','void_requested')
            AND ($3::date IS NULL OR settled_on >= $3) AND ($4::date IS NULL OR settled_on <= $4)
          UNION ALL
          SELECT project_id, currency, amount AS amt FROM direct_expense_payment_register
          WHERE project_id = ANY($1::uuid[]) AND status IN ('cleared','void_requested')
            AND ($3::date IS NULL OR settled_on >= $3) AND ($4::date IS NULL OR settled_on <= $4)
        ) x
        GROUP BY project_id, currency
      ),`
    : "";
  const windowJoins = windowed
    ? `
      LEFT JOIN win_exp we USING (project_id, currency)
      LEFT JOIN win_rev wr USING (project_id, currency)
      LEFT JOIN win_in wi USING (project_id, currency)
      LEFT JOIN win_out wo USING (project_id, currency)`
    : "";
  const actual = windowed ? "coalesce(we.amt,0)" : "bp.actual_cost";
  const revenue = windowed ? "coalesce(wr.net_amt,0)" : "bp.billed_revenue_net";
  const collected = windowed ? "coalesce(wi.amt,0)" : "bp.collected_cash";
  const outflows = windowed ? "coalesce(wo.amt,0)" : "bp.cleared_cash_outflows";

  // Early projects may have only budgets and direct costs. Mirror the two
  // source CTEs in project_profitability_by_currency (094). The latest
  // approved budget is per project, so currency filtering must come last.
  // Any other ledger or a date window uses the full accounting view.
  const basicLedger =
    !windowed &&
    !availability.procurement &&
    !availability.payments &&
    !availability.commercial;
  const finRows = basicLedger
    ? (
        await db.query(
          `WITH budgets AS (
            SELECT DISTINCT ON (b.project_id) b.project_id, b.currency,
              b.revision AS budget_revision, b.total AS budget_total
            FROM project_budget_proposals b
            JOIN project_budget_reviews r ON (r.project_id,r.proposal_id)=(b.project_id,b.id)
            WHERE b.project_id=ANY($1::uuid[]) AND r.decision='approved'
            ORDER BY b.project_id,b.revision DESC
          ), expenses AS (
            SELECT project_id, currency, sum(amount)::numeric(32,2) AS actual_cost
            FROM expenditure_register
            WHERE project_id=ANY($1::uuid[]) AND status IN ('posted','reversal_requested')
            GROUP BY project_id, currency
          )
          SELECT project_id, currency, budget_revision, budget_total::text,
            coalesce(actual_cost,0)::numeric(32,2)::text AS actual_cost,
            (budget_total - coalesce(actual_cost,0))::numeric(32,2)::text AS budget_variance,
            NULL AS estimate_revision, NULL AS estimate_total, NULL AS forecast_revision,
            NULL AS forecast_eac, NULL AS forecast_etc, NULL AS forecast_variance,
            '0.00' AS committed_cost, '0.00' AS billed_revenue_net, '0.00' AS collected_cash,
            '0.00' AS cleared_outflows, '0.00' AS po_committed, '0.00' AS matched_invoices,
            '0.00' AS supplier_outstanding
          FROM budgets FULL JOIN expenses USING (project_id, currency)
          WHERE $2::text='all' OR currency=$2 ORDER BY project_id, currency`,
          [projectIds, filters.currency],
        )
      ).rows
    : (
        await db.query({
          text: `WITH base_prof AS (
        SELECT * FROM project_profitability_by_currency
        WHERE project_id = ANY($1::uuid[])
          AND ($2::text = 'all' OR currency = $2)
      ), ${windowTotals} po_stats AS (
        SELECT p.project_id, o.currency,
          coalesce(sum(o.total),0)::numeric(32,2) AS po_committed
        FROM purchase_orders p
        JOIN purchase_order_decisions d ON (d.project_id,d.order_id)=(p.project_id,p.id) AND d.decision='issued'
        JOIN purchase_offer_terms o ON o.offer=p.offer_id
        WHERE p.project_id = ANY($1::uuid[])
        GROUP BY p.project_id, o.currency
      ), sup_bal AS (
        SELECT project_id, currency,
          coalesce(sum(stated_total),0)::numeric(32,2) AS matched_invoices,
          coalesce(sum(outstanding_payable),0)::numeric(32,2) AS supplier_outstanding
        FROM supplier_invoice_balances
        WHERE project_id = ANY($1::uuid[])
        GROUP BY project_id, currency
      )
      SELECT bp.project_id, bp.currency,
        bp.estimate_revision, bp.estimate_total::text,
        bp.budget_revision, bp.budget_total::text,
        bp.committed_cost::text,
        ${actual}::numeric(32,2)::text AS actual_cost,
        (bp.budget_total - ${actual})::numeric(32,2)::text AS budget_variance,
        bp.forecast_revision,
        bp.forecast_eac::text,
        bp.forecast_etc::text,
        CASE WHEN bp.forecast_eac IS NOT NULL THEN (bp.budget_total - bp.forecast_eac)::numeric(32,2)::text ELSE NULL END AS forecast_variance,
        ${revenue}::numeric(32,2)::text AS billed_revenue_net,
        ${collected}::numeric(32,2)::text AS collected_cash,
        ${outflows}::numeric(32,2)::text AS cleared_outflows,
        coalesce(ps.po_committed,0)::numeric(32,2)::text AS po_committed,
        coalesce(sb.matched_invoices,0)::numeric(32,2)::text AS matched_invoices,
        coalesce(sb.supplier_outstanding,0)::numeric(32,2)::text AS supplier_outstanding
      FROM base_prof bp
      ${windowJoins}
      LEFT JOIN po_stats ps USING (project_id, currency)
      LEFT JOIN sup_bal sb USING (project_id, currency)
      ORDER BY bp.project_id, bp.currency`,
          values: windowed
            ? [projectIds, filters.currency, fromDate, toDate]
            : [projectIds, filters.currency],
        })
      ).rows;

  // Procurement Analytics per project/currency
  const procRows = !availability.procurement
    ? []
    : (
        await db.query({
          text: `WITH req_counts AS (
        SELECT mr.project_id, count(DISTINCT mr.id)::int AS req_count
        FROM material_requisitions mr WHERE mr.project_id = ANY($1::uuid[])
        GROUP BY mr.project_id
      ), po_agg AS (
        SELECT p.project_id, o.currency,
          count(*) FILTER (WHERE d.decision = 'issued')::int AS issued_po_count,
          coalesce(sum(o.total) FILTER (WHERE d.decision = 'issued'), 0)::numeric(32,2) AS po_committed
        FROM purchase_orders p
        JOIN purchase_offer_terms o ON o.offer = p.offer_id
        LEFT JOIN purchase_order_decisions d ON (d.project_id,d.order_id) = (p.project_id,p.id)
        WHERE p.project_id = ANY($1::uuid[])
          AND ($2::text = 'all' OR o.currency = $2)
          AND ($3::date IS NULL OR p.submitted_at::date >= $3)
          AND ($4::date IS NULL OR p.submitted_at::date <= $4)
        GROUP BY p.project_id, o.currency
      ), deliv AS (
        SELECT d.project_id, o.currency,
          count(DISTINCT (d.order_id, d.material_id)) FILTER (WHERE d.line_performance = 'completed_on_time')::int AS on_time_lines,
          count(DISTINCT (d.order_id, d.material_id)) FILTER (WHERE d.line_performance = 'completed_late')::int AS late_lines,
          count(DISTINCT (d.order_id, d.material_id)) FILTER (WHERE d.line_performance = 'overdue')::int AS overdue_lines
        FROM purchase_delivery_performance d
        JOIN purchase_orders p ON (p.project_id, p.id) = (d.project_id, d.order_id)
        JOIN purchase_offer_terms o ON o.offer = p.offer_id
        WHERE d.project_id = ANY($1::uuid[]) AND ($2::text = 'all' OR o.currency = $2)
        GROUP BY d.project_id, o.currency
      ), sup AS (
        SELECT project_id, currency,
          coalesce(sum(stated_total), 0)::numeric(32,2) AS matched_invoice_total,
          coalesce(sum(outstanding_payable), 0)::numeric(32,2) AS supplier_outstanding
        FROM supplier_invoice_balances
        WHERE project_id = ANY($1::uuid[]) AND ($2::text = 'all' OR currency = $2)
        GROUP BY project_id, currency
      ), reord AS (
        SELECT project_id, count(*) FILTER (WHERE alert)::int AS reorder_alerts
        FROM warehouse_reorder_status WHERE project_id = ANY($1::uuid[])
        GROUP BY project_id
      ), keys AS (
        SELECT project_id, currency FROM po_agg
        UNION SELECT project_id, currency FROM deliv
        UNION SELECT project_id, currency FROM sup
      )
      SELECT k.project_id, k.currency,
        coalesce(rc.req_count, 0) AS requisition_count,
        coalesce(pa.issued_po_count, 0) AS issued_po_count,
        coalesce(pa.po_committed, 0)::numeric(32,2)::text AS po_committed,
        coalesce(sp.matched_invoice_total, 0)::numeric(32,2)::text AS matched_invoice_total,
        coalesce(sp.supplier_outstanding, 0)::numeric(32,2)::text AS supplier_outstanding,
        coalesce(dl.on_time_lines, 0) AS on_time_lines,
        coalesce(dl.late_lines, 0) AS late_lines,
        coalesce(dl.overdue_lines, 0) AS overdue_lines,
        coalesce(rd.reorder_alerts, 0) AS reorder_alerts
      FROM keys k
      LEFT JOIN req_counts rc ON rc.project_id = k.project_id
      LEFT JOIN po_agg pa ON pa.project_id = k.project_id AND pa.currency = k.currency
      LEFT JOIN deliv dl ON dl.project_id = k.project_id AND dl.currency = k.currency
      LEFT JOIN sup sp ON sp.project_id = k.project_id AND sp.currency = k.currency
      LEFT JOIN reord rd ON rd.project_id = k.project_id
      ORDER BY k.project_id, k.currency`,
          values: [projectIds, filters.currency, fromDate, toDate],
        })
      ).rows;

  // Contractor Performance across authorized projects (from contractor_performance_metrics)
  const contRows = !availability.contractors
    ? []
    : (
        await db.query({
          text: `SELECT f.project_id,f.contractor_id,c.code,cr.name,cr.trade,cr.active,f.currency,
          f.effective_order_value::text,f.approved_variations_count,f.reversed_bills_count,
          f.certified_net_payable::text,f.cleared_paid::text,s.tasks_overdue,s.ncr_open,s.defects_total,
          s.schedule_score::text,s.quality_score::text,s.commercial_score::text,s.composite_score::text
        FROM contractor_currency_metrics f JOIN contractors c ON (c.project_id,c.id)=(f.project_id,f.contractor_id)
        JOIN LATERAL (SELECT name,trade,active FROM contractor_revisions WHERE project_id=f.project_id
            AND contractor_id=f.contractor_id ORDER BY revision DESC LIMIT 1) cr ON true
        CROSS JOIN LATERAL contractor_period_metrics(f.project_id,f.contractor_id,$3::date,$4::date) s
        WHERE f.project_id=ANY($1::uuid[]) AND ($2::text='all' OR f.currency=$2)
        ORDER BY f.project_id,c.code,f.contractor_id,f.currency`,
          values: [projectIds, filters.currency, fromDate, toDate],
        })
      ).rows;

  // Build project cards with schedule variance + health indicators
  const projectsAll = opsRows.map((row) => {
    const netResult = calculateNetwork(
      row.activities ?? [],
      row.calendars ?? [],
    );
    const forecastFinish = netResult.finish ?? null;
    const finishVarianceDays =
      forecastFinish && row.baseline_finish
        ? calendarDayVariance(row.baseline_finish, forecastFinish)
        : null;
    const myFinances = finRows.filter((f) => f.project_id === row.id);
    const hasOverBudget = myFinances.some(
      (f) => toCents(f.budget_variance ?? "0") < 0n,
    );
    const hasForecastOverrun = myFinances.some(
      (f) => f.forecast_variance !== null && toCents(f.forecast_variance) < 0n,
    );
    const missingForecast = myFinances.some((f) => f.forecast_eac === null);
    const myProc = procRows.filter((pr) => pr.project_id === row.id);
    const overduePoLines = myProc.reduce(
      (acc, pr) => acc + Number(pr.overdue_lines),
      0,
    );

    const reasons: string[] = [];
    if (finishVarianceDays !== null && finishVarianceDays > 0)
      reasons.push(`Schedule slip (${finishVarianceDays}d)`);
    if (hasOverBudget) reasons.push("Budget overrun");
    if (hasForecastOverrun) reasons.push("Forecast EAC exceeds budget");
    if (row.incidents_open > 0)
      reasons.push(`${row.incidents_open} open safety incident(s)`);
    if (row.ncrs_open > 0) reasons.push(`${row.ncrs_open} open NCR(s)`);
    if (row.past_due_disbursements > 0)
      reasons.push(`${row.past_due_disbursements} past-due disbursement(s)`);
    if (row.overdue_tasks > 0)
      reasons.push(`${row.overdue_tasks} overdue task(s)`);
    if (row.shortages > 0) reasons.push(`${row.shortages} low-stock alert(s)`);
    if (overduePoLines > 0)
      reasons.push(`${overduePoLines} overdue PO line(s)`);
    if (missingForecast) reasons.push("Approved cost forecast missing");

    let healthStatus: "healthy" | "watch" | "critical" = "healthy";
    if (
      (finishVarianceDays !== null && finishVarianceDays > 0) ||
      hasOverBudget ||
      hasForecastOverrun ||
      row.incidents_open > 0 ||
      row.ncrs_open > 0 ||
      row.past_due_disbursements > 0
    ) {
      healthStatus = "critical";
    } else if (
      row.overdue_tasks > 0 ||
      row.reports_pending > 0 ||
      row.shortages > 0 ||
      overduePoLines > 0 ||
      missingForecast
    ) {
      healthStatus = "watch";
    }

    const currencies = myFinances.map((f) => {
      const hasForecast = f.forecast_eac !== null;
      const netCash = fromCents(
        toCents(f.collected_cash) - toCents(f.cleared_outflows),
      );
      const actualMargin = fromCents(
        toCents(f.billed_revenue_net) - toCents(f.actual_cost),
      );
      const forecastMargin =
        hasForecast && !fromDate && !toDate
          ? fromCents(toCents(f.billed_revenue_net) - toCents(f.forecast_eac))
          : null;
      return {
        currency: String(f.currency),
        estimateRevision: f.estimate_revision as number | null,
        estimateTotal: (f.estimate_total as string | null) ?? null,
        budgetRevision: f.budget_revision as number | null,
        budgetTotal: f.budget_total as string | null,
        committedCost: String(f.committed_cost ?? "0.00"),
        actualCost: String(f.actual_cost ?? "0.00"),
        budgetVariance: f.budget_variance as string | null,
        forecastRevision: f.forecast_revision as number | null,
        forecastEac: (f.forecast_eac as string | null) ?? null,
        forecastEtc: (f.forecast_etc as string | null) ?? null,
        forecastVariance: (f.forecast_variance as string | null) ?? null,
        billedRevenueNet: String(f.billed_revenue_net ?? "0.00"),
        collectedCash: String(f.collected_cash ?? "0.00"),
        clearedOutflows: String(f.cleared_outflows ?? "0.00"),
        netCashFlow: netCash,
        actualMargin,
        forecastMargin,
        hasApprovedForecast: hasForecast,
        missingForecastReason: hasForecast
          ? null
          : "No approved cost forecast in this currency",
        poCommitted: String(f.po_committed ?? "0.00"),
        supplierOutstanding: String(f.supplier_outstanding ?? "0.00"),
      };
    });

    return {
      id: String(row.id),
      name: String(row.name),
      healthStatus,
      healthReasons: reasons,
      tasksTotal: Number(row.tasks_total),
      overdueTasks: Number(row.overdue_tasks),
      reportsPending: Number(row.reports_pending),
      inspectionsOpen: Number(row.inspections_open),
      ncrsOpen: Number(row.ncrs_open),
      defectsOpen: Number(row.defects_open),
      incidentsOpen: Number(row.incidents_open),
      activePermits: Number(row.active_permits),
      openRfis: Number(row.open_rfis),
      shortages: Number(row.shortages),
      pastDueDisbursements: Number(row.past_due_disbursements),
      activityCount: Number(row.activity_count),
      baselineVersion: row.baseline_version as number | null,
      baselineFinish: (row.baseline_finish as string | null) ?? null,
      forecastFinish,
      finishVarianceDays,
      currencies,
    };
  });

  const filteredProjects = projectsAll.filter(
    (p) =>
      filters.healthStatus === "all" || p.healthStatus === filters.healthStatus,
  );
  const activeIds = new Set(filteredProjects.map((p) => p.id));

  // Aggregate strictly per-currency across filtered projects ONLY
  const currencyMap = new Map<
    string,
    {
      budget: bigint;
      committed: bigint;
      actual: bigint;
      budgetVar: bigint;
      allHaveBudget: boolean;
      eacSum: bigint;
      etcSum: bigint;
      forecastVarSum: bigint;
      hasAnyForecast: boolean;
      allHaveForecast: boolean;
      billedNet: bigint;
      collected: bigint;
      clearedOut: bigint;
      poCommitted: bigint;
      supOutstanding: bigint;
    }
  >();

  for (const proj of filteredProjects) {
    for (const c of proj.currencies) {
      const cur = currencyMap.get(c.currency) ?? {
        budget: 0n,
        committed: 0n,
        actual: 0n,
        budgetVar: 0n,
        allHaveBudget: true,
        eacSum: 0n,
        etcSum: 0n,
        forecastVarSum: 0n,
        hasAnyForecast: false,
        allHaveForecast: true,
        billedNet: 0n,
        collected: 0n,
        clearedOut: 0n,
        poCommitted: 0n,
        supOutstanding: 0n,
      };
      if (c.budgetTotal === null) cur.allHaveBudget = false;
      cur.budget += toCents(c.budgetTotal ?? "0");
      cur.committed += toCents(c.committedCost);
      cur.actual += toCents(c.actualCost);
      cur.budgetVar += toCents(c.budgetVariance ?? "0");
      if (c.hasApprovedForecast && c.forecastEac !== null) {
        cur.hasAnyForecast = true;
        cur.eacSum += toCents(c.forecastEac ?? "0");
        cur.etcSum += toCents(c.forecastEtc ?? "0");
        cur.forecastVarSum += toCents(c.forecastVariance ?? "0");
      } else {
        cur.allHaveForecast = false;
      }
      cur.billedNet += toCents(c.billedRevenueNet);
      cur.collected += toCents(c.collectedCash);
      cur.clearedOut += toCents(c.clearedOutflows);
      cur.poCommitted += toCents(c.poCommitted);
      cur.supOutstanding += toCents(c.supplierOutstanding);
      currencyMap.set(c.currency, cur);
    }
  }

  const currencyTotals: ControlTowerCurrencyRow[] = Array.from(
    currencyMap.entries(),
  )
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([currency, sum]) => ({
      currency,
      budgetTotal: sum.allHaveBudget ? fromCents(sum.budget) : null,
      committedCost: fromCents(sum.committed),
      actualCost: fromCents(sum.actual),
      budgetVariance: sum.allHaveBudget ? fromCents(sum.budgetVar) : null,
      forecastEac:
        sum.allHaveForecast && sum.hasAnyForecast
          ? fromCents(sum.eacSum)
          : null,
      forecastEtc:
        sum.allHaveForecast && sum.hasAnyForecast
          ? fromCents(sum.etcSum)
          : null,
      forecastVariance:
        sum.allHaveBudget && sum.allHaveForecast && sum.hasAnyForecast
          ? fromCents(sum.forecastVarSum)
          : null,
      billedRevenueNet: fromCents(sum.billedNet),
      collectedCash: fromCents(sum.collected),
      clearedOutflows: fromCents(sum.clearedOut),
      netCashFlow: fromCents(sum.collected - sum.clearedOut),
      actualMargin: fromCents(sum.billedNet - sum.actual),
      forecastMargin:
        sum.allHaveForecast && sum.hasAnyForecast && !fromDate && !toDate
          ? fromCents(sum.billedNet - sum.eacSum)
          : null,
      poCommitted: fromCents(sum.poCommitted),
      supplierOutstanding: fromCents(sum.supOutstanding),
    }));

  const procurementAnalytics: (ControlTowerProcurementRow & {
    projectId: string;
  })[] = procRows
    .filter((r) => activeIds.has(r.project_id))
    .map((r) => {
      const total =
        Number(r.on_time_lines) +
        Number(r.late_lines) +
        Number(r.overdue_lines);
      return {
        projectId: String(r.project_id),
        projectName: projectMap.get(r.project_id) ?? "Project",
        currency: String(r.currency),
        requisitionCount: Number(r.requisition_count),
        issuedPoCount: Number(r.issued_po_count),
        poCommitted: String(r.po_committed),
        matchedInvoiceTotal: String(r.matched_invoice_total),
        supplierOutstanding: String(r.supplier_outstanding),
        onTimeLines: Number(r.on_time_lines),
        lateLines: Number(r.late_lines),
        overdueLines: Number(r.overdue_lines),
        onTimePercent:
          total > 0
            ? ((Number(r.on_time_lines) * 100) / total).toFixed(2)
            : null,
        reorderAlerts: Number(r.reorder_alerts),
      };
    });

  const contractorAnalytics: (ControlTowerContractorRow & {
    projectId: string;
    contractorId: string;
    scheduleScore: string | null;
    qualityScore: string | null;
    commercialScore: string | null;
    compositeScore: string | null;
  })[] = contRows
    .filter((r) => activeIds.has(r.project_id))
    .map((r) => ({
      projectId: String(r.project_id),
      projectName: projectMap.get(r.project_id) ?? "Project",
      contractorId: String(r.contractor_id),
      code: String(r.code),
      name: String(r.name),
      trade: String(r.trade),
      currency: String(r.currency),
      effectiveOrderValue: String(r.effective_order_value),
      approvedVariationsCount: Number(r.approved_variations_count),
      reversedBillsCount: Number(r.reversed_bills_count),
      certifiedNetPayable: String(r.certified_net_payable),
      clearedPaid: String(r.cleared_paid),
      tasksOverdue: Number(r.tasks_overdue),
      ncrOpen: Number(r.ncr_open),
      defectsTotal: Number(r.defects_total),
      scheduleScore: r.schedule_score,
      qualityScore: r.quality_score,
      commercialScore: r.commercial_score,
      compositeScore: r.composite_score,
    }));

  const operationalSummary: (ControlTowerOperationalRow & {
    projectId: string;
  })[] = filteredProjects.map((p) => ({
    projectId: p.id,
    projectName: p.name,
    healthStatus: p.healthStatus,
    tasksTotal: p.tasksTotal,
    overdueTasks: p.overdueTasks,
    reportsPending: p.reportsPending,
    inspectionsOpen: p.inspectionsOpen,
    ncrsOpen: p.ncrsOpen,
    defectsOpen: p.defectsOpen,
    incidentsOpen: p.incidentsOpen,
    activePermits: p.activePermits,
    openRfis: p.openRfis,
    shortages: p.shortages,
  }));

  const filtersSummary = `Project=${filters.projectId ? projectMap.get(filters.projectId) : "All authorized"} | Currency=${filters.currency} | Health=${filters.healthStatus} | Date=${fromDate ?? "*"}..${toDate ?? "*"}`;

  return {
    asOf: new Date().toISOString(),
    companyName,
    filters,
    filtersSummary,
    availableProjects: visibleProjects.map((p) => ({ id: p.id, name: p.name })),
    kpiDictionary: CONTROL_TOWER_KPI_DICTIONARY,
    currencyTotals,
    projects: filteredProjects,
    procurementAnalytics,
    contractorAnalytics,
    operationalSummary,
  };
}

@Controller("v1/projects/:p/control-tower")
export class ControlTowerController {
  private readonly readDashboard = dashboardReader(
    (userId, project, filters: z.infer<typeof filterSchema>) =>
      transaction(async (db) => {
        await db.query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ");
        return computeControlTower(db, project, userId, filters);
      }),
  );
  @Get()
  @Header("Cache-Control", "private, no-store")
  async overview(
    @Req() req: IncomingMessage,
    @Param("p") p: string,
    @Query() query: unknown,
  ) {
    const user = await identity(req);
    return this.readDashboard(user.id, p, filterSchema.parse(query));
  }

  @Get("export.xlsx")
  @Header("Cache-Control", "private, no-store")
  @Header("X-Content-Type-Options", "nosniff")
  async exportWorkbook(
    @Req() req: IncomingMessage,
    @Param("p") p: string,
    @Query() query: unknown,
  ) {
    const user = await identity(req);
    const buf = await transaction(async (db) => {
      await db.query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ");
      const ac = await projectAccess(db, p, user.id, true);
      await requireExternalExports(db, ac.company_id);
      const data = await computeControlTower(db, p, user.id, query);
      const projectForecasts: ControlTowerProjectFinanceRow[] = [];
      for (const proj of data.projects) {
        for (const cur of proj.currencies) {
          projectForecasts.push({
            projectId: proj.id,
            projectName: proj.name,
            healthStatus: proj.healthStatus,
            baselineFinish: proj.baselineFinish,
            forecastFinish: proj.forecastFinish,
            finishVarianceDays: proj.finishVarianceDays,
            ...cur,
          });
        }
      }
      const workbook = await renderControlTowerWorkbook({
        companyName: data.companyName,
        generatedAt: data.asOf,
        filtersSummary: data.filtersSummary,
        kpiDictionary: data.kpiDictionary,
        currencyTotals: data.currencyTotals,
        projectForecasts,
        procurement: data.procurementAnalytics,
        contractors: data.contractorAnalytics,
        operations: data.operationalSummary,
      });
      const digest = createHash("sha256").update(workbook).digest("hex");
      await audit(
        db,
        ac.company_id,
        p,
        user.id,
        "control-tower.export.xlsx",
        p,
        1,
        {
          digest,
          filters: data.filtersSummary,
        },
      );
      return workbook;
    });
    return new StreamableFile(buf, {
      type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      disposition: 'attachment; filename="control-tower-report.xlsx"',
    });
  }

  @Get("export.pdf")
  @Header("Cache-Control", "private, no-store")
  @Header("X-Content-Type-Options", "nosniff")
  async exportPdf(
    @Req() req: IncomingMessage,
    @Param("p") p: string,
    @Query() query: unknown,
  ) {
    const user = await identity(req);
    const buf = await transaction(async (db) => {
      await db.query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ");
      const ac = await projectAccess(db, p, user.id, true);
      await requireExternalExports(db, ac.company_id);
      const data = await computeControlTower(db, p, user.id, query);
      const digestInput = createHash("sha256")
        .update(
          JSON.stringify({
            filters: data.filtersSummary,
            totals: data.currencyTotals,
          }),
        )
        .digest("hex");
      const pdf = await renderControlTowerPdf({
        companyName: data.companyName,
        generatedAt: data.asOf,
        filtersSummary: data.filtersSummary,
        digest: digestInput,
        currencyTotals: data.currencyTotals,
        projects: data.projects,
        kpiDictionary: data.kpiDictionary,
      });
      const digest = createHash("sha256").update(pdf).digest("hex");
      await audit(
        db,
        ac.company_id,
        p,
        user.id,
        "control-tower.export.pdf",
        p,
        1,
        {
          digest,
          filters: data.filtersSummary,
        },
      );
      return pdf;
    });
    return new StreamableFile(buf, {
      type: "application/pdf",
      disposition: 'attachment; filename="control-tower-report.pdf"',
    });
  }
}
