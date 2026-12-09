-- Each issue grants access to exactly one immutable revision. A claim never
-- creates an organization or project membership.
CREATE TABLE contractor_drawing_copies (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id uuid NOT NULL REFERENCES projects(id),
  contractor_id uuid NOT NULL,
  contractor_revision integer NOT NULL,
  document_id uuid NOT NULL,
  revision integer NOT NULL,
  actor text NOT NULL REFERENCES "user"(id),
  operation uuid NOT NULL,
  fingerprint text NOT NULL,
  code_hash text NOT NULL UNIQUE CHECK (code_hash ~ '^[0-9a-f]{64}$'),
  issued_at timestamptz NOT NULL DEFAULT now(),
  claim_until timestamptz NOT NULL DEFAULT (now() + interval '7 days'),
  FOREIGN KEY(project_id,contractor_id,contractor_revision)
    REFERENCES contractor_revisions(project_id,contractor_id,revision),
  FOREIGN KEY(project_id,document_id) REFERENCES documents(project_id,id),
  FOREIGN KEY(document_id,revision) REFERENCES document_revisions(document_id,revision),
  UNIQUE(project_id,actor,operation)
);
CREATE TABLE contractor_drawing_events (
  copy_id uuid NOT NULL REFERENCES contractor_drawing_copies(id),
  action text NOT NULL CHECK(action IN ('claimed','receipt','withdrawn')),
  actor text NOT NULL REFERENCES "user"(id),
  digest text CHECK(digest ~ '^[0-9a-f]{64}$'),
  reason text,
  recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY(copy_id,action),
  CHECK((action='receipt')=(digest IS NOT NULL)),
  CHECK((action='withdrawn')=(reason IS NOT NULL)),
  CHECK(reason IS NULL OR length(trim(reason)) BETWEEN 1 AND 500)
);
CREATE INDEX contractor_drawing_claims_by_user ON contractor_drawing_events(actor,copy_id) WHERE action='claimed';
CREATE TRIGGER immutable_contractor_drawing_copies BEFORE UPDATE OR DELETE ON contractor_drawing_copies FOR EACH ROW EXECUTE FUNCTION deny_change();
CREATE TRIGGER immutable_contractor_drawing_events BEFORE UPDATE OR DELETE ON contractor_drawing_events FOR EACH ROW EXECUTE FUNCTION deny_change();

CREATE VIEW contractor_drawing_register AS
SELECT c.id,c.project_id,p.name AS project_name,p.company_id,r.name AS contractor_name,
  lower(r.contact_email) AS recipient_email,c.document_id,d.name AS document_name,
  c.revision,dr.digest,dr.object_key,dr.media_type,dr.page_count,
  c.issued_at,claim.actor AS holder,
  CASE WHEN w.copy_id IS NOT NULL THEN 'withdrawn'
    WHEN (claim.copy_id IS NULL AND c.claim_until<=statement_timestamp())
      OR coalesce(a.archived,false) OR settings.allow_external_exports IS FALSE
      OR d.audience<>'project' OR coalesce(f.managers_only,false)
      OR EXISTS(SELECT 1 FROM document_revisions n WHERE n.document_id=d.id AND n.revision>dr.revision)
      OR EXISTS(SELECT 1 FROM contractor_revisions n
        WHERE n.project_id=c.project_id AND n.contractor_id=c.contractor_id AND n.revision>c.contractor_revision
          AND (NOT n.active OR lower(n.contact_email)<>lower(r.contact_email)))
      OR EXISTS(SELECT 1 FROM members m WHERE m.project_id=c.project_id AND m.user_id=claim.actor AND m.revoked_at IS NOT NULL)
      THEN 'unavailable'
    WHEN receipt.copy_id IS NOT NULL THEN 'acknowledged'
    WHEN claim.copy_id IS NOT NULL THEN 'active' ELSE 'invited' END AS status
FROM contractor_drawing_copies c
JOIN projects p ON p.id=c.project_id
JOIN contractor_revisions r ON (r.project_id,r.contractor_id,r.revision)=(c.project_id,c.contractor_id,c.contractor_revision)
JOIN documents d ON d.id=c.document_id
JOIN document_revisions dr ON dr.document_id=d.id AND dr.revision=c.revision
LEFT JOIN current_document_filings f ON f.document_id=d.id
LEFT JOIN current_project_archive_state a ON a.project_id=c.project_id
LEFT JOIN current_organization_settings settings ON settings.company_id=p.company_id
LEFT JOIN contractor_drawing_events claim ON claim.copy_id=c.id AND claim.action='claimed'
LEFT JOIN contractor_drawing_events receipt ON receipt.copy_id=c.id AND receipt.action='receipt'
LEFT JOIN contractor_drawing_events w ON w.copy_id=c.id AND w.action='withdrawn';
