CREATE TABLE warehouse_reorder_levels (
  id uuid PRIMARY KEY, project_id uuid NOT NULL, warehouse_code text NOT NULL, warehouse_revision integer NOT NULL,
  material_id uuid NOT NULL, revision integer NOT NULL CHECK(revision>0),
  minimum numeric(15,3) NOT NULL CHECK(minimum>=0), target numeric(15,3) NOT NULL CHECK(target>minimum),
  enabled boolean NOT NULL, reason text NOT NULL CHECK(length(trim(reason)) BETWEEN 1 AND 600),
  actor text NOT NULL REFERENCES "user"(id), operation uuid NOT NULL, fingerprint text NOT NULL,
  recorded_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(project_id,actor,operation), UNIQUE(project_id,warehouse_code,material_id,revision),
  FOREIGN KEY(project_id,warehouse_code,warehouse_revision) REFERENCES warehouse_revisions(project_id,code,revision),
  FOREIGN KEY(project_id,material_id) REFERENCES materials(project_id,id)
);
CREATE TRIGGER immutable_reorder_levels BEFORE UPDATE OR DELETE ON warehouse_reorder_levels FOR EACH ROW EXECUTE FUNCTION deny_change();
CREATE VIEW warehouse_reorder_status AS
WITH latest AS (
  SELECT DISTINCT ON(project_id,warehouse_code,material_id) * FROM warehouse_reorder_levels
  ORDER BY project_id,warehouse_code,material_id,revision DESC
), balances AS (
  SELECT project_id,warehouse_code,material_id,sum(balance) on_hand FROM warehouse_stock
  GROUP BY project_id,warehouse_code,material_id
)
SELECT l.project_id,l.warehouse_code,w.name warehouse,l.material_id,m.code,m.unit,l.revision,l.minimum,l.target,l.enabled,
  w.active warehouse_active,m.active material_active,coalesce(b.on_hand,0.000) on_hand,
  l.enabled AND w.active AND m.active AND coalesce(b.on_hand,0.000)<=l.minimum alert,
  CASE WHEN l.enabled AND w.active AND m.active AND coalesce(b.on_hand,0.000)<=l.minimum THEN l.target-coalesce(b.on_hand,0.000) ELSE 0.000 END suggested
FROM latest l JOIN current_warehouses w ON (w.project_id,w.code)=(l.project_id,l.warehouse_code)
JOIN current_project_materials m ON (m.project_id,m.id)=(l.project_id,l.material_id)
LEFT JOIN balances b ON (b.project_id,b.warehouse_code,b.material_id)=(l.project_id,l.warehouse_code,l.material_id);
