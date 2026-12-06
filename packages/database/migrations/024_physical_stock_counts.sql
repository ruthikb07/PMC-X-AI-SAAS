CREATE TABLE physical_stock_counts (
  id uuid PRIMARY KEY, project_id uuid NOT NULL, number integer NOT NULL CHECK(number>0),
  warehouse_code text NOT NULL, warehouse_revision integer NOT NULL, material_id uuid NOT NULL, batch text NOT NULL,
  reference text NOT NULL CHECK(length(trim(reference)) BETWEEN 1 AND 140),
  expected numeric NOT NULL CHECK(expected>=0), movement_count bigint NOT NULL CHECK(movement_count>=0),
  observed numeric(15,3) NOT NULL CHECK(observed>=0), variance numeric GENERATED ALWAYS AS (observed-expected) STORED,
  notes text NOT NULL CHECK(length(trim(notes)) BETWEEN 1 AND 600), actor text NOT NULL REFERENCES "user"(id),
  operation uuid NOT NULL, fingerprint text NOT NULL, counted_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(project_id,id), UNIQUE(project_id,number), UNIQUE(project_id,actor,operation),
  FOREIGN KEY(project_id,warehouse_code,warehouse_revision) REFERENCES warehouse_revisions(project_id,code,revision),
  FOREIGN KEY(project_id,material_id) REFERENCES materials(project_id,id)
);
CREATE UNIQUE INDEX stock_count_sheet_lot ON physical_stock_counts(project_id,warehouse_code,material_id,batch,upper(trim(reference)));
CREATE TABLE stock_count_reviews (
  count_id uuid PRIMARY KEY, project_id uuid NOT NULL, actor text NOT NULL REFERENCES "user"(id),
  decision text NOT NULL CHECK(decision IN ('approved','rejected')), reason text NOT NULL CHECK(length(trim(reason)) BETWEEN 1 AND 600),
  reviewed_at timestamptz NOT NULL DEFAULT now(), FOREIGN KEY(project_id,count_id) REFERENCES physical_stock_counts(project_id,id)
);
ALTER VIEW inventory_movements RENAME TO inventory_operational_movements;
CREATE VIEW inventory_movements AS
SELECT * FROM inventory_operational_movements UNION ALL
SELECT c.project_id,c.id,'count_adjustment',c.number,c.warehouse_code,c.material_id,c.batch,c.variance,(r.reviewed_at AT TIME ZONE 'UTC')::date
FROM physical_stock_counts c JOIN stock_count_reviews r ON r.count_id=c.id WHERE r.decision='approved' AND c.variance<>0;
CREATE OR REPLACE VIEW warehouse_stock AS
SELECT project_id,warehouse_code,material_id,batch,sum(quantity) balance FROM inventory_movements GROUP BY project_id,warehouse_code,material_id,batch;
CREATE VIEW stock_count_lots AS SELECT project_id,warehouse_code,material_id,batch,sum(quantity) balance,count(*) movements
FROM inventory_movements GROUP BY project_id,warehouse_code,material_id,batch;
CREATE FUNCTION require_current_count(p physical_stock_counts) RETURNS void LANGUAGE plpgsql AS $$
DECLARE balance numeric; movements bigint;
BEGIN
  IF NOT EXISTS(SELECT 1 FROM current_warehouses WHERE project_id=p.project_id AND code=p.warehouse_code AND active AND revision=p.warehouse_revision)
  THEN RAISE EXCEPTION 'Warehouse inactive or revised' USING ERRCODE='23514'; END IF;
  SELECT COALESCE(sum(quantity),0.000),count(*) INTO balance,movements FROM inventory_movements
    WHERE project_id=p.project_id AND warehouse_code=p.warehouse_code AND material_id=p.material_id AND batch=p.batch;
  IF balance<>p.expected OR movements<>p.movement_count THEN RAISE EXCEPTION 'Count snapshot is stale' USING ERRCODE='23514'; END IF;
END $$;
CREATE FUNCTION validate_physical_stock_count() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE counted physical_stock_counts;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended(NEW.project_id::text,20));
  IF TG_TABLE_NAME='physical_stock_counts' THEN
    PERFORM require_current_count(NEW);
  ELSE
    SELECT * INTO STRICT counted FROM physical_stock_counts WHERE project_id=NEW.project_id AND id=NEW.count_id;
    IF counted.actor=NEW.actor OR NOT EXISTS(SELECT 1 FROM members WHERE project_id=NEW.project_id AND user_id=NEW.actor AND role='manager' AND revoked_at IS NULL)
      THEN RAISE EXCEPTION 'Independent project manager required' USING ERRCODE='23514'; END IF;
    IF NEW.decision='approved' THEN PERFORM require_current_count(counted); END IF;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER snapshot_stock_count BEFORE INSERT ON physical_stock_counts FOR EACH ROW EXECUTE FUNCTION validate_physical_stock_count();
CREATE TRIGGER check_stock_count_review BEFORE INSERT ON stock_count_reviews FOR EACH ROW EXECUTE FUNCTION validate_physical_stock_count();
CREATE TRIGGER immutable_counts BEFORE UPDATE OR DELETE ON physical_stock_counts FOR EACH ROW EXECUTE FUNCTION deny_change();
CREATE TRIGGER immutable_count_reviews BEFORE UPDATE OR DELETE ON stock_count_reviews FOR EACH ROW EXECUTE FUNCTION deny_change();
