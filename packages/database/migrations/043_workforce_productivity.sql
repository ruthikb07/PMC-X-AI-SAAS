CREATE VIEW productivity_labor_sources AS
SELECT a.project_id,a.work_date,a.worker,a.worker_revision,w.name,a.crew,a.revision,a.minutes,
       a.reason,a.allocation,a.allocation_revision,b.activity,b.activity_revision,s.task_id
FROM current_crew_attendance a
JOIN workforce_roster w ON (w.project_id,w.code,w.revision)=(a.project_id,a.worker,a.worker_revision)
LEFT JOIN planning_allocations b ON (b.project_id,b.reference,b.revision)=(a.project_id,a.allocation,a.allocation_revision)
LEFT JOIN activity_revisions s ON (s.project_id,s.code,s.revision)=(b.project_id,b.activity,b.activity_revision)
WHERE a.status='present';

CREATE VIEW workforce_productivity AS
WITH output AS (
 SELECT project_id,work_date,task_id,sum(quantity) AS quantity
 FROM effective_field_reports GROUP BY project_id,work_date,task_id
), hours AS NOT MATERIALIZED (
 SELECT project_id,work_date,task_id,sum(minutes) AS minutes
 FROM productivity_labor_sources GROUP BY project_id,work_date,task_id
), linked AS (SELECT * FROM hours WHERE task_id IS NOT NULL)
SELECT t.project_id,coalesce(output.work_date,linked.work_date) AS work_date,t.id AS task_id,t.name,t.unit,quantity,linked.minutes,
       coalesce(unassigned.minutes,0) AS unattributed_minutes,
       CASE WHEN unassigned.minutes IS NULL THEN round(quantity*60/nullif(linked.minutes,0),3) END AS rate
FROM output FULL JOIN linked USING(project_id,work_date,task_id)
JOIN tasks t ON (t.project_id,t.id)=(coalesce(output.project_id,linked.project_id),coalesce(output.task_id,linked.task_id))
LEFT JOIN hours unassigned ON unassigned.task_id IS NULL AND unassigned.project_id=t.project_id
 AND unassigned.work_date=coalesce(output.work_date,linked.work_date);
