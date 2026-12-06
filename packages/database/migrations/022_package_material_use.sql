CREATE UNIQUE INDEX stock_dispatch_project_id ON stock_dispatches(project_id,id);
CREATE TABLE package_material_use (
  id uuid PRIMARY KEY, project_id uuid NOT NULL, issue_id uuid NOT NULL,
  work_date date NOT NULL, reference text NOT NULL CHECK(length(trim(reference)) BETWEEN 1 AND 140),
  installed numeric(15,3) NOT NULL CHECK(installed>=0), wasted numeric(15,3) NOT NULL CHECK(wasted>=0),
  particulars text NOT NULL CHECK(length(trim(particulars)) BETWEEN 1 AND 600),
  waste_reason text NOT NULL CHECK(length(waste_reason)<=600 AND (wasted=0 OR length(trim(waste_reason))>0)),
  actor text NOT NULL REFERENCES "user"(id), operation uuid NOT NULL, fingerprint text NOT NULL,
  posted_at timestamptz NOT NULL DEFAULT now(), CHECK(installed+wasted>0),
  UNIQUE(project_id,id), UNIQUE(project_id,actor,operation),
  FOREIGN KEY(project_id,issue_id) REFERENCES stock_dispatches(project_id,id)
);
CREATE UNIQUE INDEX material_use_reference ON package_material_use(project_id,issue_id,upper(trim(reference)));
CREATE TABLE material_use_reversals (
  id uuid PRIMARY KEY, project_id uuid NOT NULL, entry_id uuid NOT NULL UNIQUE,
  reason text NOT NULL CHECK(length(trim(reason)) BETWEEN 1 AND 600), actor text NOT NULL REFERENCES "user"(id),
  posted_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY(project_id,entry_id) REFERENCES package_material_use(project_id,id)
);
CREATE VIEW package_issue_balances AS
SELECT d.project_id,d.id issue_id,d.number,d.package_id,d.source_code,d.material_id,d.batch,d.reference,
  (d.posted_at AT TIME ZONE 'UTC')::date issued_on,d.quantity issued,
  coalesce(t.installed,0.000) installed,coalesce(t.wasted,0.000) wasted,
  d.quantity-coalesce(t.installed,0.000)-coalesce(t.wasted,0.000) remaining
FROM stock_dispatches d LEFT JOIN (
  SELECT a.project_id,a.issue_id,sum(a.installed) installed,sum(a.wasted) wasted
  FROM package_material_use a LEFT JOIN material_use_reversals r ON r.entry_id=a.id WHERE r.id IS NULL
  GROUP BY a.project_id,a.issue_id
) t ON (t.project_id,t.issue_id)=(d.project_id,d.id) WHERE d.kind='issue';
CREATE FUNCTION validate_package_use() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended(NEW.project_id::text,20));
  IF NOT EXISTS(SELECT 1 FROM package_issue_balances WHERE project_id=NEW.project_id AND issue_id=NEW.issue_id
    AND NEW.work_date BETWEEN issued_on AND (now() AT TIME ZONE 'UTC')::date AND NEW.installed+NEW.wasted<=remaining)
  THEN RAISE EXCEPTION 'Issue balance or work date unavailable' USING ERRCODE='23514'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER validate_use BEFORE INSERT ON package_material_use FOR EACH ROW EXECUTE FUNCTION validate_package_use();
CREATE TRIGGER immutable_use BEFORE UPDATE OR DELETE ON package_material_use FOR EACH ROW EXECUTE FUNCTION deny_change();
CREATE TRIGGER immutable_use_reversal BEFORE UPDATE OR DELETE ON material_use_reversals FOR EACH ROW EXECUTE FUNCTION deny_change();
