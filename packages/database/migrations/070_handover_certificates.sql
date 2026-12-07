CREATE TABLE handover_certificate_revisions (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 project_id uuid NOT NULL REFERENCES projects(id),
 code text NOT NULL CHECK(code ~ '^[A-Z0-9][A-Z0-9._-]{0,39}$'),
 revision integer NOT NULL CHECK(revision > 0),
 title text NOT NULL CHECK(length(trim(title)) BETWEEN 1 AND 200),
 issuer text NOT NULL CHECK(length(trim(issuer)) BETWEEN 1 AND 200),
 certificate_number text NOT NULL CHECK(length(trim(certificate_number)) BETWEEN 1 AND 160),
 scope text NOT NULL CHECK(length(trim(scope)) BETWEEN 1 AND 2000),
 package_id uuid,issued_on date NOT NULL,expires_on date CHECK(expires_on>=issued_on),
 document_id uuid NOT NULL,document_revision integer NOT NULL,
 reason text NOT NULL CHECK(length(trim(reason)) BETWEEN 1 AND 1000),
 actor text NOT NULL,operation uuid NOT NULL,fingerprint text NOT NULL,
 recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 UNIQUE(project_id,id), UNIQUE(project_id,code,revision), UNIQUE(project_id,actor,operation),
 FOREIGN KEY(project_id,actor) REFERENCES members,
 FOREIGN KEY(project_id,package_id) REFERENCES packages(project_id,id),
 FOREIGN KEY(project_id,document_id) REFERENCES documents(project_id,id),
 FOREIGN KEY(document_id,document_revision) REFERENCES document_revisions(document_id,revision)
);
CREATE TABLE handover_certificate_withdrawals (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),project_id uuid NOT NULL,revision_id uuid NOT NULL UNIQUE,
 document_id uuid NOT NULL,document_revision integer NOT NULL,
 reason text NOT NULL CHECK(length(trim(reason)) BETWEEN 1 AND 1000),
 actor text NOT NULL,operation uuid NOT NULL,fingerprint text NOT NULL,
 recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 UNIQUE(project_id,actor,operation),
 FOREIGN KEY(project_id,actor) REFERENCES members,
 FOREIGN KEY(project_id,revision_id) REFERENCES handover_certificate_revisions(project_id,id),
 FOREIGN KEY(project_id,document_id) REFERENCES documents(project_id,id),
 FOREIGN KEY(document_id,document_revision) REFERENCES document_revisions(document_id,revision)
);
CREATE FUNCTION validate_handover_certificate() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE series text; latest handover_certificate_revisions%ROWTYPE;
BEGIN
 PERFORM 1 FROM members WHERE project_id=NEW.project_id AND user_id=NEW.actor AND role='manager' AND revoked_at IS NULL FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Project manager required' USING ERRCODE='P0403'; END IF;
 IF TG_TABLE_NAME='handover_certificate_revisions' THEN series=NEW.code;
 ELSE
   SELECT code INTO series FROM handover_certificate_revisions WHERE id=NEW.revision_id AND project_id=NEW.project_id;
   IF NOT FOUND THEN RAISE EXCEPTION 'Unknown certificate revision' USING ERRCODE='23503'; END IF;
 END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(NEW.project_id::text||series,70));
 SELECT * INTO latest FROM handover_certificate_revisions WHERE project_id=NEW.project_id AND code=series ORDER BY revision DESC LIMIT 1;
 IF EXISTS(SELECT 1 FROM handover_certificate_withdrawals WHERE revision_id=latest.id) THEN
   RAISE EXCEPTION 'This certificate has been withdrawn' USING ERRCODE='P0409';
 END IF;
 IF TG_TABLE_NAME='handover_certificate_revisions' THEN
   IF NEW.revision<>coalesce(latest.revision,0)+1 THEN RAISE EXCEPTION 'Refresh the certificate revision' USING ERRCODE='P0409'; END IF;
 ELSIF latest.id IS DISTINCT FROM NEW.revision_id THEN RAISE EXCEPTION 'Withdraw the current revision' USING ERRCODE='P0409';
 END IF;
 IF NOT EXISTS(SELECT 1 FROM documents WHERE (project_id,id)=(NEW.project_id,NEW.document_id) AND audience='project') THEN
   RAISE EXCEPTION 'Select issued project-team evidence' USING ERRCODE='P0409';
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER check_certificate_revision BEFORE INSERT ON handover_certificate_revisions FOR EACH ROW EXECUTE FUNCTION validate_handover_certificate();
CREATE TRIGGER check_certificate_withdrawal BEFORE INSERT ON handover_certificate_withdrawals FOR EACH ROW EXECUTE FUNCTION validate_handover_certificate();
CREATE TRIGGER immutable_certificate_revisions BEFORE UPDATE OR DELETE ON handover_certificate_revisions FOR EACH ROW EXECUTE FUNCTION deny_change();
CREATE TRIGGER immutable_certificate_withdrawals BEFORE UPDATE OR DELETE ON handover_certificate_withdrawals FOR EACH ROW EXECUTE FUNCTION deny_change();
