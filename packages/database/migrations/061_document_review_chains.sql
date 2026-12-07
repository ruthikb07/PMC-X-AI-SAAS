CREATE TABLE document_review_chains (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), project_id uuid NOT NULL, audience text NOT NULL CHECK(audience IN ('project','procurement')),
 revision integer NOT NULL CHECK(revision>0), reviewers text[] NOT NULL CHECK(cardinality(reviewers) BETWEEN 0 AND 12),
 reason text NOT NULL CHECK(length(trim(reason)) BETWEEN 1 AND 2000), actor text NOT NULL,
 operation uuid NOT NULL, fingerprint text NOT NULL, recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 UNIQUE(project_id,id), UNIQUE(project_id,audience,revision), UNIQUE(project_id,actor,operation), FOREIGN KEY(project_id,actor) REFERENCES members
);
CREATE TRIGGER protect_document_review_chains BEFORE UPDATE OR DELETE ON document_review_chains FOR EACH ROW EXECUTE FUNCTION deny_change();
CREATE FUNCTION validate_document_review_chain() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE person text;
BEGIN
 PERFORM pg_advisory_xact_lock(hashtextextended(NEW.project_id::text || NEW.audience,61));
 PERFORM meeting_member_name(NEW.project_id,NEW.actor,true);
 IF NOT EXISTS(SELECT 1 FROM projects p JOIN companies c ON c.id=p.company_id WHERE p.id=NEW.project_id AND c.owner_id=NEW.actor) THEN
  RAISE EXCEPTION 'Only the organization owner can configure document approval' USING ERRCODE='P0403'; END IF;
 IF NEW.revision<>(SELECT COALESCE(max(revision),0)+1 FROM document_review_chains WHERE project_id=NEW.project_id AND audience=NEW.audience) THEN
  RAISE EXCEPTION 'Refresh the current approval policy' USING ERRCODE='P0409'; END IF;
 IF cardinality(NEW.reviewers)<>(SELECT count(DISTINCT id) FROM unnest(NEW.reviewers) id) THEN
  RAISE EXCEPTION 'Every approval step requires a different reviewer' USING ERRCODE='23514'; END IF;
 FOREACH person IN ARRAY NEW.reviewers LOOP PERFORM meeting_member_name(NEW.project_id,person,true); END LOOP;
 RETURN NEW;
END $$;
CREATE TRIGGER validate_chain BEFORE INSERT ON document_review_chains FOR EACH ROW EXECUTE FUNCTION validate_document_review_chain();

ALTER TABLE document_candidates ADD COLUMN chain_id uuid, ADD FOREIGN KEY(project_id,chain_id) REFERENCES document_review_chains(project_id,id);
ALTER TABLE document_candidate_reviews ADD COLUMN step integer NOT NULL DEFAULT 1 CHECK(step BETWEEN 1 AND 12),
 DROP CONSTRAINT document_candidate_reviews_candidate_id_key, ADD UNIQUE(candidate_id,step);

CREATE VIEW document_review_progress AS
 SELECT c.id,c.project_id,policy.revision AS policy_revision,route.reviewers,
  COALESCE(last_review.step,0) AS reviewed_steps,last_review.reason,last_review.reviewed_at,
  CASE WHEN last_review.outcome IN ('revise','reject') OR last_review.step=cardinality(route.reviewers) THEN last_review.outcome END AS final_outcome,
  CASE WHEN last_review.outcome IS NULL OR last_review.outcome='approve' THEN route.reviewers[COALESCE(last_review.step,0)+1] END AS next_reviewer
 FROM document_candidates c LEFT JOIN document_review_chains policy ON policy.id=c.chain_id
 CROSS JOIN LATERAL (SELECT COALESCE(policy.reviewers,ARRAY[c.reviewer]) AS reviewers) route
 LEFT JOIN LATERAL (SELECT step,outcome,reason,reviewed_at FROM document_candidate_reviews WHERE candidate_id=c.id ORDER BY step DESC LIMIT 1) last_review ON true;

CREATE OR REPLACE FUNCTION validate_document_candidate() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE previous document_candidates%ROWTYPE; issued document_revisions%ROWTYPE; policy document_review_chains%ROWTYPE; person text;
BEGIN
 PERFORM meeting_member_name(NEW.project_id,NEW.actor,true);
 PERFORM pg_advisory_xact_lock_shared(hashtextextended(NEW.project_id::text || NEW.audience,61));
 SELECT * INTO policy FROM document_review_chains WHERE project_id=NEW.project_id AND audience=NEW.audience ORDER BY revision DESC LIMIT 1;
 IF cardinality(policy.reviewers)>0 THEN
  IF policy.id IS DISTINCT FROM NEW.chain_id THEN RAISE EXCEPTION 'Submit against the current approval chain' USING ERRCODE='P0409'; END IF;
  IF NEW.actor=ANY(policy.reviewers) THEN RAISE EXCEPTION 'The submitter cannot review their own document' USING ERRCODE='P0403'; END IF;
  FOREACH person IN ARRAY policy.reviewers LOOP PERFORM meeting_member_name(NEW.project_id,person,true); END LOOP;
  NEW.reviewer:=policy.reviewers[cardinality(policy.reviewers)];
 ELSE
  IF NEW.chain_id IS NOT NULL THEN RAISE EXCEPTION 'Refresh the document approval policy' USING ERRCODE='P0409'; END IF;
  PERFORM meeting_member_name(NEW.project_id,NEW.reviewer,true);
 END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(NEW.project_id::text || NEW.name,1));
 SELECT * INTO previous FROM document_candidates WHERE project_id=NEW.project_id AND name=NEW.name AND audience=NEW.audience ORDER BY attempt DESC LIMIT 1;
 IF NEW.attempt<>COALESCE(previous.attempt,0)+1 THEN RAISE EXCEPTION 'Refresh the candidate history' USING ERRCODE='P0409'; END IF;
 IF EXISTS(SELECT 1 FROM document_review_progress s JOIN members m ON m.project_id=s.project_id AND m.user_id=s.next_reviewer
  WHERE s.id=previous.id AND s.final_outcome IS NULL AND m.role='manager' AND m.revoked_at IS NULL) THEN
  RAISE EXCEPTION 'The outstanding candidate is awaiting review' USING ERRCODE='P0409'; END IF;
 SELECT r.* INTO issued FROM document_revisions r JOIN documents d ON d.id=r.document_id
  WHERE d.project_id=NEW.project_id AND d.name=NEW.name AND d.audience=NEW.audience ORDER BY r.revision DESC LIMIT 1;
 IF COALESCE(issued.revision,0)<>NEW.base_revision OR (issued.revision IS NOT NULL AND (issued.media_type='application/pdf')<>(NEW.media_type='application/pdf')) THEN
  RAISE EXCEPTION 'Issued revision or document format has changed' USING ERRCODE='P0409'; END IF;
 RETURN NEW;
END $$;

CREATE FUNCTION validate_document_review_step() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE candidate document_candidates%ROWTYPE; progress document_review_progress%ROWTYPE;
BEGIN
 SELECT * INTO STRICT candidate FROM document_candidates WHERE id=NEW.candidate_id AND project_id=NEW.project_id FOR UPDATE;
 PERFORM pg_advisory_xact_lock(hashtextextended(candidate.project_id::text || candidate.name,1));
 PERFORM meeting_member_name(NEW.project_id,NEW.actor,true);
 SELECT * INTO STRICT progress FROM document_review_progress WHERE id=candidate.id;
 IF progress.final_outcome IS NOT NULL OR EXISTS(SELECT 1 FROM document_candidates WHERE project_id=NEW.project_id AND name=candidate.name AND audience=candidate.audience AND attempt>candidate.attempt) THEN
  RAISE EXCEPTION 'This submission is closed or superseded' USING ERRCODE='P0409'; END IF;
 IF progress.next_reviewer IS DISTINCT FROM NEW.actor THEN RAISE EXCEPTION 'The current assigned reviewer must decide' USING ERRCODE='P0403'; END IF;
 NEW.step:=progress.reviewed_steps+1;
 RETURN NEW;
END $$;
CREATE TRIGGER validate_review_step BEFORE INSERT ON document_candidate_reviews FOR EACH ROW EXECUTE FUNCTION validate_document_review_step();

CREATE OR REPLACE FUNCTION publish_document_review() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE candidate document_candidates%ROWTYPE; doc_id uuid;
BEGIN
 IF NEW.outcome='approve' AND EXISTS(SELECT 1 FROM document_review_progress WHERE id=NEW.candidate_id AND final_outcome='approve') THEN
  SELECT * INTO STRICT candidate FROM document_candidates WHERE id=NEW.candidate_id;
  INSERT INTO documents(project_id,name,audience) VALUES(NEW.project_id,candidate.name,candidate.audience)
   ON CONFLICT(project_id,name,audience) DO UPDATE SET name=excluded.name RETURNING id INTO doc_id;
  IF (SELECT COALESCE(max(revision),0) FROM document_revisions WHERE document_id=doc_id)<>candidate.base_revision THEN
   RAISE EXCEPTION 'Issued baseline changed' USING ERRCODE='P0409'; END IF;
  INSERT INTO document_revisions(project_id,document_id,revision,digest,object_key,media_type,page_count,actor,approval_candidate_id)
   VALUES(NEW.project_id,doc_id,candidate.base_revision+1,candidate.digest,candidate.object_key,candidate.media_type,candidate.page_count,NEW.actor,candidate.id);
 END IF;
 RETURN NEW;
END $$;
CREATE FUNCTION require_completed_document_chain() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE scope text;
BEGIN
 IF NEW.approval_candidate_id IS NOT NULL THEN
  IF NOT EXISTS(SELECT 1 FROM document_review_progress WHERE id=NEW.approval_candidate_id AND final_outcome='approve') THEN
   RAISE EXCEPTION 'All approval steps must be complete before issue' USING ERRCODE='P0409'; END IF;
 ELSE
  SELECT audience INTO STRICT scope FROM documents WHERE id=NEW.document_id AND project_id=NEW.project_id;
  PERFORM pg_advisory_xact_lock_shared(hashtextextended(NEW.project_id::text || scope,61));
  IF (SELECT cardinality(reviewers) FROM document_review_chains WHERE project_id=NEW.project_id AND audience=scope ORDER BY revision DESC LIMIT 1)>0 THEN
   RAISE EXCEPTION 'Submit this file through Document approvals' USING ERRCODE='P0409'; END IF;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER require_completed_chain BEFORE INSERT ON document_revisions FOR EACH ROW EXECUTE FUNCTION require_completed_document_chain();
