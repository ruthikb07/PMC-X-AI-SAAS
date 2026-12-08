CREATE TABLE identity_mfa_devices (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id text NOT NULL UNIQUE REFERENCES "user"(id),
  secret_ciphertext text NOT NULL,
  backup_code_digests text[] NOT NULL,
  enabled boolean NOT NULL DEFAULT false,
  verified_at timestamptz,
  disabled_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp()
);

CREATE TABLE identity_recovery_tokens (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id text NOT NULL REFERENCES "user"(id),
  token_digest text NOT NULL UNIQUE CHECK (token_digest ~ '^[0-9a-f]{64}$'),
  expires_at timestamptz NOT NULL,
  used_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);

CREATE TABLE project_legal_holds (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id uuid NOT NULL REFERENCES projects(id),
  revision integer NOT NULL CHECK (revision > 0),
  active boolean NOT NULL,
  reason text NOT NULL CHECK (length(trim(reason)) BETWEEN 1 AND 2000),
  actor text NOT NULL REFERENCES "user"(id),
  operation uuid NOT NULL,
  fingerprint text NOT NULL,
  recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE(project_id, revision),
  UNIQUE(project_id, actor, operation)
);
CREATE TRIGGER immutable_project_legal_holds BEFORE UPDATE OR DELETE ON project_legal_holds FOR EACH ROW EXECUTE FUNCTION deny_change();

CREATE VIEW current_project_legal_holds AS
SELECT DISTINCT ON (project_id)
  project_id, active, revision, reason, actor, recorded_at
FROM project_legal_holds
ORDER BY project_id, revision DESC;

CREATE TABLE data_disposal_batches (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES companies(id),
  dry_run boolean NOT NULL,
  retention_days integer NOT NULL CHECK (retention_days > 0),
  pruned_invitations integer NOT NULL CHECK (pruned_invitations >= 0),
  pruned_ai_logs integer NOT NULL CHECK (pruned_ai_logs >= 0),
  blocked_by_legal_hold_projects uuid[] NOT NULL DEFAULT '{}',
  actor text NOT NULL REFERENCES "user"(id),
  operation uuid NOT NULL,
  fingerprint text NOT NULL,
  recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE(company_id, actor, operation)
);
CREATE TRIGGER immutable_data_disposal_batches BEFORE UPDATE OR DELETE ON data_disposal_batches FOR EACH ROW EXECUTE FUNCTION deny_change();

CREATE TABLE account_anonymizations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id text NOT NULL REFERENCES "user"(id),
  original_digest text NOT NULL CHECK (original_digest ~ '^[0-9a-f]{64}$'),
  reason text NOT NULL CHECK (length(trim(reason)) BETWEEN 1 AND 1000),
  actor text NOT NULL REFERENCES "user"(id),
  recorded_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE TRIGGER immutable_account_anonymizations BEFORE UPDATE OR DELETE ON account_anonymizations FOR EACH ROW EXECUTE FUNCTION deny_change();
