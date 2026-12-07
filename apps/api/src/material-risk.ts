import type { PoolClient } from "pg";

/** Read-only evaluation of enabled stock policies against outstanding project deliveries. */
export async function materialRiskBrief(db: PoolClient, project: string) {
  const result = await db.query(
    `WITH policies AS MATERIALIZED (
       SELECT * FROM warehouse_reorder_status WHERE project_id=$1 AND enabled AND warehouse_active AND material_active
     ), shortages AS (
       SELECT material_id,code,unit,jsonb_agg(jsonb_build_object(
         'warehouse_code',warehouse_code,'warehouse',warehouse,'level_revision',revision,
         'on_hand',on_hand::text,'minimum',minimum::text,'target',target::text
       ) ORDER BY warehouse_code) AS warehouses FROM policies WHERE alert GROUP BY material_id,code,unit
     ), inbound AS (
       SELECT d.material_id,bool_or(d.status='overdue') AS overdue,
         jsonb_agg(jsonb_build_object('order_id',d.order_id,'number',d.number,'supplier',d.supplier,
           'revision',d.revision,'due',d.due,'status',d.status,'outstanding',d.outstanding::text,
           'destination',d.destination) ORDER BY d.due,d.number) AS deliveries
       FROM purchase_delivery_schedule_status d JOIN shortages s ON s.material_id=d.material_id
       WHERE d.project_id=$1 AND d.outstanding>0 GROUP BY d.material_id
     ), findings AS (
       SELECT s.*,CASE WHEN i.material_id IS NULL THEN 'no_open_order'
         WHEN i.overdue THEN 'overdue_supply' ELSE 'scheduled_supply' END AS signal,
         coalesce(i.deliveries,'[]'::jsonb) AS deliveries
       FROM shortages s LEFT JOIN inbound i ON i.material_id=s.material_id
     )
     SELECT statement_timestamp() AS measured_at,(SELECT count(*)::int FROM policies) AS evaluated_policies,
       coalesce((SELECT jsonb_agg(to_jsonb(f) ORDER BY
         CASE signal WHEN 'overdue_supply' THEN 1 WHEN 'no_open_order' THEN 2 ELSE 3 END,code)
         FROM findings f),'[]'::jsonb) AS findings`,
    [project],
  );
  return {
    rule: "material-replenishment.v1",
    scope:
      "Enabled warehouse reorder policies for active materials in this project",
    limitation:
      "Purchase orders cover the project. Warehouse and work-package allocations require field confirmation. Future consumption and supplier arrival are unknown.",
    ...result.rows[0],
  };
}
