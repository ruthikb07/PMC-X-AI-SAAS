CREATE TABLE suppliers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id uuid NOT NULL REFERENCES projects(id),
  code text NOT NULL CHECK (code ~ '^[A-Z0-9][A-Z0-9._-]{0,39}$'),
  UNIQUE(project_id,code), UNIQUE(project_id,id)
);
CREATE TABLE supplier_revisions (
  project_id uuid NOT NULL,
  supplier_id uuid NOT NULL,
  revision integer NOT NULL CHECK (revision > 0),
  name text NOT NULL CHECK (length(trim(name)) > 0),
  trade text NOT NULL CHECK (length(trim(trade)) > 0),
  contact_email text NOT NULL,
  active boolean NOT NULL,
  actor text NOT NULL REFERENCES "user"(id),
  operation uuid NOT NULL,
  fingerprint text NOT NULL,
  recorded_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY(project_id,supplier_id) REFERENCES suppliers(project_id,id),
  PRIMARY KEY(project_id,supplier_id,revision),
  UNIQUE(project_id,actor,operation)
);
CREATE TRIGGER protect_supplier_identity BEFORE UPDATE OR DELETE ON suppliers FOR EACH ROW EXECUTE FUNCTION deny_change();
CREATE TRIGGER protect_supplier_revisions BEFORE UPDATE OR DELETE ON supplier_revisions FOR EACH ROW EXECUTE FUNCTION deny_change();
