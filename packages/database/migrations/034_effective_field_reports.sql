CREATE VIEW effective_field_reports AS
SELECT r.project_id, r.id, r.task_id, r.actor, r.work_date, r.quantity,
       r.notes, r.corrects, v.actor AS reviewer, v.created_at AS reviewed_at
FROM reports r
JOIN reviews v ON (v.project_id,v.report_id)=(r.project_id,r.id)
WHERE v.decision='approved'
  AND NOT EXISTS (SELECT 1 FROM replacements x WHERE x.previous_id=r.id);
