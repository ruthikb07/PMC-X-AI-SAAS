CREATE TABLE organization_settings_revisions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES companies(id),
  revision integer NOT NULL CHECK (revision > 0),
  default_currency text NOT NULL CHECK (default_currency IN ('AED','EUR','GBP','INR','USD')),
  timezone text NOT NULL CHECK (length(trim(timezone)) BETWEEN 1 AND 80),
  code_prefix text NOT NULL CHECK (code_prefix ~ '^[A-Z0-9][A-Z0-9._-]{0,19}$'),
  fiscal_year_start_month integer NOT NULL CHECK (fiscal_year_start_month BETWEEN 1 AND 12),
  retention_days integer NOT NULL CHECK (retention_days BETWEEN 30 AND 36500),
  export_watermark text NOT NULL CHECK (length(export_watermark) <= 120),
  allow_external_exports boolean NOT NULL DEFAULT true,
  reason text NOT NULL CHECK (length(trim(reason)) BETWEEN 1 AND 1000),
  actor text NOT NULL REFERENCES "user"(id),
  operation uuid NOT NULL,
  fingerprint text NOT NULL,
  recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE(company_id, revision),
  UNIQUE(company_id, actor, operation)
);
CREATE TRIGGER immutable_organization_settings BEFORE UPDATE OR DELETE ON organization_settings_revisions FOR EACH ROW EXECUTE FUNCTION deny_change();

CREATE VIEW current_organization_settings AS
SELECT DISTINCT ON (company_id)
  id, company_id, revision, default_currency, timezone, code_prefix, fiscal_year_start_month,
  retention_days, export_watermark, allow_external_exports, reason, actor, recorded_at
FROM organization_settings_revisions
ORDER BY company_id, revision DESC;

CREATE TABLE organization_entitlement_revisions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES companies(id),
  revision integer NOT NULL CHECK (revision > 0),
  plan_name text NOT NULL CHECK (length(trim(plan_name)) BETWEEN 1 AND 80),
  status text NOT NULL CHECK (status IN ('active','suspended','expired')),
  effective_from date NOT NULL,
  expires_on date NOT NULL CHECK (expires_on >= effective_from),
  enabled_modules text[] NOT NULL CHECK (cardinality(enabled_modules) >= 1 AND array_position(enabled_modules, NULL) IS NULL),
  max_active_projects integer NOT NULL CHECK (max_active_projects > 0),
  reason text NOT NULL CHECK (length(trim(reason)) BETWEEN 1 AND 1000),
  actor text NOT NULL REFERENCES "user"(id),
  operation uuid NOT NULL,
  fingerprint text NOT NULL,
  recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE(company_id, revision),
  UNIQUE(company_id, actor, operation)
);
CREATE TRIGGER immutable_organization_entitlements BEFORE UPDATE OR DELETE ON organization_entitlement_revisions FOR EACH ROW EXECUTE FUNCTION deny_change();

CREATE VIEW current_organization_entitlements AS
SELECT DISTINCT ON (company_id)
  id, company_id, revision, plan_name, status, effective_from, expires_on,
  enabled_modules, max_active_projects, reason, actor, recorded_at
FROM organization_entitlement_revisions
ORDER BY company_id, revision DESC;

CREATE TABLE organization_master_data_revisions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES companies(id),
  catalog text NOT NULL CHECK (catalog IN ('units','trades','severities','issue_categories')),
  code text NOT NULL CHECK (code ~ '^[A-Z0-9][A-Z0-9._-]{0,39}$'),
  revision integer NOT NULL CHECK (revision > 0),
  label text NOT NULL CHECK (length(trim(label)) BETWEEN 1 AND 120),
  description text NOT NULL CHECK (length(description) <= 600),
  active boolean NOT NULL DEFAULT true,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  reason text NOT NULL CHECK (length(trim(reason)) BETWEEN 1 AND 1000),
  actor text NOT NULL REFERENCES "user"(id),
  operation uuid NOT NULL,
  fingerprint text NOT NULL,
  recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE(company_id, catalog, code, revision),
  UNIQUE(company_id, actor, operation)
);
CREATE TRIGGER immutable_organization_master_data BEFORE UPDATE OR DELETE ON organization_master_data_revisions FOR EACH ROW EXECUTE FUNCTION deny_change();

CREATE VIEW current_organization_master_data AS
SELECT DISTINCT ON (company_id, catalog, code)
  id, company_id, catalog, code, revision, label, description, active, metadata, reason, actor, recorded_at
FROM organization_master_data_revisions
ORDER BY company_id, catalog, code, revision DESC;

CREATE TABLE enterprise_notification_preferences (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES companies(id),
  user_id text NOT NULL REFERENCES "user"(id),
  revision integer NOT NULL CHECK (revision > 0),
  channels text[] NOT NULL CHECK (cardinality(channels) >= 1),
  events text[] NOT NULL CHECK (cardinality(events) >= 1),
  muted boolean NOT NULL DEFAULT false,
  operation uuid NOT NULL,
  fingerprint text NOT NULL,
  recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE(company_id, user_id, revision),
  UNIQUE(company_id, user_id, operation)
);
CREATE TRIGGER immutable_enterprise_notification_preferences BEFORE UPDATE OR DELETE ON enterprise_notification_preferences FOR EACH ROW EXECUTE FUNCTION deny_change();

CREATE TABLE enterprise_notifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES companies(id),
  project_id uuid REFERENCES projects(id),
  recipient_id text NOT NULL REFERENCES "user"(id),
  category text NOT NULL CHECK (length(trim(category)) BETWEEN 1 AND 80),
  severity text NOT NULL CHECK (severity IN ('info','warning','critical')),
  title text NOT NULL CHECK (length(trim(title)) BETWEEN 1 AND 200),
  body text NOT NULL CHECK (length(trim(body)) BETWEEN 1 AND 2000),
  entity_type text NOT NULL,
  entity_id uuid NOT NULL,
  dedup_key text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE(company_id, recipient_id, dedup_key)
);
CREATE TRIGGER immutable_enterprise_notifications BEFORE UPDATE OR DELETE ON enterprise_notifications FOR EACH ROW EXECUTE FUNCTION deny_change();

CREATE TABLE enterprise_notification_reads (
  notification_id uuid PRIMARY KEY REFERENCES enterprise_notifications(id),
  user_id text NOT NULL REFERENCES "user"(id),
  read_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE TRIGGER immutable_enterprise_notification_reads BEFORE UPDATE OR DELETE ON enterprise_notification_reads FOR EACH ROW EXECUTE FUNCTION deny_change();

CREATE TABLE handover_packages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id uuid NOT NULL REFERENCES projects(id),
  code text NOT NULL CHECK (code ~ '^[A-Z0-9][A-Z0-9._-]{0,39}$'),
  revision integer NOT NULL CHECK (revision > 0),
  title text NOT NULL CHECK (length(trim(title)) BETWEEN 1 AND 200),
  package_notes text NOT NULL CHECK (length(package_notes) <= 2000),
  checklist_snapshot jsonb NOT NULL,
  final_inspection_snapshot jsonb NOT NULL,
  snag_snapshot jsonb NOT NULL,
  warranty_snapshot jsonb NOT NULL,
  certificate_snapshot jsonb NOT NULL,
  document_revisions_snapshot jsonb NOT NULL,
  unresolved_items jsonb NOT NULL,
  integrity_manifest jsonb NOT NULL,
  manifest_digest text NOT NULL CHECK (manifest_digest ~ '^[0-9a-f]{64}$'),
  supersedes_id uuid REFERENCES handover_packages(id),
  actor text NOT NULL,
  operation uuid NOT NULL,
  fingerprint text NOT NULL,
  recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE(project_id, id),
  UNIQUE(project_id, code, revision),
  UNIQUE(project_id, actor, operation),
  FOREIGN KEY(project_id, actor) REFERENCES members(project_id, user_id)
);
CREATE TRIGGER immutable_handover_packages BEFORE UPDATE OR DELETE ON handover_packages FOR EACH ROW EXECUTE FUNCTION deny_change();

CREATE TABLE handover_package_approvals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id uuid NOT NULL,
  package_id uuid NOT NULL,
  decision text NOT NULL CHECK (decision IN ('approved','returned')),
  reason text NOT NULL CHECK (length(trim(reason)) BETWEEN 1 AND 2000),
  pinned_manifest_digest text NOT NULL,
  actor text NOT NULL,
  operation uuid NOT NULL,
  fingerprint text NOT NULL,
  recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE(project_id, package_id),
  UNIQUE(project_id, actor, operation),
  FOREIGN KEY(project_id, package_id) REFERENCES handover_packages(project_id, id),
  FOREIGN KEY(project_id, actor) REFERENCES members(project_id, user_id)
);
CREATE TRIGGER immutable_handover_package_approvals BEFORE UPDATE OR DELETE ON handover_package_approvals FOR EACH ROW EXECUTE FUNCTION deny_change();

CREATE TABLE project_archive_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id uuid NOT NULL REFERENCES projects(id),
  revision integer NOT NULL CHECK (revision > 0),
  action text NOT NULL CHECK (action IN ('archived','restored_active')),
  handover_package_id uuid,
  retention_until date,
  reason text NOT NULL CHECK (length(trim(reason)) BETWEEN 1 AND 2000),
  actor text NOT NULL REFERENCES "user"(id),
  operation uuid NOT NULL,
  fingerprint text NOT NULL,
  recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE(project_id, revision),
  UNIQUE(project_id, actor, operation),
  FOREIGN KEY(project_id, handover_package_id) REFERENCES handover_packages(project_id, id)
);
CREATE TRIGGER immutable_project_archive_events BEFORE UPDATE OR DELETE ON project_archive_events FOR EACH ROW EXECUTE FUNCTION deny_change();

CREATE VIEW current_project_archive_state AS
SELECT DISTINCT ON (project_id)
  project_id,
  (action = 'archived') AS archived,
  revision,
  action,
  handover_package_id,
  retention_until,
  reason,
  actor,
  recorded_at
FROM project_archive_events
ORDER BY project_id, revision DESC;

CREATE TABLE enterprise_api_clients (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES companies(id),
  name text NOT NULL CHECK (length(trim(name)) BETWEEN 1 AND 120),
  api_version text NOT NULL DEFAULT 'v1' CHECK (api_version IN ('v1')),
  scopes text[] NOT NULL CHECK (cardinality(scopes) >= 1),
  token_prefix text NOT NULL,
  token_digest text NOT NULL UNIQUE CHECK (token_digest ~ '^[0-9a-f]{64}$'),
  active boolean NOT NULL DEFAULT true,
  created_by text NOT NULL REFERENCES "user"(id),
  operation uuid NOT NULL,
  fingerprint text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  revoked_at timestamptz,
  revoked_by text REFERENCES "user"(id),
  UNIQUE(company_id, created_by, operation)
);

CREATE TABLE enterprise_webhook_endpoints (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES companies(id),
  name text NOT NULL CHECK (length(trim(name)) BETWEEN 1 AND 120),
  url text NOT NULL CHECK (url ~ '^https?://'),
  api_version text NOT NULL DEFAULT 'v1' CHECK (api_version IN ('v1')),
  events text[] NOT NULL CHECK (cardinality(events) >= 1),
  secret_hmac text NOT NULL CHECK (length(secret_hmac) >= 16),
  active boolean NOT NULL DEFAULT true,
  created_by text NOT NULL REFERENCES "user"(id),
  operation uuid NOT NULL,
  fingerprint text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE(company_id, created_by, operation)
);

CREATE TABLE enterprise_webhook_deliveries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES companies(id),
  endpoint_id uuid NOT NULL REFERENCES enterprise_webhook_endpoints(id),
  event_type text NOT NULL CHECK (length(trim(event_type)) BETWEEN 1 AND 100),
  dedup_key text NOT NULL CHECK (length(trim(dedup_key)) BETWEEN 1 AND 160),
  payload jsonb NOT NULL,
  signature_sha256 text NOT NULL CHECK (signature_sha256 ~ '^[0-9a-f]{64}$'),
  attempt_count integer NOT NULL DEFAULT 1 CHECK (attempt_count >= 1),
  status text NOT NULL CHECK (status IN ('pending','delivered','failed','dead_letter')),
  last_http_status integer,
  last_error text,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  delivered_at timestamptz,
  UNIQUE(endpoint_id, dedup_key)
);
