import { BadRequestException } from "@nestjs/common";
import type { PoolClient } from "pg";
import { z } from "zod";
import { baselineHistory } from "./baseline-history.ts";

const filter = z.strictObject({
  at: z.iso
    .datetime()
    .max(32)
    .refine(
      (value) => !/\.\d{7}/.test(value),
      "Use at most six fractional digits.",
    )
    .optional(),
  page: z.coerce.number().int().min(1).max(1000000).default(1),
});
const pageSize = 25;
export async function fieldHistory(
  db: PoolClient,
  project: string,
  raw: unknown,
) {
  const { at, page } = filter.parse(raw);
  const {
    rows: [moment],
  } = await db.query(
    `SELECT to_char(coalesce($1::timestamptz,statement_timestamp()) AT TIME ZONE 'UTC',
       'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS cutoff,
       $1::timestamptz > statement_timestamp() AS future`,
    [at ?? null],
  );
  if (moment.future)
    throw new BadRequestException(
      "Choose a recorded time in the past or present.",
    );
  const {
    rows: [result],
  } = await db.query(
    `WITH history AS MATERIALIZED (
      SELECT r.id,r.task_id,r.actor,author.name AS submitter,r.work_date,r.quantity,r.notes,r.corrects,
        r.created_at AS submitted_at,v.actor AS reviewer_id,reviewer.name AS reviewer,v.created_at AS reviewed_at,
        v.reason,x.next_id AS replaced_by,x.at AS replaced_at,
        CASE WHEN x.next_id IS NOT NULL THEN 'superseded' ELSE coalesce(v.decision,'submitted') END AS status
      FROM reports r JOIN "user" author ON author.id=r.actor
      LEFT JOIN reviews v ON (v.project_id,v.report_id)=(r.project_id,r.id) AND v.created_at<=$2
      LEFT JOIN "user" reviewer ON reviewer.id=v.actor
      LEFT JOIN (
        SELECT l.project_id,l.previous_id,l.next_id,a.created_at AS at
        FROM replacements l JOIN reviews a ON (a.project_id,a.report_id)=(l.project_id,l.next_id)
        WHERE l.project_id=$1 AND a.decision='approved' AND a.created_at<=$2
      ) x ON (x.project_id,x.previous_id)=(r.project_id,r.id)
      WHERE r.project_id=$1 AND r.created_at<=$2
    ), quantities AS (
      SELECT t.id,t.name,t.unit,coalesce(sum(h.quantity) FILTER (WHERE h.status='approved'),0.000)::text AS approved,
        count(*)::int AS report_count FROM history h JOIN tasks t ON t.project_id=$1 AND t.id=h.task_id
      GROUP BY t.id
    ), entries AS (
      SELECT h.id,h.task_id,h.actor,h.submitter,h.work_date,h.quantity::text AS recorded_quantity,
        h.notes,h.corrects,h.reviewer_id,h.reviewer,h.reason,h.replaced_by,h.status,t.name AS task,t.unit,
        to_char(h.submitted_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS submitted_at,
        to_char(h.reviewed_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS reviewed_at,
        to_char(h.replaced_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS replaced_at
      FROM history h JOIN tasks t ON t.project_id=$1 AND t.id=h.task_id
      ORDER BY h.submitted_at DESC,h.id LIMIT $3 OFFSET $4
    )
    SELECT (SELECT count(*)::int FROM history) AS total,
      coalesce((SELECT jsonb_agg(to_jsonb(q) ORDER BY q.name,q.id) FROM quantities q),'[]') AS tasks,
      coalesce((SELECT jsonb_agg(to_jsonb(e) ORDER BY e.submitted_at DESC,e.id) FROM entries e),'[]') AS reports`,
    [project, moment.cutoff, pageSize, (page - 1) * pageSize],
  );
  const baselines = await baselineHistory(db, project, moment.cutoff);
  return { at: moment.cutoff, page, pageSize, ...result, baselines };
}
