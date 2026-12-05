CREATE TABLE contractor_bills (
  id uuid PRIMARY KEY, project_id uuid NOT NULL, order_id uuid NOT NULL,
  reference text NOT NULL, allocation_note text NOT NULL CHECK(length(trim(allocation_note))>0),
  prior_bill_count integer NOT NULL CHECK(prior_bill_count>=0),
  previous_gross numeric(32,2) NOT NULL CHECK(previous_gross>=0),
  current_gross numeric(32,2) NOT NULL CHECK(current_gross>=0),
  cumulative_gross numeric(32,2) GENERATED ALWAYS AS (previous_gross+current_gross) STORED,
  actor text NOT NULL REFERENCES "user"(id), recorded_at timestamptz NOT NULL DEFAULT now(),
  operation uuid NOT NULL, fingerprint text NOT NULL,
  UNIQUE(project_id,id), UNIQUE(project_id,order_id,id), UNIQUE(project_id,order_id,reference), UNIQUE(project_id,actor,operation),
  FOREIGN KEY(project_id,order_id) REFERENCES work_orders(project_id,id)
);
CREATE TABLE contractor_bill_allocations (
  project_id uuid NOT NULL, order_id uuid NOT NULL, bill_id uuid NOT NULL,
  measurement_id uuid NOT NULL, code text NOT NULL, quantity numeric(15,3) NOT NULL CHECK(quantity>0),
  rate numeric(16,4) NOT NULL CHECK(rate>=0), amount numeric(32,2) NOT NULL CHECK(amount>=0),
  PRIMARY KEY(project_id,bill_id,measurement_id),
  FOREIGN KEY(project_id,order_id,bill_id) REFERENCES contractor_bills(project_id,order_id,id) DEFERRABLE INITIALLY DEFERRED,
  FOREIGN KEY(project_id,measurement_id) REFERENCES measurements(project_id,id),
  FOREIGN KEY(project_id,order_id,code) REFERENCES work_order_lines(project_id,order_id,code)
);
CREATE INDEX billed_measurements ON contractor_bill_allocations(project_id,measurement_id);
CREATE INDEX billed_order_items ON contractor_bill_allocations(project_id,order_id,code);
CREATE TABLE contractor_bill_reviews (
  project_id uuid NOT NULL, bill_id uuid NOT NULL, decision text NOT NULL CHECK(decision IN ('accepted','returned')),
  reason text NOT NULL CHECK(decision='accepted' OR length(trim(reason))>0),
  reviewer text NOT NULL REFERENCES "user"(id), reviewed_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(project_id,bill_id), FOREIGN KEY(project_id,bill_id) REFERENCES contractor_bills(project_id,id)
);
CREATE FUNCTION seal_contractor_bill() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_TABLE_NAME='contractor_bill_allocations' THEN
    IF EXISTS(SELECT 1 FROM contractor_bills WHERE id=NEW.bill_id) THEN
      RAISE EXCEPTION 'Submitted bill allocations are immutable' USING ERRCODE='23514';
    END IF;
  ELSE
    IF NOT EXISTS(SELECT 1 FROM contractor_bill_allocations WHERE project_id=NEW.project_id AND bill_id=NEW.id
      GROUP BY bill_id HAVING sum(amount)=NEW.current_gross) THEN
      RAISE EXCEPTION 'Bill must match allocated amounts' USING ERRCODE='23514';
    END IF;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER check_bill_total BEFORE INSERT ON contractor_bills FOR EACH ROW EXECUTE FUNCTION seal_contractor_bill();
CREATE TRIGGER check_bill_open BEFORE INSERT ON contractor_bill_allocations FOR EACH ROW EXECUTE FUNCTION seal_contractor_bill();
CREATE TRIGGER immutable_contractor_bills BEFORE UPDATE OR DELETE ON contractor_bills FOR EACH ROW EXECUTE FUNCTION deny_change();
CREATE TRIGGER immutable_bill_allocations BEFORE UPDATE OR DELETE ON contractor_bill_allocations FOR EACH ROW EXECUTE FUNCTION deny_change();
CREATE TRIGGER immutable_bill_reviews BEFORE UPDATE OR DELETE ON contractor_bill_reviews FOR EACH ROW EXECUTE FUNCTION deny_change();
CREATE FUNCTION independent_bill_reviewer() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF EXISTS(SELECT 1 FROM contractor_bills WHERE project_id=NEW.project_id AND id=NEW.bill_id AND actor=NEW.reviewer) THEN
    RAISE EXCEPTION 'Bill preparer cannot review the same valuation' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER check_bill_reviewer BEFORE INSERT ON contractor_bill_reviews FOR EACH ROW EXECUTE FUNCTION independent_bill_reviewer();
