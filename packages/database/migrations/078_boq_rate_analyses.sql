CREATE TABLE boq_rate_analyses (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id uuid NOT NULL,
  boq_revision integer NOT NULL,
  line_code text NOT NULL,
  revision integer NOT NULL CHECK (revision > 0),
  basis text NOT NULL CHECK (length(trim(basis)) BETWEEN 1 AND 800),
  resources jsonb NOT NULL CHECK (jsonb_typeof(resources) = 'array' AND jsonb_array_length(resources) BETWEEN 1 AND 100),
  currency text NOT NULL,
  unit text NOT NULL,
  quoted_rate numeric(16,4) NOT NULL,
  analysed_rate numeric(32,4) NOT NULL,
  actor text NOT NULL,
  operation uuid NOT NULL,
  fingerprint text NOT NULL,
  recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  FOREIGN KEY(project_id,boq_revision) REFERENCES boq_approvals(project_id,revision),
  FOREIGN KEY(project_id,actor) REFERENCES members(project_id,user_id),
  UNIQUE(project_id,boq_revision,line_code,revision),
  UNIQUE(project_id,actor,operation)
);

CREATE FUNCTION derive_boq_rate_analysis() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE latest integer; resource jsonb; priced jsonb := '[]'::jsonb;
        cost numeric; total numeric := 0;
BEGIN
  PERFORM 1 FROM members WHERE project_id=NEW.project_id AND user_id=NEW.actor
    AND role='manager' AND revoked_at IS NULL FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Project manager required' USING ERRCODE='P0403'; END IF;
  SELECT b.currency,item->>'unit',(item->>'rate')::numeric
    INTO NEW.currency,NEW.unit,NEW.quoted_rate
    FROM boq_versions b JOIN boq_approvals a USING(project_id,revision)
    CROSS JOIN LATERAL jsonb_array_elements(b.items) item
    WHERE b.project_id=NEW.project_id AND b.revision=NEW.boq_revision AND item->>'code'=NEW.line_code;
  IF NOT FOUND THEN RAISE EXCEPTION 'Select an item from an approved BOQ revision' USING ERRCODE='P0409'; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(NEW.project_id::text,78));
  SELECT max(revision) INTO latest FROM boq_rate_analyses
    WHERE project_id=NEW.project_id AND boq_revision=NEW.boq_revision AND line_code=NEW.line_code;
  IF NEW.revision<>coalesce(latest,0)+1 THEN
    RAISE EXCEPTION 'Refresh the analysis history before saving a revision' USING ERRCODE='P0409';
  END IF;
  FOR resource IN SELECT value FROM jsonb_array_elements(NEW.resources) LOOP
    IF NOT coalesce(jsonb_typeof(resource)='object' AND resource->>'kind' IN ('material','labour','equipment','other')
      AND length(trim(resource->>'name')) BETWEEN 1 AND 160 AND length(trim(resource->>'unit')) BETWEEN 1 AND 20
      AND length(trim(resource->>'source')) BETWEEN 1 AND 300
      AND resource->>'quantity' ~ '^[0-9]{1,12}([.][0-9]{1,6})?$'
      AND resource->>'rate' ~ '^[0-9]{1,12}([.][0-9]{1,4})?$',false) THEN
      RAISE EXCEPTION 'Invalid unit rate resource' USING ERRCODE='23514';
    END IF;
    IF (resource->>'quantity')::numeric<=0 THEN RAISE EXCEPTION 'Resource consumption must be positive' USING ERRCODE='23514'; END IF;
    cost := (resource->>'quantity')::numeric * (resource->>'rate')::numeric;
    priced := priced || jsonb_build_array(resource || jsonb_build_object('cost',cost::text));
    total := total + cost;
  END LOOP;
  NEW.resources := priced;
  NEW.analysed_rate := round(total,4);
  RETURN NEW;
END $$;
CREATE TRIGGER derive_rate_analysis BEFORE INSERT ON boq_rate_analyses FOR EACH ROW EXECUTE FUNCTION derive_boq_rate_analysis();
CREATE TRIGGER protect_rate_analysis BEFORE UPDATE OR DELETE ON boq_rate_analyses FOR EACH ROW EXECUTE FUNCTION deny_change();
