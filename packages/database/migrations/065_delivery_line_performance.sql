-- Keep each dated tranche for inspection, with one classification for the issued PO line.
CREATE VIEW purchase_delivery_performance AS
SELECT s.*,
 CASE WHEN bool_or(s.status='overdue') OVER line THEN 'overdue'
      WHEN bool_and(s.outstanding=0) OVER line AND bool_or(s.late_accepted>0) OVER line THEN 'completed_late'
      WHEN bool_and(s.outstanding=0) OVER line THEN 'completed_on_time'
      ELSE 'open' END AS line_performance
FROM purchase_delivery_schedule_status s
WINDOW line AS (PARTITION BY s.project_id,s.order_id,s.material_id);
