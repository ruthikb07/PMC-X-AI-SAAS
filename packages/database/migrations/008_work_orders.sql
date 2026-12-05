CREATE TABLE work_orders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id uuid NOT NULL REFERENCES projects,
  reference text NOT NULL,
  contractor_id uuid NOT NULL,
  contractor_revision integer NOT NULL,
  package_id uuid NOT NULL,
  boq_revision integer NOT NULL,
  scope text NOT NULL CHECK(length(trim(scope))>0),
  line_count integer NOT NULL CHECK(line_count BETWEEN 1 AND 500),
  actor text NOT NULL REFERENCES "user"(id),
  operation uuid NOT NULL,
  fingerprint text NOT NULL,
  recorded_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(project_id,id), UNIQUE(project_id,reference), UNIQUE(project_id,actor,operation),
  FOREIGN KEY(project_id,contractor_id,contractor_revision) REFERENCES contractor_revisions(project_id,contractor_id,revision),
  FOREIGN KEY(project_id,package_id) REFERENCES packages(project_id,id),
  FOREIGN KEY(project_id,boq_revision) REFERENCES boq_approvals(project_id,revision)
);
CREATE TABLE work_order_lines (
  project_id uuid NOT NULL,
  order_id uuid NOT NULL,
  code text NOT NULL,
  description text NOT NULL,
  unit text NOT NULL,
  quantity numeric(15,3) NOT NULL CHECK(quantity>0),
  rate numeric(16,4) NOT NULL CHECK(rate>=0),
  amount numeric(32,2) GENERATED ALWAYS AS (round(quantity*rate,2)) STORED,
  PRIMARY KEY(project_id,order_id,code),
  FOREIGN KEY(project_id,order_id) REFERENCES work_orders(project_id,id)
);
CREATE INDEX work_order_line_allocations ON work_order_lines(project_id,code,unit);
-- Each draft must have exactly its declared lines at commit. New rows cannot
-- be appended after the draft transaction, including after a manager issues it.
CREATE FUNCTION check_order_line_count() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE order_key uuid;
BEGIN
  IF TG_TABLE_NAME='work_orders' THEN order_key := NEW.id;
  ELSE order_key := NEW.order_id;
  END IF;
  IF EXISTS(SELECT 1 FROM work_orders o WHERE o.id=order_key AND
      o.line_count<>(SELECT count(*) FROM work_order_lines l WHERE l.project_id=o.project_id AND l.order_id=o.id)) THEN
    RAISE EXCEPTION 'Work order line count must match the recorded draft' USING ERRCODE='23514';
  END IF;
  RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER complete_work_order AFTER INSERT ON work_orders
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION check_order_line_count();
CREATE CONSTRAINT TRIGGER frozen_work_order_lines AFTER INSERT ON work_order_lines
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION check_order_line_count();
CREATE TABLE work_order_decisions (
  project_id uuid NOT NULL,
  order_id uuid NOT NULL,
  decision text NOT NULL CHECK(decision IN ('issued','withdrawn')),
  reason text NOT NULL CHECK(decision='issued' OR length(trim(reason))>0),
  actor text NOT NULL REFERENCES "user"(id),
  decided_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(project_id,order_id),
  FOREIGN KEY(project_id,order_id) REFERENCES work_orders(project_id,id)
);
CREATE TRIGGER protect_work_orders BEFORE UPDATE OR DELETE ON work_orders FOR EACH ROW EXECUTE FUNCTION deny_change();
CREATE TRIGGER protect_work_order_lines BEFORE UPDATE OR DELETE ON work_order_lines FOR EACH ROW EXECUTE FUNCTION deny_change();
CREATE TRIGGER protect_work_order_decisions BEFORE UPDATE OR DELETE ON work_order_decisions FOR EACH ROW EXECUTE FUNCTION deny_change();
