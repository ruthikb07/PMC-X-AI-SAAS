CREATE TABLE boq_versions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id uuid NOT NULL REFERENCES projects,
  revision integer NOT NULL CHECK (revision > 0),
  currency text NOT NULL CHECK (currency IN ('AED','EUR','GBP','INR','USD')),
  items jsonb NOT NULL CHECK (jsonb_typeof(items) = 'array' AND jsonb_array_length(items) > 0),
  total numeric(32,2) NOT NULL CHECK (total >= 0),
  operation uuid NOT NULL,
  fingerprint text NOT NULL,
  author text NOT NULL REFERENCES "user"(id),
  recorded_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (project_id, revision),
  UNIQUE (project_id, operation)
);
CREATE TABLE boq_approvals (
  project_id uuid NOT NULL,
  revision integer NOT NULL,
  approved_by text NOT NULL REFERENCES "user"(id),
  approved_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (project_id, revision),
  FOREIGN KEY (project_id, revision) REFERENCES boq_versions(project_id, revision)
);
CREATE TRIGGER protect_boq_versions BEFORE UPDATE OR DELETE ON boq_versions
  FOR EACH ROW EXECUTE FUNCTION deny_change();
CREATE TRIGGER protect_boq_approvals BEFORE UPDATE OR DELETE ON boq_approvals
  FOR EACH ROW EXECUTE FUNCTION deny_change();
