CREATE TABLE project_estimates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id uuid NOT NULL REFERENCES projects(id),
  revision integer NOT NULL CHECK(revision > 0),
  boq_revision integer NOT NULL,
  currency text NOT NULL CHECK(currency IN ('AED','EUR','GBP','INR','USD')),
  title text NOT NULL CHECK(length(trim(title)) BETWEEN 1 AND 200),
  basis text NOT NULL CHECK(length(trim(basis)) BETWEEN 1 AND 1600),
  indirect_percent numeric(6,3) NOT NULL CHECK(indirect_percent BETWEEN 0 AND 100),
  contingency_percent numeric(6,3) NOT NULL CHECK(contingency_percent BETWEEN 0 AND 100),
  lines jsonb NOT NULL CHECK(jsonb_typeof(lines) = 'array' AND jsonb_array_length(lines) BETWEEN 1 AND 5000),
  direct_total numeric(32,2) NOT NULL CHECK(direct_total >= 0),
  indirect_amount numeric(32,2) NOT NULL CHECK(indirect_amount >= 0),
  contingency_amount numeric(32,2) NOT NULL CHECK(contingency_amount >= 0),
  grand_total numeric(32,2) NOT NULL CHECK(grand_total >= 0),
  document_id uuid NOT NULL,
  document_revision integer NOT NULL,
  actor text NOT NULL,
  operation uuid NOT NULL,
  fingerprint text NOT NULL,
  submitted_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE(project_id,id),
  UNIQUE(project_id,revision),
  UNIQUE(project_id,actor,operation),
  FOREIGN KEY(project_id,boq_revision) REFERENCES boq_approvals(project_id,revision),
  FOREIGN KEY(project_id,document_id) REFERENCES documents(project_id,id),
  FOREIGN KEY(document_id,document_revision) REFERENCES document_revisions(document_id,revision),
  FOREIGN KEY(project_id,actor) REFERENCES members(project_id,user_id)
);

CREATE TABLE project_estimate_reviews (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id uuid NOT NULL,
  estimate_id uuid NOT NULL UNIQUE,
  decision text NOT NULL CHECK(decision IN ('approved','returned')),
  reason text NOT NULL CHECK(length(trim(reason)) BETWEEN 1 AND 1600),
  actor text NOT NULL,
  operation uuid NOT NULL,
  fingerprint text NOT NULL,
  reviewed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE(project_id,id),
  UNIQUE(project_id,actor,operation),
  FOREIGN KEY(project_id,estimate_id) REFERENCES project_estimates(project_id,id),
  FOREIGN KEY(project_id,actor) REFERENCES members(project_id,user_id)
);

CREATE VIEW project_estimate_register AS
  SELECT e.*,
    coalesce(r.decision, 'submitted') AS status,
    r.actor AS reviewer,
    r.reason AS review_reason,
    r.reviewed_at
  FROM project_estimates e
  LEFT JOIN project_estimate_reviews r ON (r.project_id,r.estimate_id) = (e.project_id,e.id);

CREATE FUNCTION validate_project_estimate_write() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  prior project_estimates%ROWTYPE;
  boq_row boq_versions%ROWTYPE;
  doc_rev integer;
  line jsonb;
  line_sum numeric(32,2) := 0;
  calc_amount numeric(32,2);
  calc_indirect numeric(32,2);
  calc_contingency numeric(32,2);
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended(NEW.project_id::text,71));
  PERFORM pg_advisory_xact_lock(hashtextextended(NEW.project_id::text,81));
  PERFORM 1 FROM members WHERE project_id = NEW.project_id AND user_id = NEW.actor AND role = 'manager' AND revoked_at IS NULL FOR SHARE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Project manager required' USING ERRCODE = 'P0403';
  END IF;

  IF TG_TABLE_NAME = 'project_estimates' THEN
    SELECT * INTO prior FROM project_estimates WHERE project_id = NEW.project_id ORDER BY revision DESC LIMIT 1;
    IF NEW.revision <> coalesce(prior.revision,0) + 1
      OR (prior.id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM project_estimate_reviews r WHERE r.project_id = NEW.project_id AND r.estimate_id = prior.id)) THEN
      RAISE EXCEPTION 'Refresh or review the pending project estimate first' USING ERRCODE = 'P0409';
    END IF;
    SELECT v.* INTO boq_row FROM boq_versions v JOIN boq_approvals a ON (a.project_id,a.revision) = (v.project_id,v.revision)
      WHERE v.project_id = NEW.project_id AND v.revision = NEW.boq_revision;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Select an approved BOQ baseline revision' USING ERRCODE = 'P0409';
    END IF;
    IF NEW.currency <> boq_row.currency THEN
      RAISE EXCEPTION 'Estimate currency must match the selected BOQ currency' USING ERRCODE = 'P0409';
    END IF;
    PERFORM 1 FROM documents WHERE project_id = NEW.project_id AND id = NEW.document_id FOR SHARE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Supporting estimate basis document unavailable' USING ERRCODE = 'P0409';
    END IF;
    SELECT max(revision) INTO doc_rev FROM document_revisions WHERE project_id = NEW.project_id AND document_id = NEW.document_id;
    IF doc_rev IS DISTINCT FROM NEW.document_revision THEN
      RAISE EXCEPTION 'Select the current issued revision of the supporting basis document' USING ERRCODE = 'P0409';
    END IF;
    IF (SELECT count(DISTINCT l->>'code') FROM jsonb_array_elements(NEW.lines) l) <> jsonb_array_length(NEW.lines) THEN
      RAISE EXCEPTION 'Each estimate item code may appear once per revision' USING ERRCODE = '23514';
    END IF;
    FOR line IN SELECT l FROM jsonb_array_elements(NEW.lines) l LOOP
      IF jsonb_typeof(line) IS DISTINCT FROM 'object'
        OR jsonb_typeof(line->'code') IS DISTINCT FROM 'string'
        OR jsonb_typeof(line->'description') IS DISTINCT FROM 'string'
        OR jsonb_typeof(line->'unit') IS DISTINCT FROM 'string'
        OR jsonb_typeof(line->'quantity') IS DISTINCT FROM 'string'
        OR jsonb_typeof(line->'rate') IS DISTINCT FROM 'string'
        OR jsonb_typeof(line->'amount') IS DISTINCT FROM 'string'
        OR (line->>'quantity') !~ '^[0-9]{1,12}([.][0-9]{1,3})?$'
        OR (line->>'rate') !~ '^[0-9]{1,12}([.][0-9]{1,4})?$'
        OR (line->>'amount') !~ '^[0-9]{1,30}([.][0-9]{1,2})?$'
        OR (line->>'quantity')::numeric <= 0 THEN
        RAISE EXCEPTION 'Invalid estimate line format' USING ERRCODE = '23514';
      END IF;
      calc_amount := round((line->>'quantity')::numeric * (line->>'rate')::numeric, 2);
      IF (line->>'amount')::numeric(32,2) <> calc_amount THEN
        RAISE EXCEPTION 'Estimate line amount does not match quantity times rate' USING ERRCODE = 'P0409';
      END IF;
      IF line->>'costCode' IS NOT NULL THEN
        IF jsonb_typeof(line->'costCodeRevision') IS DISTINCT FROM 'number' THEN
          RAISE EXCEPTION 'Select a specific cost-code revision' USING ERRCODE = '23514';
        END IF;
        PERFORM 1 FROM cost_code_revisions c
          WHERE c.project_id = NEW.project_id AND c.code = line->>'costCode' AND c.revision = (line->>'costCodeRevision')::integer
            AND c.active AND NOT EXISTS (SELECT 1 FROM cost_code_revisions n WHERE n.project_id = c.project_id AND n.code = c.code AND n.revision > c.revision);
        IF NOT FOUND THEN
          RAISE EXCEPTION 'Select the current active cost-code revision' USING ERRCODE = 'P0409';
        END IF;
      END IF;
      IF line->>'rateAnalysisRevision' IS NOT NULL THEN
        IF jsonb_typeof(line->'rateAnalysisRevision') IS DISTINCT FROM 'number' THEN
          RAISE EXCEPTION 'Select a valid rate-analysis revision' USING ERRCODE = '23514';
        END IF;
        PERFORM 1 FROM boq_rate_analyses ra
          WHERE ra.project_id = NEW.project_id AND ra.boq_revision = NEW.boq_revision AND ra.line_code = line->>'code'
            AND ra.revision = (line->>'rateAnalysisRevision')::integer;
        IF NOT FOUND THEN
          RAISE EXCEPTION 'Referenced BOQ rate analysis revision unavailable' USING ERRCODE = 'P0409';
        END IF;
      END IF;
      line_sum := line_sum + calc_amount;
    END LOOP;
    calc_indirect := round(line_sum * NEW.indirect_percent / 100, 2);
    calc_contingency := round((line_sum + calc_indirect) * NEW.contingency_percent / 100, 2);
    NEW.direct_total := line_sum;
    NEW.indirect_amount := calc_indirect;
    NEW.contingency_amount := calc_contingency;
    NEW.grand_total := line_sum + calc_indirect + calc_contingency;

  ELSE
    SELECT * INTO prior FROM project_estimates WHERE project_id = NEW.project_id AND id = NEW.estimate_id;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Project estimate unavailable' USING ERRCODE = 'P0409';
    END IF;
    IF prior.actor = NEW.actor THEN
      RAISE EXCEPTION 'A different project manager must review this estimate' USING ERRCODE = 'P0403';
    END IF;
    IF NEW.decision = 'approved' THEN
      SELECT max(revision) INTO doc_rev FROM document_revisions WHERE project_id = NEW.project_id AND document_id = prior.document_id;
      IF doc_rev IS DISTINCT FROM prior.document_revision THEN
        RAISE EXCEPTION 'Supporting basis document was superseded; return and resubmit against current revision' USING ERRCODE = 'P0409';
      END IF;
    END IF;
  END IF;
  RETURN NEW;
END $$;

CREATE TRIGGER validate_project_estimate BEFORE INSERT ON project_estimates FOR EACH ROW EXECUTE FUNCTION validate_project_estimate_write();
CREATE TRIGGER validate_project_estimate_review BEFORE INSERT ON project_estimate_reviews FOR EACH ROW EXECUTE FUNCTION validate_project_estimate_write();
CREATE TRIGGER immutable_project_estimates BEFORE UPDATE OR DELETE ON project_estimates FOR EACH ROW EXECUTE FUNCTION deny_change();
CREATE TRIGGER immutable_project_estimate_reviews BEFORE UPDATE OR DELETE ON project_estimate_reviews FOR EACH ROW EXECUTE FUNCTION deny_change();
