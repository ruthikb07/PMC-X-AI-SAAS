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
  const records = (
    await db.query(
      `WITH visible AS MATERIALIZED (
          SELECT p.id,p.name FROM projects p JOIN members m ON m.project_id=p.id
          WHERE p.company_id=$1 AND m.user_id=$2 AND m.role='manager' AND m.revoked_at IS NULL
        ), approved AS (
          SELECT r.project_id,r.task_id,sum(r.quantity) AS quantity
          FROM effective_field_reports r JOIN visible v ON v.id=r.project_id GROUP BY r.project_id,r.task_id
        ), due_work AS (
          SELECT t.project_id,count(*)::int AS overdue FROM tasks t JOIN visible v ON v.id=t.project_id
          LEFT JOIN approved a ON a.task_id=t.id AND a.project_id=t.project_id
          WHERE t.due<CURRENT_DATE AND coalesce(a.quantity,0)<t.planned GROUP BY t.project_id
        ), reports_waiting AS (
          SELECT r.project_id,count(*)::int AS pending FROM reports r JOIN visible v ON v.id=r.project_id
          WHERE NOT EXISTS(SELECT 1 FROM reviews d WHERE d.report_id=r.id)
          AND NOT EXISTS(SELECT 1 FROM replacements x WHERE x.previous_id=r.id) GROUP BY r.project_id
        ), low_stock AS (
          SELECT s.project_id,count(*)::int AS shortages FROM warehouse_reorder_status s
          JOIN visible v ON v.id=s.project_id WHERE s.alert GROUP BY s.project_id
        ), delivery_performance AS (
          SELECT d.project_id,
            count(DISTINCT (d.order_id,d.material_id)) FILTER (WHERE d.line_performance='overdue')::int AS overdue_lines,
            count(DISTINCT (d.order_id,d.material_id)) FILTER (WHERE d.line_performance='completed_late')::int AS completed_late_lines
          FROM purchase_delivery_performance d JOIN visible v ON v.id=d.project_id GROUP BY d.project_id
        ), activities AS MATERIALIZED (
          SELECT a.project_id,a.code,a.earliest_start,a.duration,a.predecessors,a.calendar_code,a.calendar_revision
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
          coalesce(s.shortages,0) AS shortages,statement_timestamp() AS measured_at,
          n.activities,c.calendars,b.version AS baseline_version,b.finish AS baseline_finish,
          coalesce(dp.overdue_lines,0) AS overdue_lines,coalesce(dp.completed_late_lines,0) AS completed_late_lines
        FROM visible v LEFT JOIN due_work d ON d.project_id=v.id LEFT JOIN reports_waiting r ON r.project_id=v.id
        LEFT JOIN delivery_performance dp ON dp.project_id=v.id
        LEFT JOIN low_stock s ON s.project_id=v.id LEFT JOIN networks n ON n.project_id=v.id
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
