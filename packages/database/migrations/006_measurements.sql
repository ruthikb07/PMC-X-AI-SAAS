CREATE TABLE measurements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id uuid NOT NULL,
  report_id uuid NOT NULL,
  root_report_id uuid NOT NULL,
  boq_revision integer NOT NULL,
  item_code text NOT NULL,
  unit text NOT NULL,
  quantity numeric(15,3) NOT NULL CHECK (quantity > 0),
  particulars text NOT NULL CHECK (length(trim(particulars)) > 0),
  actor text NOT NULL REFERENCES "user"(id),
  operation uuid NOT NULL,
  fingerprint text NOT NULL,
  submitted_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY(project_id,report_id) REFERENCES reports(project_id,id),
  FOREIGN KEY(project_id,root_report_id) REFERENCES reports(project_id,id),
  FOREIGN KEY(project_id,boq_revision) REFERENCES boq_approvals(project_id,revision),
  UNIQUE(project_id,id), UNIQUE(project_id,actor,operation)
);
CREATE INDEX measurements_by_evidence ON measurements(project_id,root_report_id);
CREATE INDEX measurements_by_item ON measurements(project_id,item_code,unit);
CREATE TABLE measurement_reviews (
  project_id uuid NOT NULL,
  measurement_id uuid PRIMARY KEY,
  decision text NOT NULL CHECK (decision IN ('approved','returned')),
  reason text NOT NULL,
  reviewer text NOT NULL REFERENCES "user"(id),
  reviewed_at timestamptz NOT NULL DEFAULT now(),
  CHECK (decision='approved' OR length(trim(reason))>0),
  FOREIGN KEY(project_id,measurement_id) REFERENCES measurements(project_id,id)
);
CREATE TRIGGER protect_measurements BEFORE UPDATE OR DELETE ON measurements FOR EACH ROW EXECUTE FUNCTION deny_change();
CREATE TRIGGER protect_measurement_reviews BEFORE UPDATE OR DELETE ON measurement_reviews FOR EACH ROW EXECUTE FUNCTION deny_change();
