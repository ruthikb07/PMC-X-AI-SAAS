CREATE TABLE package_material_returns (
  id uuid PRIMARY KEY, project_id uuid NOT NULL, number integer NOT NULL CHECK(number>0),
  issue_id uuid NOT NULL, warehouse_code text NOT NULL, warehouse_revision integer NOT NULL,
  quantity numeric(15,3) NOT NULL CHECK(quantity>0), reference text NOT NULL CHECK(length(trim(reference)) BETWEEN 1 AND 140),
  reason text NOT NULL CHECK(length(trim(reason)) BETWEEN 1 AND 600), actor text NOT NULL REFERENCES "user"(id),
  operation uuid NOT NULL, fingerprint text NOT NULL, posted_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(project_id,number), UNIQUE(project_id,actor,operation),
  FOREIGN KEY(project_id,issue_id) REFERENCES stock_dispatches(project_id,id),
  FOREIGN KEY(project_id,warehouse_code,warehouse_revision) REFERENCES warehouse_revisions(project_id,code,revision)
);
CREATE UNIQUE INDEX package_return_reference ON package_material_returns(project_id,issue_id,upper(trim(reference)));

ALTER VIEW package_issue_balances RENAME TO package_issue_use_totals;
CREATE VIEW package_issue_balances AS
SELECT u.project_id,u.issue_id,u.number,u.package_id,u.source_code,u.material_id,u.batch,u.reference,
  u.issued_on,u.issued,u.installed,u.wasted,u.remaining-coalesce(r.returned,0.000) remaining,coalesce(r.returned,0.000) returned
FROM package_issue_use_totals u LEFT JOIN (
  SELECT project_id,issue_id,sum(quantity) returned FROM package_material_returns GROUP BY project_id,issue_id
) r ON (r.project_id,r.issue_id)=(u.project_id,u.issue_id);

CREATE OR REPLACE VIEW inventory_movements AS
SELECT h.project_id,h.id source_id,'receipt'::text kind,h.number,h.warehouse_code,i.material_id,i.batch,i.accepted quantity,h.delivery_on movement_on
FROM goods_receipts h JOIN goods_receipt_lines i ON i.receipt_id=h.id WHERE i.accepted>0
UNION ALL
SELECT project_id,id,kind,number,source_code,material_id,batch,(-quantity)::numeric(15,3),(posted_at AT TIME ZONE 'UTC')::date FROM stock_dispatches
UNION ALL
SELECT project_id,id,kind,number,destination_code,material_id,batch,quantity,(posted_at AT TIME ZONE 'UTC')::date FROM stock_dispatches WHERE kind='transfer'
UNION ALL
SELECT r.project_id,r.id,'return',r.number,r.warehouse_code,d.material_id,d.batch,r.quantity,(r.posted_at AT TIME ZONE 'UTC')::date
FROM package_material_returns r JOIN stock_dispatches d ON (d.project_id,d.id)=(r.project_id,r.issue_id);

CREATE FUNCTION validate_package_return() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended(NEW.project_id::text,20));
  IF NOT EXISTS(SELECT 1 FROM package_issue_balances WHERE project_id=NEW.project_id AND issue_id=NEW.issue_id AND remaining>=NEW.quantity)
     OR NOT EXISTS(SELECT 1 FROM current_warehouses WHERE project_id=NEW.project_id AND code=NEW.warehouse_code AND revision=NEW.warehouse_revision AND active)
  THEN RAISE EXCEPTION 'Insufficient issued balance or unavailable receiving warehouse' USING ERRCODE='23514'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER check_package_return BEFORE INSERT ON package_material_returns FOR EACH ROW EXECUTE FUNCTION validate_package_return();
CREATE TRIGGER immutable_package_return BEFORE UPDATE OR DELETE ON package_material_returns FOR EACH ROW EXECUTE FUNCTION deny_change();
