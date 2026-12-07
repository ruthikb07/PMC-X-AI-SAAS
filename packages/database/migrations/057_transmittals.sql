CREATE TABLE transmittals (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),project_id uuid NOT NULL,actor text NOT NULL,
 reference text NOT NULL CHECK(length(trim(reference)) BETWEEN 1 AND 80),
 subject text NOT NULL CHECK(length(trim(subject)) BETWEEN 1 AND 160),
 purpose text NOT NULL CHECK(purpose IN ('information','coordination','record')),
 instruction text NOT NULL CHECK(length(trim(instruction)) BETWEEN 1 AND 2000),
 acknowledge_by date NOT NULL,submittal_revision_id uuid,
 file_count integer NOT NULL CHECK(file_count BETWEEN 1 AND 50),recipient_count integer NOT NULL CHECK(recipient_count BETWEEN 1 AND 100),
 operation uuid NOT NULL,fingerprint text NOT NULL,issued_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 UNIQUE(project_id,id),UNIQUE(project_id,actor,operation),FOREIGN KEY(project_id,actor) REFERENCES members,
 FOREIGN KEY(project_id,submittal_revision_id) REFERENCES submittal_revisions(project_id,id)
);
CREATE UNIQUE INDEX project_transmittal_reference ON transmittals(project_id,lower(trim(reference)));
CREATE TABLE transmittal_files (
 project_id uuid NOT NULL,transmittal_id uuid NOT NULL,document_id uuid NOT NULL,document_revision integer NOT NULL,
 PRIMARY KEY(transmittal_id,document_id),FOREIGN KEY(project_id,transmittal_id) REFERENCES transmittals(project_id,id),
 FOREIGN KEY(project_id,document_id) REFERENCES documents(project_id,id),
 FOREIGN KEY(document_id,document_revision) REFERENCES document_revisions(document_id,revision)
);
CREATE TABLE transmittal_recipients (
 project_id uuid NOT NULL,transmittal_id uuid NOT NULL,member_id text NOT NULL,
 PRIMARY KEY(transmittal_id,member_id),FOREIGN KEY(project_id,transmittal_id) REFERENCES transmittals(project_id,id),
 FOREIGN KEY(project_id,member_id) REFERENCES members
);
CREATE TABLE transmittal_events (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),project_id uuid NOT NULL,transmittal_id uuid NOT NULL,actor text NOT NULL,
 action text NOT NULL CHECK(action IN ('acknowledged','recalled')),note text NOT NULL CHECK(length(trim(note)) BETWEEN 1 AND 2000),
 operation uuid NOT NULL,fingerprint text NOT NULL,recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 UNIQUE(project_id,actor,operation),UNIQUE(transmittal_id,actor,action),
 FOREIGN KEY(project_id,actor) REFERENCES members,FOREIGN KEY(project_id,transmittal_id) REFERENCES transmittals(project_id,id)
);
CREATE UNIQUE INDEX single_transmittal_recall ON transmittal_events(transmittal_id) WHERE action='recalled';

CREATE FUNCTION check_transmittal_issue() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 PERFORM 1 FROM members WHERE project_id=NEW.project_id AND user_id=NEW.actor AND role='manager' AND revoked_at IS NULL FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Only a current project manager can issue a transmittal' USING ERRCODE='P0403'; END IF;
 IF NEW.submittal_revision_id IS NOT NULL THEN
  PERFORM 1 FROM submittals s JOIN submittal_revisions r ON r.submittal_id=s.id WHERE s.project_id=NEW.project_id AND r.id=NEW.submittal_revision_id FOR UPDATE OF s;
  IF NOT EXISTS(SELECT 1 FROM submittal_register WHERE revision_id=NEW.submittal_revision_id AND project_id=NEW.project_id AND status='accepted' AND NOT superseded_files) THEN
   RAISE EXCEPTION 'Select a current accepted submittal package' USING ERRCODE='P0409'; END IF;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER validate_transmittal_issue BEFORE INSERT ON transmittals FOR EACH ROW EXECUTE FUNCTION check_transmittal_issue();

CREATE FUNCTION check_transmittal_attachment() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE packet transmittals%ROWTYPE;
BEGIN
 SELECT * INTO STRICT packet FROM transmittals WHERE project_id=NEW.project_id AND id=NEW.transmittal_id FOR UPDATE;
 IF TG_TABLE_NAME='transmittal_files' THEN
  IF (SELECT count(*) FROM transmittal_files WHERE transmittal_id=packet.id)>=packet.file_count THEN
   RAISE EXCEPTION 'Issued file list is sealed' USING ERRCODE='23514'; END IF;
  PERFORM require_current_project_document(NEW.project_id,NEW.document_id,NEW.document_revision);
  IF packet.submittal_revision_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM submittal_files WHERE revision_id=packet.submittal_revision_id
     AND document_id=NEW.document_id AND document_revision=NEW.document_revision) THEN
   RAISE EXCEPTION 'File differs from the accepted submittal' USING ERRCODE='23514'; END IF;
 ELSE
  IF NEW.member_id=packet.actor OR (SELECT count(*) FROM transmittal_recipients WHERE transmittal_id=packet.id)>=packet.recipient_count THEN
   RAISE EXCEPTION 'Select independent recipients before issue' USING ERRCODE='23514'; END IF;
  PERFORM 1 FROM members WHERE project_id=NEW.project_id AND user_id=NEW.member_id AND revoked_at IS NULL FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Recipient must be an active project member' USING ERRCODE='23514'; END IF;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER validate_transmittal_file BEFORE INSERT ON transmittal_files FOR EACH ROW EXECUTE FUNCTION check_transmittal_attachment();
CREATE TRIGGER validate_transmittal_recipient BEFORE INSERT ON transmittal_recipients FOR EACH ROW EXECUTE FUNCTION check_transmittal_attachment();
CREATE FUNCTION seal_transmittal() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NEW.file_count<>(SELECT count(*) FROM transmittal_files WHERE transmittal_id=NEW.id)
  OR NEW.recipient_count<>(SELECT count(*) FROM transmittal_recipients WHERE transmittal_id=NEW.id)
  OR (NEW.submittal_revision_id IS NOT NULL AND NEW.file_count<>(SELECT file_count FROM submittal_revisions WHERE id=NEW.submittal_revision_id)) THEN
  RAISE EXCEPTION 'Transmittal must contain its complete file and recipient lists' USING ERRCODE='23514';
 END IF;
 RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER seal_transmittal AFTER INSERT ON transmittals DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION seal_transmittal();
CREATE FUNCTION check_transmittal_event() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE member_role text;
BEGIN
 PERFORM 1 FROM transmittals WHERE project_id=NEW.project_id AND id=NEW.transmittal_id FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Unknown project transmittal' USING ERRCODE='23503'; END IF;
 SELECT role INTO member_role FROM members WHERE project_id=NEW.project_id AND user_id=NEW.actor AND revoked_at IS NULL FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Active membership required' USING ERRCODE='P0403'; END IF;
 IF EXISTS(SELECT 1 FROM transmittal_events WHERE transmittal_id=NEW.transmittal_id AND action='recalled') THEN
  RAISE EXCEPTION 'This transmittal was recalled' USING ERRCODE='P0409'; END IF;
 IF NEW.action='recalled' THEN
  IF member_role<>'manager' THEN RAISE EXCEPTION 'Project manager required for recall' USING ERRCODE='P0403'; END IF;
 ELSIF NOT EXISTS(SELECT 1 FROM transmittal_recipients WHERE transmittal_id=NEW.transmittal_id AND member_id=NEW.actor) THEN
  RAISE EXCEPTION 'Only an addressed recipient may acknowledge delivery' USING ERRCODE='P0403';
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER validate_transmittal_event BEFORE INSERT ON transmittal_events FOR EACH ROW EXECUTE FUNCTION check_transmittal_event();
CREATE TRIGGER immutable_transmittals BEFORE UPDATE OR DELETE ON transmittals FOR EACH ROW EXECUTE FUNCTION deny_change();
CREATE TRIGGER immutable_transmittal_files BEFORE UPDATE OR DELETE ON transmittal_files FOR EACH ROW EXECUTE FUNCTION deny_change();
CREATE TRIGGER immutable_transmittal_recipients BEFORE UPDATE OR DELETE ON transmittal_recipients FOR EACH ROW EXECUTE FUNCTION deny_change();
CREATE TRIGGER immutable_transmittal_events BEFORE UPDATE OR DELETE ON transmittal_events FOR EACH ROW EXECUTE FUNCTION deny_change();
