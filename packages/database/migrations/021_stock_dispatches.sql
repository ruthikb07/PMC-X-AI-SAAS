-- Each dispatch debits one warehouse lot. A transfer credits the same lot at
-- its destination in the same statement. Issuing to a package records custody.
CREATE TABLE stock_dispatches (
  id uuid PRIMARY KEY, project_id uuid NOT NULL REFERENCES projects(id),
  number integer NOT NULL CHECK(number > 0),
  kind text NOT NULL CHECK(kind IN ('issue','transfer')),
  source_code text NOT NULL, source_revision integer NOT NULL,
  destination_code text, destination_revision integer, package_id uuid,
  material_id uuid NOT NULL, batch text NOT NULL,
  quantity numeric(15,3) NOT NULL CHECK(quantity > 0),
  reference text NOT NULL CHECK(length(trim(reference)) BETWEEN 1 AND 140),
  actor text NOT NULL REFERENCES "user"(id), operation uuid NOT NULL, fingerprint text NOT NULL,
  posted_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(project_id,number), UNIQUE(project_id,actor,operation),
  FOREIGN KEY(project_id,source_code,source_revision) REFERENCES warehouse_revisions(project_id,code,revision),
  FOREIGN KEY(project_id,destination_code,destination_revision) REFERENCES warehouse_revisions(project_id,code,revision),
  FOREIGN KEY(project_id,material_id) REFERENCES materials(project_id,id),
  FOREIGN KEY(project_id,package_id) REFERENCES packages(project_id,id),
  CHECK((kind='issue' AND package_id IS NOT NULL AND destination_code IS NULL AND destination_revision IS NULL)
     OR (kind='transfer' AND package_id IS NULL AND destination_code IS NOT NULL AND destination_revision IS NOT NULL AND destination_code<>source_code))
);
CREATE INDEX dispatch_source_lot ON stock_dispatches(project_id,source_code,material_id,batch);
CREATE INDEX dispatch_destination_lot ON stock_dispatches(project_id,destination_code,material_id,batch) WHERE kind='transfer';

CREATE OR REPLACE VIEW inventory_movements AS
SELECT h.project_id,h.id source_id,'receipt'::text kind,h.number,h.warehouse_code,i.material_id,i.batch,i.accepted quantity,h.delivery_on movement_on
FROM goods_receipts h JOIN goods_receipt_lines i ON i.receipt_id=h.id WHERE i.accepted>0
UNION ALL
SELECT project_id,id,kind,number,source_code,material_id,batch,(-quantity)::numeric(15,3),(posted_at AT TIME ZONE 'UTC')::date FROM stock_dispatches
UNION ALL
SELECT project_id,id,kind,number,destination_code,material_id,batch,quantity,(posted_at AT TIME ZONE 'UTC')::date FROM stock_dispatches WHERE kind='transfer';

CREATE FUNCTION validate_stock_dispatch() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended(NEW.project_id::text,20));
  IF NOT EXISTS(SELECT 1 FROM current_warehouses WHERE project_id=NEW.project_id AND code=NEW.source_code AND revision=NEW.source_revision AND active)
    OR (NEW.kind='transfer' AND NOT EXISTS(SELECT 1 FROM current_warehouses WHERE project_id=NEW.project_id AND code=NEW.destination_code AND revision=NEW.destination_revision AND active))
  THEN RAISE EXCEPTION 'Warehouse inactive or revised' USING ERRCODE='23514'; END IF;
  IF NOT EXISTS(SELECT 1 FROM warehouse_stock WHERE project_id=NEW.project_id AND warehouse_code=NEW.source_code AND material_id=NEW.material_id AND batch=NEW.batch AND balance>=NEW.quantity)
  THEN RAISE EXCEPTION 'Insufficient stock for the selected warehouse lot' USING ERRCODE='23514'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER check_dispatch BEFORE INSERT ON stock_dispatches FOR EACH ROW EXECUTE FUNCTION validate_stock_dispatch();
CREATE TRIGGER immutable_dispatch BEFORE UPDATE OR DELETE ON stock_dispatches FOR EACH ROW EXECUTE FUNCTION deny_change();
