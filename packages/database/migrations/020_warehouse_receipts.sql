CREATE TABLE warehouse_revisions (
  project_id uuid NOT NULL REFERENCES projects(id), code text NOT NULL CHECK(code ~ '^[A-Z0-9][A-Z0-9._-]{0,39}$'),
  revision int NOT NULL CHECK(revision>0),name text NOT NULL CHECK(length(trim(name))>0),location text NOT NULL CHECK(length(trim(location))>0),active boolean NOT NULL,
  actor text NOT NULL REFERENCES "user"(id),operation uuid NOT NULL,fingerprint text NOT NULL,recorded_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(project_id,code,revision),UNIQUE(project_id,actor,operation)
);
CREATE VIEW current_warehouses AS SELECT DISTINCT ON(project_id,code) project_id,code,revision,name,location,active FROM warehouse_revisions ORDER BY project_id,code,revision DESC;
CREATE TABLE goods_receipts (
  id uuid PRIMARY KEY,project_id uuid NOT NULL,number int NOT NULL CHECK(number>0),order_id uuid NOT NULL,reference text NOT NULL CHECK(length(trim(reference))>0),
  warehouse_code text NOT NULL,warehouse_revision int NOT NULL,delivery_on date NOT NULL,
  actor text NOT NULL REFERENCES "user"(id),operation uuid NOT NULL,fingerprint text NOT NULL,recorded_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(project_id,id),UNIQUE(project_id,number),UNIQUE(project_id,actor,operation),
  FOREIGN KEY(project_id,warehouse_code,warehouse_revision) REFERENCES warehouse_revisions(project_id,code,revision),
  FOREIGN KEY(project_id,order_id) REFERENCES purchase_orders(project_id,id)
);
CREATE UNIQUE INDEX receipt_delivery_reference ON goods_receipts(project_id,order_id,upper(trim(reference)));
CREATE TABLE goods_receipt_lines (
  project_id uuid NOT NULL,receipt_id uuid NOT NULL,material_id uuid NOT NULL,batch text NOT NULL,
  accepted numeric(15,3) NOT NULL CHECK(accepted>=0),rejected numeric(15,3) NOT NULL CHECK(rejected>=0),
  reason text NOT NULL,CHECK(accepted+rejected>0),CHECK(rejected=0 OR length(trim(reason))>0),
  PRIMARY KEY(project_id,receipt_id,material_id,batch),
  FOREIGN KEY(project_id,receipt_id) REFERENCES goods_receipts(project_id,id) DEFERRABLE INITIALLY DEFERRED,
  FOREIGN KEY(project_id,material_id) REFERENCES materials(project_id,id)
);
CREATE INDEX goods_receipts_project_order ON goods_receipts(project_id,order_id);
CREATE VIEW purchase_delivery_lines AS
SELECT p.project_id,p.id order_id,p.number,o.supplier_id,s.name supplier,p.destination,p.delivery_on,
  (d.reviewed_at AT TIME ZONE 'UTC')::date issued_on,l.material_id,m.code,m.unit,r.name,r.specification,r.revision,l.quantity ordered,
  coalesce(received.accepted,0.000) accepted,coalesce(received.rejected,0.000) rejected,l.quantity-coalesce(received.accepted,0.000) remaining
FROM purchase_orders p JOIN purchase_order_decisions d ON d.order_id=p.id AND d.decision='issued'
JOIN supplier_offers o ON o.id=p.offer_id JOIN quotation_requests e ON e.id=o.enquiry_id
JOIN quotation_recipients c ON (c.enquiry_id,c.supplier_id)=(e.id,o.supplier_id)
JOIN supplier_revisions s ON (s.project_id,s.supplier_id,s.revision)=(c.project_id,c.supplier_id,c.supplier_revision)
JOIN supplier_offer_lines l ON l.offer_id=o.id JOIN materials m ON m.id=l.material_id
JOIN requisition_lines q ON (q.requisition_id,q.material_id)=(e.requisition_id,l.material_id)
JOIN material_revisions r ON (r.project_id,r.material_id,r.revision)=(q.project_id,q.material_id,q.material_revision)
LEFT JOIN (SELECT h.order_id,i.material_id,sum(i.accepted) accepted,sum(i.rejected) rejected FROM goods_receipts h JOIN goods_receipt_lines i ON i.receipt_id=h.id GROUP BY h.order_id,i.material_id) received ON (received.order_id,received.material_id)=(p.id,l.material_id);
CREATE FUNCTION seal_goods_receipt() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_TABLE_NAME='goods_receipt_lines' THEN
  IF EXISTS(SELECT 1 FROM goods_receipts WHERE id=NEW.receipt_id) THEN RAISE EXCEPTION 'Posted receipt lines are sealed' USING ERRCODE='23514'; END IF;
 ELSE
  PERFORM pg_advisory_xact_lock(hashtextextended(NEW.project_id::text,20));
  IF NOT EXISTS(SELECT 1 FROM current_warehouses WHERE project_id=NEW.project_id AND code=NEW.warehouse_code AND revision=NEW.warehouse_revision AND active)
    OR NOT EXISTS(SELECT 1 FROM goods_receipt_lines WHERE receipt_id=NEW.id AND project_id=NEW.project_id)
    OR EXISTS(SELECT 1 FROM (SELECT material_id,sum(accepted+rejected) delivered FROM goods_receipt_lines WHERE receipt_id=NEW.id GROUP BY material_id) l
     LEFT JOIN purchase_delivery_lines q ON q.project_id=NEW.project_id AND q.order_id=NEW.order_id AND q.material_id=l.material_id
     WHERE q.material_id IS NULL OR l.delivered>q.remaining OR NEW.delivery_on NOT BETWEEN q.issued_on AND (now() AT TIME ZONE 'UTC')::date)
    THEN RAISE EXCEPTION 'Receipt exceeds outstanding issued quantities or uses an unavailable warehouse or date' USING ERRCODE='23514';
  END IF;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER check_receipt BEFORE INSERT ON goods_receipts FOR EACH ROW EXECUTE FUNCTION seal_goods_receipt();
CREATE TRIGGER seal_receipt_lines BEFORE INSERT ON goods_receipt_lines FOR EACH ROW EXECUTE FUNCTION seal_goods_receipt();
CREATE TRIGGER immutable_warehouses BEFORE UPDATE OR DELETE ON warehouse_revisions FOR EACH ROW EXECUTE FUNCTION deny_change();
CREATE TRIGGER immutable_goods_receipts BEFORE UPDATE OR DELETE ON goods_receipts FOR EACH ROW EXECUTE FUNCTION deny_change();
CREATE TRIGGER immutable_receipt_lines BEFORE UPDATE OR DELETE ON goods_receipt_lines FOR EACH ROW EXECUTE FUNCTION deny_change();
CREATE VIEW inventory_movements AS
SELECT h.project_id,h.id source_id,'receipt'::text kind,h.number,h.warehouse_code,i.material_id,i.batch,i.accepted quantity,h.delivery_on movement_on
FROM goods_receipts h JOIN goods_receipt_lines i ON i.receipt_id=h.id WHERE i.accepted>0;
CREATE VIEW warehouse_stock AS SELECT project_id,warehouse_code,material_id,batch,sum(quantity) balance FROM inventory_movements GROUP BY project_id,warehouse_code,material_id,batch;
