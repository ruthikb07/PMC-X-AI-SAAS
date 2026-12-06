CREATE TABLE delivery_schedules (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),project_id uuid NOT NULL,order_id uuid NOT NULL,material_id uuid NOT NULL,
 revision int NOT NULL CHECK(revision>0),tranches jsonb NOT NULL CHECK(jsonb_typeof(tranches)='array'),
 reason text NOT NULL CHECK(length(trim(reason)) BETWEEN 1 AND 600),actor text NOT NULL REFERENCES "user"(id),
 operation uuid NOT NULL,fingerprint text NOT NULL,recorded_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(project_id,order_id,material_id,revision),UNIQUE(project_id,actor,operation),
 FOREIGN KEY(project_id,order_id) REFERENCES purchase_orders(project_id,id),
 FOREIGN KEY(project_id,material_id) REFERENCES materials(project_id,id)
);
CREATE FUNCTION check_delivery_schedule() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE line purchase_delivery_lines%ROWTYPE; prev int;
BEGIN
 PERFORM pg_advisory_xact_lock(hashtextextended(NEW.project_id::text,29));
 SELECT * INTO line FROM purchase_delivery_lines WHERE project_id=NEW.project_id AND order_id=NEW.order_id AND material_id=NEW.material_id;
 IF NOT FOUND OR jsonb_array_length(NEW.tranches) NOT BETWEEN 1 AND 120 THEN
  RAISE EXCEPTION 'Schedule requires an issued order line and dated deliveries' USING ERRCODE='23514';
 END IF;
 SELECT max(revision) INTO prev FROM delivery_schedules WHERE project_id=NEW.project_id AND order_id=NEW.order_id AND material_id=NEW.material_id;
 IF NEW.revision<>coalesce(prev,0)+1 THEN RAISE EXCEPTION 'Delivery schedule revision changed' USING ERRCODE='23505'; END IF;
 IF EXISTS(SELECT 1 FROM jsonb_to_recordset(NEW.tranches) s(due text,quantity text) WHERE due IS NULL OR due !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
    OR due::date<line.issued_on OR quantity IS NULL OR quantity !~ '^[0-9]{1,12}([.][0-9]{1,3})?$' OR quantity::numeric<=0)
  OR (SELECT count(DISTINCT due)<>count(*) OR sum(quantity)<>line.ordered FROM jsonb_to_recordset(NEW.tranches) s(due date,quantity numeric))
 THEN RAISE EXCEPTION 'Delivery dates must be distinct and quantities must cover the issued line' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER validate_delivery_schedule BEFORE INSERT ON delivery_schedules FOR EACH ROW EXECUTE FUNCTION check_delivery_schedule();
CREATE TRIGGER immutable_delivery_schedule BEFORE UPDATE OR DELETE ON delivery_schedules FOR EACH ROW EXECUTE FUNCTION deny_change();

CREATE VIEW purchase_delivery_schedule_status AS
WITH planned AS (
 SELECT q.project_id,q.order_id,q.number,q.supplier,q.destination,q.material_id,q.code,q.unit,q.delivery_on original_due,q.accepted,coalesce(s.revision,0) revision,
        t.due,t.quantity,sum(t.quantity) OVER(PARTITION BY q.order_id,q.material_id ORDER BY t.due ROWS UNBOUNDED PRECEDING)-t.quantity earlier_planned
 FROM purchase_delivery_lines q LEFT JOIN LATERAL (SELECT revision,tranches FROM delivery_schedules
  WHERE project_id=q.project_id AND order_id=q.order_id AND material_id=q.material_id ORDER BY revision DESC LIMIT 1) s ON true
 CROSS JOIN LATERAL jsonb_to_recordset(coalesce(s.tranches,jsonb_build_array(jsonb_build_object('due',q.delivery_on,'quantity',q.ordered)))) t(due date,quantity numeric(15,3))
), compared AS (
 SELECT p.*,least(p.quantity,greatest(0.000,p.accepted-p.earlier_planned)) fulfilled,
 least(p.quantity,greatest(0.000,coalesce(on_date.accepted,0.000)-p.earlier_planned)) accepted_by_due
 FROM planned p LEFT JOIN LATERAL (SELECT sum(l.accepted) accepted FROM goods_receipts h JOIN goods_receipt_lines l ON l.receipt_id=h.id
    WHERE h.order_id=p.order_id AND l.material_id=p.material_id AND h.delivery_on<=p.due) on_date ON true
)
SELECT project_id,order_id,number,supplier,destination,material_id,code,unit,original_due,revision,due,quantity,fulfilled,accepted_by_due,
  fulfilled-accepted_by_due late_accepted,quantity-fulfilled outstanding,
  CASE WHEN fulfilled=quantity THEN 'fulfilled' WHEN due<(now() AT TIME ZONE 'UTC')::date THEN 'overdue'
    WHEN due=(now() AT TIME ZONE 'UTC')::date THEN 'due today' ELSE 'upcoming' END status
FROM compared;
CREATE INDEX receipt_delivery_date ON goods_receipts(order_id,delivery_on);
