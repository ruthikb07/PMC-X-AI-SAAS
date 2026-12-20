-- Old companies and projects have no known request identity. Never infer one.
CREATE TABLE setup_receipts (
  actor text NOT NULL REFERENCES "user"(id),
  company_id uuid NOT NULL REFERENCES companies(id),
  project_id uuid REFERENCES projects(id),
  request_key text NOT NULL,
  fingerprint text NOT NULL,
  recorded_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE UNIQUE INDEX setup_company_request ON setup_receipts(actor, request_key)
  WHERE project_id IS NULL;
CREATE UNIQUE INDEX setup_project_request ON setup_receipts(company_id, actor, request_key)
  WHERE project_id IS NOT NULL;
CREATE TRIGGER immutable_setup_receipts BEFORE UPDATE OR DELETE ON setup_receipts
  FOR EACH ROW EXECUTE FUNCTION deny_change();
