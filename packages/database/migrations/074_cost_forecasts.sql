CREATE TABLE cost_forecasts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id uuid NOT NULL REFERENCES projects,
  currency text NOT NULL CHECK(currency IN ('AED','EUR','GBP','INR','USD')),
  revision integer NOT NULL CHECK(revision>0),
  actor text NOT NULL, operation uuid NOT NULL, fingerprint text NOT NULL,
  basis_key text NOT NULL, snapshot jsonb NOT NULL CHECK(jsonb_typeof(snapshot)='object'),
  assumptions text NOT NULL CHECK(length(trim(assumptions)) BETWEEN 1 AND 1600),
  document_id uuid NOT NULL, document_revision integer NOT NULL,
  submitted_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE(project_id,currency,revision), UNIQUE(project_id,id), UNIQUE(project_id,actor,operation),
  FOREIGN KEY(project_id,actor) REFERENCES members(project_id,user_id),
  FOREIGN KEY(project_id,document_id) REFERENCES documents(project_id,id),
  FOREIGN KEY(document_id,document_revision) REFERENCES document_revisions(document_id,revision)
);
CREATE TABLE cost_forecast_reviews (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id uuid NOT NULL, forecast_id uuid NOT NULL UNIQUE,
  decision text NOT NULL CHECK(decision IN ('approved','returned')),
  reason text NOT NULL CHECK(length(trim(reason)) BETWEEN 1 AND 1600),
  actor text NOT NULL, operation uuid NOT NULL, fingerprint text NOT NULL,
  reviewed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  FOREIGN KEY(project_id,actor) REFERENCES members(project_id,user_id),
  FOREIGN KEY(project_id,forecast_id) REFERENCES cost_forecasts(project_id,id),
  UNIQUE(project_id,actor,operation)
);
CREATE FUNCTION validate_forecast_review() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE proposal cost_forecasts%ROWTYPE;
BEGIN
  SELECT * INTO STRICT proposal FROM cost_forecasts WHERE project_id=NEW.project_id AND id=NEW.forecast_id;
  IF proposal.actor=NEW.actor THEN RAISE EXCEPTION 'Independent review required' USING ERRCODE='P0403'; END IF;
  IF NEW.decision='approved' AND proposal.snapshot->>'eac' IS NULL THEN
    RAISE EXCEPTION 'Each code needs a remaining cost estimate before approval' USING ERRCODE='P0409';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER validate_forecast_decision BEFORE INSERT ON cost_forecast_reviews FOR EACH ROW EXECUTE FUNCTION validate_forecast_review();
CREATE TRIGGER immutable_cost_forecasts BEFORE UPDATE OR DELETE ON cost_forecasts FOR EACH ROW EXECUTE FUNCTION deny_change();
CREATE TRIGGER immutable_cost_forecast_reviews BEFORE UPDATE OR DELETE ON cost_forecast_reviews FOR EACH ROW EXECUTE FUNCTION deny_change();
