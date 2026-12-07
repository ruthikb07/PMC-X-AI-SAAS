import type { PoolClient } from "pg";

/** Reconstruct independent decisions against the immutable network frozen at submission. */
export async function baselineHistory(
  db: PoolClient,
  project: string,
  at: string,
) {
  const { rows } = await db.query(
    `WITH known AS (
       SELECT b.version,b.name,b.reason AS submission_reason,b.finish,b.actor AS author_id,
         author.name AS author,b.recorded_at AS submitted_at,
         coalesce(r.decision,'submitted') AS status,r.actor AS reviewer_id,reviewer.name AS reviewer,
         r.reason AS review_reason,r.recorded_at AS reviewed_at
       FROM schedule_baselines b JOIN "user" author ON author.id=b.actor
       LEFT JOIN schedule_baseline_reviews r ON (r.project_id,r.version)=(b.project_id,b.version) AND r.recorded_at<=$2
       LEFT JOIN "user" reviewer ON reviewer.id=r.actor
       WHERE b.project_id=$1 AND b.recorded_at<=$2
     ), effective AS (
       SELECT max(version) AS version FROM known WHERE status='approved'
     )
     SELECT k.version,k.name,k.submission_reason,k.finish::text,k.author_id,k.author,
       to_char(k.submitted_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS submitted_at,
       k.status,k.reviewer_id,k.reviewer,k.review_reason,
       to_char(k.reviewed_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS reviewed_at,
       coalesce(k.version=e.version,false) AS effective,
       CASE WHEN k.version=e.version THEN (SELECT jsonb_agg(jsonb_build_object(
         'code',a->>'code','name',a->>'name','revision',(a->>'revision')::int,
         'start',a->>'earlyStart','finish',a->>'earlyFinish','calendar',a->>'calendar_code',
         'calendar_revision',(a->>'calendar_revision')::int) ORDER BY a->>'code')
         FROM schedule_baselines source CROSS JOIN LATERAL jsonb_array_elements(source.activities) a
         WHERE source.project_id=$1 AND source.version=k.version) END AS activities
     FROM known k CROSS JOIN effective e ORDER BY k.version DESC`,
    [project, at],
  );
  return rows;
}
