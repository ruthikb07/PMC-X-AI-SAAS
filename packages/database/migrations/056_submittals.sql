CREATE TABLE submittals (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),project_id uuid NOT NULL,actor text NOT NULL,
 reference text NOT NULL CHECK(length(trim(reference)) BETWEEN 1 AND 80),
 title text NOT NULL CHECK(length(trim(title)) BETWEEN 1 AND 160),
 category text NOT NULL CHECK(category IN ('shop_drawing','product_data','material_sample','method_statement','other')),
 package_id uuid NOT NULL,operation uuid NOT NULL,fingerprint text NOT NULL,recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 UNIQUE(project_id,id),UNIQUE(project_id,actor,operation),
 FOREIGN KEY(project_id,actor) REFERENCES members,FOREIGN KEY(project_id,package_id) REFERENCES packages(project_id,id)
);
CREATE UNIQUE INDEX project_submittal_reference ON submittals(project_id,lower(trim(reference)));
CREATE TABLE submittal_revisions (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),project_id uuid NOT NULL,submittal_id uuid NOT NULL,
 revision integer NOT NULL CHECK(revision>0),actor text NOT NULL,reviewer text NOT NULL CHECK(actor<>reviewer),
 file_count integer NOT NULL CHECK(file_count BETWEEN 1 AND 50),due date NOT NULL,particulars text NOT NULL CHECK(length(trim(particulars)) BETWEEN 1 AND 4000),
 operation uuid NOT NULL,fingerprint text NOT NULL,submitted_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 UNIQUE(project_id,id),UNIQUE(submittal_id,revision),UNIQUE(project_id,actor,operation),
 FOREIGN KEY(project_id,submittal_id) REFERENCES submittals(project_id,id),
 FOREIGN KEY(project_id,actor) REFERENCES members,FOREIGN KEY(project_id,reviewer) REFERENCES members
);
CREATE TABLE submittal_files (
 project_id uuid NOT NULL,revision_id uuid NOT NULL,document_id uuid NOT NULL,document_revision integer NOT NULL,
 PRIMARY KEY(revision_id,document_id),FOREIGN KEY(project_id,revision_id) REFERENCES submittal_revisions(project_id,id),
 FOREIGN KEY(project_id,document_id) REFERENCES documents(project_id,id),
 FOREIGN KEY(document_id,document_revision) REFERENCES document_revisions(document_id,revision)
);
CREATE TABLE submittal_reviews (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),project_id uuid NOT NULL,revision_id uuid NOT NULL UNIQUE,
 actor text NOT NULL,decision text NOT NULL CHECK(decision IN ('accepted','revise','rejected')),
 finding text NOT NULL CHECK(length(trim(finding)) BETWEEN 1 AND 4000),operation uuid NOT NULL,fingerprint text NOT NULL,
 reviewed_at timestamptz NOT NULL DEFAULT clock_timestamp(),UNIQUE(project_id,actor,operation),
 FOREIGN KEY(project_id,revision_id) REFERENCES submittal_revisions(project_id,id),FOREIGN KEY(project_id,actor) REFERENCES members
);
CREATE VIEW submittal_register AS
SELECT s.*,r.id revision_id,r.revision,r.reviewer,r.actor submitted_by,r.due,r.particulars,r.submitted_at,
 v.actor reviewed_by,v.finding,v.reviewed_at,coalesce(v.decision,'awaiting_review') status,
 EXISTS(SELECT 1 FROM submittal_files f JOIN document_revisions newer ON newer.document_id=f.document_id
 WHERE f.revision_id=r.id AND newer.revision>f.document_revision) superseded_files,
 (m.revoked_at IS NULL AND m.role='manager') reviewer_active
FROM submittals s JOIN LATERAL(SELECT * FROM submittal_revisions WHERE submittal_id=s.id ORDER BY revision DESC LIMIT 1)r ON true
JOIN members m ON (m.project_id,m.user_id)=(r.project_id,r.reviewer) LEFT JOIN submittal_reviews v ON v.revision_id=r.id;

CREATE FUNCTION check_submittal_revision() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE prior submittal_register%ROWTYPE; opener text; author_role text;
BEGIN
 SELECT actor INTO STRICT opener FROM submittals WHERE id=NEW.submittal_id AND project_id=NEW.project_id FOR UPDATE;
 SELECT role INTO author_role FROM members WHERE project_id=NEW.project_id AND user_id=NEW.actor AND revoked_at IS NULL FOR SHARE;
 IF NOT FOUND OR (NEW.actor<>opener AND author_role<>'manager') THEN RAISE EXCEPTION 'Submitter or project manager required' USING ERRCODE='P0403'; END IF;
 IF NEW.reviewer=opener OR NEW.reviewer=NEW.actor THEN RAISE EXCEPTION 'Choose a reviewer independent of the submitting parties' USING ERRCODE='P0403'; END IF;
 PERFORM 1 FROM members WHERE project_id=NEW.project_id AND user_id=NEW.reviewer AND role='manager' AND revoked_at IS NULL FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Select an active project manager for review' USING ERRCODE='23514'; END IF;
 SELECT * INTO prior FROM submittal_register WHERE id=NEW.submittal_id;
 IF NEW.revision<>coalesce(prior.revision,0)+1 THEN RAISE EXCEPTION 'Refresh the current package revision' USING ERRCODE='P0409'; END IF;
 IF prior.id IS NOT NULL AND NOT (prior.status='revise' OR (prior.status='awaiting_review' AND NOT prior.reviewer_active) OR
    (prior.status='accepted' AND prior.superseded_files)) THEN
   RAISE EXCEPTION 'This package is not eligible for a new revision' USING ERRCODE='P0409';
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER validate_submittal_revision BEFORE INSERT ON submittal_revisions FOR EACH ROW EXECUTE FUNCTION check_submittal_revision();

-- Once the submitted count is reached, append-only file rows seal the package.
CREATE FUNCTION check_submittal_file() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE expected integer;
BEGIN
 SELECT file_count INTO STRICT expected FROM submittal_revisions
 WHERE id=NEW.revision_id AND project_id=NEW.project_id FOR UPDATE;
 IF (SELECT count(*) FROM submittal_files WHERE revision_id=NEW.revision_id)>=expected THEN
   RAISE EXCEPTION 'Submitted files are immutable' USING ERRCODE='23514';
 END IF;
 PERFORM require_current_project_document(NEW.project_id,NEW.document_id,NEW.document_revision);
 RETURN NEW;
END $$;
CREATE TRIGGER validate_submittal_file BEFORE INSERT ON submittal_files FOR EACH ROW EXECUTE FUNCTION check_submittal_file();
CREATE FUNCTION ensure_submittal_files() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF (SELECT count(*) FROM submittal_files WHERE revision_id=NEW.id)<>NEW.file_count THEN
  RAISE EXCEPTION 'Submit one to fifty distinct project documents' USING ERRCODE='23514'; END IF;
 RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER submittal_requires_files AFTER INSERT ON submittal_revisions DEFERRABLE INITIALLY DEFERRED
 FOR EACH ROW EXECUTE FUNCTION ensure_submittal_files();
CREATE FUNCTION check_submittal_review() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE prior submittal_register%ROWTYPE; attachment record;
BEGIN
 PERFORM 1 FROM submittals s JOIN submittal_revisions r ON r.submittal_id=s.id WHERE r.id=NEW.revision_id AND s.project_id=NEW.project_id FOR UPDATE OF s;
 SELECT * INTO prior FROM submittal_register WHERE revision_id=NEW.revision_id AND project_id=NEW.project_id;
 IF prior.id IS NULL OR prior.status<>'awaiting_review' THEN RAISE EXCEPTION 'This revision is no longer awaiting review' USING ERRCODE='P0409'; END IF;
 IF NEW.actor<>prior.reviewer OR NOT prior.reviewer_active THEN RAISE EXCEPTION 'Only the appointed active reviewer may decide' USING ERRCODE='P0403'; END IF;
 IF NEW.decision='accepted' THEN
   FOR attachment IN SELECT document_id,document_revision FROM submittal_files WHERE revision_id=NEW.revision_id ORDER BY document_id LOOP
    PERFORM require_current_project_document(NEW.project_id,attachment.document_id,attachment.document_revision);
   END LOOP;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER validate_submittal_review BEFORE INSERT ON submittal_reviews FOR EACH ROW EXECUTE FUNCTION check_submittal_review();
CREATE TRIGGER immutable_submittals BEFORE UPDATE OR DELETE ON submittals FOR EACH ROW EXECUTE FUNCTION deny_change();
CREATE TRIGGER immutable_submittal_revisions BEFORE UPDATE OR DELETE ON submittal_revisions FOR EACH ROW EXECUTE FUNCTION deny_change();
CREATE TRIGGER immutable_submittal_files BEFORE UPDATE OR DELETE ON submittal_files FOR EACH ROW EXECUTE FUNCTION deny_change();
CREATE TRIGGER immutable_submittal_reviews BEFORE UPDATE OR DELETE ON submittal_reviews FOR EACH ROW EXECUTE FUNCTION deny_change();
