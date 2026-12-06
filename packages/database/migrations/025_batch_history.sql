-- A batch may arrive on several deliveries. Keep each source reference and
-- follow pooled quantities through custody without assigning them to a supplier twice.
CREATE VIEW material_batch_events AS
SELECT h.project_id,l.material_id,l.batch,h.id event_id,'receipt'::text kind,h.recorded_at occurred_at,h.actor,
  h.reference reference,'GRN-'||h.number source_ref,q.supplier origin,h.warehouse_code destination,
  jsonb_build_object('purchaseOrder','PO-'||q.number,'deliveryDate',h.delivery_on,'accepted',l.accepted::text,'rejected',l.rejected::text,'reason',l.reason) details
FROM goods_receipt_lines l JOIN goods_receipts h ON h.id=l.receipt_id
JOIN purchase_delivery_lines q ON (q.project_id,q.order_id,q.material_id)=(h.project_id,h.order_id,l.material_id)
UNION ALL
SELECT d.project_id,d.material_id,d.batch,d.id,d.kind,d.posted_at,d.actor,d.reference,'Dispatch '||d.number,d.source_code,
  coalesce(d.destination_code,k.name),jsonb_build_object('quantity',d.quantity::text)
FROM stock_dispatches d LEFT JOIN packages k ON k.id=d.package_id
UNION ALL
SELECT a.project_id,d.material_id,d.batch,a.id,'use',a.posted_at,a.actor,a.reference,'Issue '||d.number,k.name,NULL,
  jsonb_build_object('installed',a.installed::text,'wasted',a.wasted::text,'workDate',a.work_date,'notes',a.particulars,'reason',a.waste_reason)
FROM package_material_use a JOIN stock_dispatches d ON d.id=a.issue_id JOIN packages k ON k.id=d.package_id
UNION ALL
SELECT r.project_id,d.material_id,d.batch,r.id,'use_reversal',r.posted_at,r.actor,a.reference,'Issue '||d.number,NULL,k.name,
  jsonb_build_object('installedRestored',a.installed::text,'wasteRestored',a.wasted::text,'reason',r.reason)
FROM material_use_reversals r JOIN package_material_use a ON a.id=r.entry_id JOIN stock_dispatches d ON d.id=a.issue_id JOIN packages k ON k.id=d.package_id
UNION ALL
SELECT r.project_id,d.material_id,d.batch,r.id,'return',r.posted_at,r.actor,r.reference,'Return '||r.number,k.name,r.warehouse_code,
  jsonb_build_object('issue','Issue '||d.number,'quantity',r.quantity::text,'reason',r.reason)
FROM package_material_returns r JOIN stock_dispatches d ON d.id=r.issue_id JOIN packages k ON k.id=d.package_id
UNION ALL
SELECT c.project_id,c.material_id,c.batch,c.id,'count',c.counted_at,c.actor,c.reference,'Count '||c.number,c.warehouse_code,NULL,
  jsonb_build_object('expected',c.expected::text,'observed',c.observed::text,'variance',c.variance::text,'notes',c.notes)
FROM physical_stock_counts c
UNION ALL
SELECT r.project_id,c.material_id,c.batch,c.id,'count_review',r.reviewed_at,r.actor,c.reference,'Count '||c.number,c.warehouse_code,NULL,
  jsonb_build_object('decision',r.decision,'adjustment',CASE WHEN r.decision='approved' THEN c.variance::text ELSE '0.000' END,'reason',r.reason)
FROM stock_count_reviews r JOIN physical_stock_counts c ON c.id=r.count_id;
CREATE INDEX receipt_line_batch_trace ON goods_receipt_lines(project_id,material_id,batch);
CREATE INDEX dispatch_batch_trace ON stock_dispatches(project_id,material_id,batch);
CREATE INDEX count_batch_trace ON physical_stock_counts(project_id,material_id,batch);
