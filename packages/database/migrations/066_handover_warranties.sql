CREATE TABLE warranty_revisions (
 project_id uuid NOT NULL REFERENCES projects(id),
 code text NOT NULL CHECK (code ~ '^[A-Z0-9][A-Z0-9._-]{0,39}$'),
 revision integer NOT NULL CHECK (revision > 0),
 asset text NOT NULL CHECK (length(trim(asset)) BETWEEN 1 AND 200),
 issuer text NOT NULL CHECK (length(trim(issuer)) BETWEEN 1 AND 200),
 issuer_reference text NOT NULL CHECK (length(issuer_reference)<=180),
 location_id uuid,
 starts_on date NOT NULL,
 ends_on date CHECK (ends_on>=starts_on),
 coverage text NOT NULL CHECK (length(trim(coverage)) BETWEEN 1 AND 3000),
 claim_instructions text NOT NULL CHECK (length(claim_instructions)<=2000),
 document_id uuid NOT NULL,
 document_revision integer NOT NULL,
 archived boolean NOT NULL,
 reason text NOT NULL CHECK (length(trim(reason)) BETWEEN 1 AND 600),
 actor text NOT NULL REFERENCES "user"(id),
 operation uuid NOT NULL,
 fingerprint text NOT NULL,
 recorded_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(project_id,code,revision),
 UNIQUE(project_id,actor,operation),
 FOREIGN KEY(project_id,location_id) REFERENCES locations(project_id,id),
 FOREIGN KEY(project_id,document_id) REFERENCES documents(project_id,id),
 FOREIGN KEY(document_id,document_revision) REFERENCES document_revisions(document_id,revision)
);
CREATE FUNCTION validate_warranty_revision() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE previous integer;
BEGIN
 PERFORM pg_advisory_xact_lock(hashtextextended(NEW.project_id::text,66));
 SELECT max(revision) INTO previous FROM warranty_revisions WHERE project_id=NEW.project_id AND code=NEW.code;
 IF NEW.revision<>coalesce(previous,0)+1 OR (previous IS NULL AND NEW.archived) THEN
   RAISE EXCEPTION 'Reload the warranty register before saving' USING ERRCODE='P0409';
 END IF;
 IF NOT EXISTS (SELECT 1 FROM documents WHERE id=NEW.document_id AND project_id=NEW.project_id AND audience='project') THEN
   RAISE EXCEPTION 'Select an issued project-team warranty document' USING ERRCODE='P0409';
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER validate_warranty BEFORE INSERT ON warranty_revisions FOR EACH ROW EXECUTE FUNCTION validate_warranty_revision();
CREATE TRIGGER immutable_warranty BEFORE UPDATE OR DELETE ON warranty_revisions FOR EACH ROW EXECUTE FUNCTION deny_change();
