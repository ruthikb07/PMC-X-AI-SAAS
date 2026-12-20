import type { PoolClient } from "pg";
import {
  calculateNetwork,
  calendarDayVariance,
} from "../../../packages/contracts/critical-path.ts";

export async function companyPortfolio(
  db: PoolClient,
  companyId: string,
  userId: string,
) {
  const visible = `WITH visible AS MATERIALIZED (
          SELECT p.id,p.name,p.reporting_timezone FROM projects p JOIN members m ON m.project_id=p.id
          WHERE p.company_id=$1 AND m.user_id=$2 AND m.role='manager' AND m.revoked_at IS NULL
        )`;
  // Resolve optional registers inside the same grant snapshot as the report.
  // Direct callers using READ COMMITTED still get the original single-query plan.
  const [{ stock, deliveries, valuations }] = (
    await db.query(
      `${visible}
        SELECT current_setting('transaction_isolation') NOT IN ('repeatable read','serializable') OR
            EXISTS(SELECT FROM warehouse_reorder_levels w JOIN visible v ON v.id=w.project_id) AS stock,
          current_setting('transaction_isolation') NOT IN ('repeatable read','serializable') OR
            EXISTS(SELECT FROM purchase_orders o JOIN visible v ON v.id=o.project_id) AS deliveries,
          current_setting('transaction_isolation') NOT IN ('repeatable read','serializable') OR
            EXISTS(SELECT FROM contractor_bills b JOIN visible v ON v.id=b.project_id) AS valuations`,
      [companyId, userId],
    )
  ).rows;

  const records = (
    await db.query(
      `${visible}, approved AS (
          SELECT r.project_id,r.task_id,sum(r.quantity) AS quantity
          FROM effective_field_reports r JOIN visible v ON v.id=r.project_id GROUP BY r.project_id,r.task_id
        ), due_work AS (
          SELECT t.project_id,count(*)::int AS overdue FROM tasks t JOIN visible p ON p.id=t.project_id
          LEFT JOIN approved a ON a.task_id=t.id AND a.project_id=t.project_id
          WHERE t.due<(CURRENT_TIMESTAMP AT TIME ZONE p.reporting_timezone)::date AND coalesce(a.quantity,0)<t.planned GROUP BY t.project_id
        ), reports_waiting AS (
          SELECT r.project_id,count(*)::int AS pending FROM reports r JOIN visible v ON v.id=r.project_id
          WHERE NOT EXISTS(SELECT 1 FROM reviews d WHERE d.report_id=r.id)
          AND NOT EXISTS(SELECT 1 FROM replacements x WHERE x.previous_id=r.id) GROUP BY r.project_id
        )${
          stock
            ? `, low_stock AS (
          SELECT s.project_id,count(*)::int AS shortages FROM warehouse_reorder_status s
          JOIN visible v ON v.id=s.project_id WHERE s.alert GROUP BY s.project_id
        )`
            : ""
        }
        ${
          deliveries
            ? `, delivery_performance AS (
          SELECT d.project_id,
            count(DISTINCT (d.order_id,d.material_id)) FILTER (WHERE d.line_performance='overdue')::int AS overdue_lines,
            count(DISTINCT (d.order_id,d.material_id)) FILTER (WHERE d.line_performance='completed_late')::int AS completed_late_lines
          FROM purchase_delivery_performance d JOIN visible v ON v.id=d.project_id GROUP BY d.project_id
        )`
            : ""
        }
        ${
          valuations
            ? `, valued_orders AS (
          SELECT o.project_id,o.contractor_id,c.code,q.currency,o.id,o.reference,p.name,o.contractor_revision,
            count(*) FILTER (WHERE x.bill_id IS NULL)::int AS accepted_count,
            coalesce(sum(b.current_gross) FILTER (WHERE x.bill_id IS NULL),0.00) AS accepted_gross,
            count(x.bill_id)::int AS reversed_count,
            coalesce(sum(b.current_gross) FILTER (WHERE x.bill_id IS NOT NULL),0.00) AS reversed_gross
          FROM visible v JOIN work_orders o ON o.project_id=v.id
          JOIN work_order_decisions d ON (d.project_id,d.order_id)=(o.project_id,o.id) AND d.decision='issued'
          JOIN contractors c ON (c.project_id,c.id)=(o.project_id,o.contractor_id)
          JOIN contractor_revisions p ON (p.project_id,p.contractor_id,p.revision)=(o.project_id,o.contractor_id,o.contractor_revision)
          JOIN boq_versions q ON (q.project_id,q.revision)=(o.project_id,o.boq_revision)
          JOIN contractor_bills b ON (b.project_id,b.order_id)=(o.project_id,o.id)
          JOIN contractor_bill_reviews r ON (r.project_id,r.bill_id)=(b.project_id,b.id) AND r.decision='accepted'
          LEFT JOIN contractor_reversal_reviews x ON (x.project_id,x.bill_id)=(b.project_id,b.id) AND x.decision='reversed'
          GROUP BY o.id,c.code,q.currency,p.name
        ), contractor_currency AS (
          SELECT project_id,contractor_id,code,currency,sum(accepted_count)::int AS accepted_count,
            sum(accepted_gross)::text AS accepted_gross,sum(reversed_count)::int AS reversed_count,
            sum(reversed_gross)::text AS reversed_gross,
            jsonb_agg(jsonb_build_object('id',id,'reference',reference,'contractor',name,
              'revision',contractor_revision) ORDER BY reference,id) AS orders
          FROM valued_orders GROUP BY project_id,contractor_id,code,currency
        ), valuations AS (
          SELECT project_id,jsonb_agg(to_jsonb(c)-'project_id' ORDER BY code,currency) AS contractors
          FROM contractor_currency c GROUP BY project_id
        )`
            : ""
        }, activities AS MATERIALIZED (
          SELECT a.project_id,a.code,a.earliest_start,a.duration,a.predecessors,a.dependency_links,a.calendar_code,a.calendar_revision
          FROM current_activities a JOIN visible v ON v.id=a.project_id
        ), networks AS (
          SELECT project_id,jsonb_agg(to_jsonb(a)-'project_id' ORDER BY code) AS activities
          FROM activities a GROUP BY project_id
        ), calendars AS (
          SELECT c.project_id,jsonb_agg(jsonb_build_object('code',c.code,'revision',c.revision,
            'working_days',c.working_days,'exceptions',c.exceptions)) AS calendars
          FROM project_calendars c JOIN (SELECT DISTINCT project_id,calendar_code,calendar_revision FROM activities) a
            ON (c.project_id,c.code,c.revision)=(a.project_id,a.calendar_code,a.calendar_revision)
          GROUP BY c.project_id
        ), baselines AS (
          SELECT DISTINCT ON (b.project_id) b.project_id,b.version,b.finish::text AS finish
          FROM schedule_baselines b JOIN visible v ON v.id=b.project_id
          JOIN schedule_baseline_reviews r USING(project_id,version)
          WHERE r.decision='approved' ORDER BY b.project_id,b.version DESC
        )
        SELECT v.id,v.name,coalesce(d.overdue,0) AS overdue,coalesce(r.pending,0) AS pending,
          ${stock ? "coalesce(s.shortages,0)" : "0"} AS shortages,statement_timestamp() AS measured_at,
          n.activities,c.calendars,b.version AS baseline_version,b.finish AS baseline_finish,
          ${valuations ? "coalesce(cv.contractors,'[]'::jsonb)" : "'[]'::jsonb"} AS contractor_valuations,
          ${deliveries ? "coalesce(dp.overdue_lines,0) AS overdue_lines,coalesce(dp.completed_late_lines,0) AS completed_late_lines" : "0 AS overdue_lines,0 AS completed_late_lines"}
        FROM visible v LEFT JOIN due_work d ON d.project_id=v.id LEFT JOIN reports_waiting r ON r.project_id=v.id
        ${deliveries ? "LEFT JOIN delivery_performance dp ON dp.project_id=v.id" : ""}
        ${valuations ? "LEFT JOIN valuations cv ON cv.project_id=v.id" : ""}
        ${stock ? "LEFT JOIN low_stock s ON s.project_id=v.id" : ""} LEFT JOIN networks n ON n.project_id=v.id
        LEFT JOIN calendars c ON c.project_id=v.id LEFT JOIN baselines b ON b.project_id=v.id ORDER BY v.name,v.id`,
      [companyId, userId],
    )
  ).rows;
  return records.map(({ activities, calendars, ...row }) => {
    const forecast = calculateNetwork(activities ?? [], calendars ?? []).finish;
    const days =
      forecast && row.baseline_finish
        ? calendarDayVariance(row.baseline_finish, forecast)
        : null;
    return {
      ...row,
      forecast_finish: forecast,
      finish_variance_days: days,
    };
  });
}
