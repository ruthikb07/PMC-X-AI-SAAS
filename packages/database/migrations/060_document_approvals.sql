CREATE TABLE document_candidates (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), project_id uuid NOT NULL, name text NOT NULL, audience text NOT NULL CHECK(audience IN ('project','procurement')),
 attempt integer NOT NULL CHECK(attempt>0), base_revision integer NOT NULL CHECK(base_revision>=0),
 actor text NOT NULL, reviewer text NOT NULL CHECK(reviewer<>actor), note text NOT NULL CHECK(length(trim(note)) BETWEEN 1 AND 2000),
 object_key text NOT NULL, digest text NOT NULL, media_type text NOT NULL, page_count integer,
 operation uuid NOT NULL, fingerprint text NOT NULL, submitted_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 UNIQUE(project_id,id), UNIQUE(project_id,name,audience,attempt), UNIQUE(project_id,actor,operation),
 FOREIGN KEY(project_id,actor) REFERENCES members, FOREIGN KEY(project_id,reviewer) REFERENCES members,
 CHECK((media_type IN ('image/jpeg','image/png') AND page_count IS NULL) OR
       (media_type='application/pdf' AND page_count IS NOT NULL AND page_count BETWEEN 1 AND 500))
);
CREATE TABLE document_candidate_reviews (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), project_id uuid NOT NULL, candidate_id uuid NOT NULL UNIQUE,
 actor text NOT NULL, outcome text NOT NULL CHECK(outcome IN ('approve','revise','reject')),
 reason text NOT NULL CHECK(length(trim(reason)) BETWEEN 1 AND 2000), operation uuid NOT NULL, fingerprint text NOT NULL,
 reviewed_at timestamptz NOT NULL DEFAULT clock_timestamp(), UNIQUE(project_id,actor,operation),
 FOREIGN KEY(project_id,candidate_id) REFERENCES document_candidates(project_id,id), FOREIGN KEY(project_id,actor) REFERENCES members
);
ALTER TABLE document_revisions ADD COLUMN approval_candidate_id uuid UNIQUE,
 ADD FOREIGN KEY(project_id,approval_candidate_id) REFERENCES document_candidates(project_id,id);
CREATE FUNCTION validate_document_candidate() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE previous document_candidates%ROWTYPE; issued document_revisions%ROWTYPE;
BEGIN
 PERFORM meeting_member_name(NEW.project_id,NEW.actor,true);
 PERFORM meeting_member_name(NEW.project_id,NEW.reviewer,true);
 PERFORM pg_advisory_xact_lock(hashtextextended(NEW.project_id::text || NEW.name,1));
 SELECT * INTO previous FROM document_candidates WHERE project_id=NEW.project_id AND name=NEW.name AND audience=NEW.audience ORDER BY attempt DESC LIMIT 1;
 IF NEW.attempt<>COALESCE(previous.attempt,0)+1 THEN RAISE EXCEPTION 'Refresh the candidate history' USING ERRCODE='P0409'; END IF;
 IF previous.id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM document_candidate_reviews WHERE candidate_id=previous.id)
 AND EXISTS(SELECT 1 FROM members WHERE project_id=NEW.project_id AND user_id=previous.reviewer AND revoked_at IS NULL AND role='manager') THEN
  RAISE EXCEPTION 'The outstanding candidate is awaiting review' USING ERRCODE='P0409'; END IF;
 SELECT r.* INTO issued FROM document_revisions r JOIN documents d ON d.id=r.document_id
  WHERE d.project_id=NEW.project_id AND d.name=NEW.name AND d.audience=NEW.audience ORDER BY r.revision DESC LIMIT 1;
 IF COALESCE(issued.revision,0)<>NEW.base_revision OR (issued.revision IS NOT NULL AND (issued.media_type='application/pdf')<>(NEW.media_type='application/pdf')) THEN
  RAISE EXCEPTION 'Issued revision or document format has changed' USING ERRCODE='P0409'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER validate_candidate BEFORE INSERT ON document_candidates FOR EACH ROW EXECUTE FUNCTION validate_document_candidate();
CREATE FUNCTION guard_reviewed_document_issue() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE doc documents%ROWTYPE; candidate document_candidates%ROWTYPE;
BEGIN
 SELECT * INTO STRICT doc FROM documents WHERE project_id=NEW.project_id AND id=NEW.document_id;
 PERFORM pg_advisory_xact_lock(hashtextextended(doc.project_id::text || doc.name,1));
 SELECT * INTO candidate FROM document_candidates WHERE project_id=doc.project_id AND name=doc.name
  AND audience=doc.audience ORDER BY attempt DESC LIMIT 1;
 IF FOUND THEN
  IF NEW.approval_candidate_id IS DISTINCT FROM candidate.id OR NEW.revision<>candidate.base_revision+1
   OR ROW(NEW.digest,NEW.object_key,NEW.media_type,NEW.page_count,NEW.actor) IS DISTINCT FROM
      ROW(candidate.digest,candidate.object_key,candidate.media_type,candidate.page_count,candidate.reviewer)
   OR NOT EXISTS(SELECT 1 FROM document_candidate_reviews WHERE candidate_id=candidate.id AND outcome='approve') THEN
   RAISE EXCEPTION 'This document requires approval of the exact submitted file' USING ERRCODE='P0409'; END IF;
 ELSIF NEW.approval_candidate_id IS NOT NULL THEN
  RAISE EXCEPTION 'Approval belongs to another document' USING ERRCODE='23514';
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER guard_reviewed_issue BEFORE INSERT ON document_revisions FOR EACH ROW EXECUTE FUNCTION guard_reviewed_document_issue();
CREATE FUNCTION publish_document_review() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE candidate document_candidates%ROWTYPE; doc_id uuid;
BEGIN
 SELECT * INTO STRICT candidate FROM document_candidates WHERE project_id=NEW.project_id AND id=NEW.candidate_id;
 PERFORM pg_advisory_xact_lock(hashtextextended(candidate.project_id::text || candidate.name,1));
 PERFORM meeting_member_name(NEW.project_id,NEW.actor,true);
 IF candidate.reviewer<>NEW.actor THEN RAISE EXCEPTION 'Assigned reviewer required' USING ERRCODE='P0403'; END IF;
 IF EXISTS(SELECT 1 FROM document_candidates WHERE project_id=NEW.project_id AND name=candidate.name AND audience=candidate.audience AND attempt>candidate.attempt) THEN
  RAISE EXCEPTION 'A newer submission requires review' USING ERRCODE='P0409'; END IF;
 IF NEW.outcome='approve' THEN
  INSERT INTO documents(project_id,name,audience) VALUES(NEW.project_id,candidate.name,candidate.audience)
   ON CONFLICT(project_id,name,audience) DO UPDATE SET name=excluded.name RETURNING id INTO doc_id;
  IF (SELECT COALESCE(max(revision),0) FROM document_revisions WHERE document_id=doc_id)<>candidate.base_revision THEN
   RAISE EXCEPTION 'Issued baseline changed' USING ERRCODE='P0409'; END IF;
  INSERT INTO document_revisions(project_id,document_id,revision,digest,object_key,media_type,page_count,actor,approval_candidate_id)
   VALUES(NEW.project_id,doc_id,candidate.base_revision+1,candidate.digest,candidate.object_key,candidate.media_type,candidate.page_count,NEW.actor,candidate.id);
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER publish_review AFTER INSERT ON document_candidate_reviews FOR EACH ROW EXECUTE FUNCTION publish_document_review();
CREATE TRIGGER protect_document_candidates BEFORE UPDATE OR DELETE ON document_candidates FOR EACH ROW EXECUTE FUNCTION deny_change();
CREATE TRIGGER protect_document_reviews BEFORE UPDATE OR DELETE ON document_candidate_reviews FOR EACH ROW EXECUTE FUNCTION deny_change();
