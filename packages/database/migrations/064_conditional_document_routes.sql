ALTER TABLE document_review_chains
 ADD COLUMN route_kind text NOT NULL DEFAULT 'default' CHECK(route_kind IN ('default','initial','revision')),
 DROP CONSTRAINT document_review_chains_project_id_audience_revision_key,
 ADD UNIQUE(project_id,audience,route_kind,revision);

-- An empty override restores the audience default, even if an older override had steps.
CREATE FUNCTION effective_document_route(project uuid, target_audience text, issued_revision integer)
RETURNS SETOF document_review_chains LANGUAGE sql STABLE AS $$
 WITH latest AS (
  SELECT DISTINCT ON (route_kind) p.* FROM document_review_chains p
  WHERE project_id=project AND audience=target_audience
    AND route_kind IN ('default', CASE WHEN issued_revision=0 THEN 'initial' ELSE 'revision' END)
  ORDER BY route_kind,revision DESC
 )
 SELECT * FROM latest WHERE route_kind='default' OR cardinality(reviewers)>0
 ORDER BY (route_kind<>'default') DESC LIMIT 1
$$;

CREATE OR REPLACE FUNCTION validate_document_review_chain() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE person text;
BEGIN
 PERFORM pg_advisory_xact_lock(hashtextextended(NEW.project_id::text || NEW.audience,61));
 PERFORM meeting_member_name(NEW.project_id,NEW.actor,true);
 IF NOT EXISTS(SELECT 1 FROM projects p JOIN companies c ON c.id=p.company_id WHERE p.id=NEW.project_id AND c.owner_id=NEW.actor) THEN
  RAISE EXCEPTION 'Only the organization owner can configure document approval' USING ERRCODE='P0403'; END IF;
 IF NEW.revision<>(SELECT COALESCE(max(revision),0)+1 FROM document_review_chains WHERE project_id=NEW.project_id AND audience=NEW.audience AND route_kind=NEW.route_kind) THEN
  RAISE EXCEPTION 'Refresh the current approval policy' USING ERRCODE='P0409'; END IF;
 IF cardinality(NEW.reviewers)<>(SELECT count(DISTINCT id) FROM unnest(NEW.reviewers) id) THEN
  RAISE EXCEPTION 'Every approval step requires a different reviewer' USING ERRCODE='23514'; END IF;
 FOREACH person IN ARRAY NEW.reviewers LOOP PERFORM meeting_member_name(NEW.project_id,person,true); END LOOP;
 RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION validate_document_candidate() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE previous document_candidates%ROWTYPE; issued document_revisions%ROWTYPE; policy document_review_chains%ROWTYPE; person text;
BEGIN
 PERFORM meeting_member_name(NEW.project_id,NEW.actor,true);
 PERFORM pg_advisory_xact_lock_shared(hashtextextended(NEW.project_id::text || NEW.audience,61));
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
 SELECT * INTO policy FROM effective_document_route(NEW.project_id,NEW.audience,COALESCE(issued.revision,0));
 IF cardinality(policy.reviewers)>0 THEN
  IF policy.id IS DISTINCT FROM NEW.chain_id THEN RAISE EXCEPTION 'Submit against the current approval chain' USING ERRCODE='P0409'; END IF;
  IF NEW.actor=ANY(policy.reviewers) THEN RAISE EXCEPTION 'The submitter cannot review their own document' USING ERRCODE='P0403'; END IF;
  FOREACH person IN ARRAY policy.reviewers LOOP PERFORM meeting_member_name(NEW.project_id,person,true); END LOOP;
  NEW.reviewer:=policy.reviewers[cardinality(policy.reviewers)];
 ELSE
  IF NEW.chain_id IS NOT NULL THEN RAISE EXCEPTION 'Refresh the document approval policy' USING ERRCODE='P0409'; END IF;
  PERFORM meeting_member_name(NEW.project_id,NEW.reviewer,true);
 END IF;
 RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION require_completed_document_chain() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE scope text; base integer;
BEGIN
 IF NEW.approval_candidate_id IS NOT NULL THEN
  IF NOT EXISTS(SELECT 1 FROM document_review_progress WHERE id=NEW.approval_candidate_id AND final_outcome='approve') THEN
   RAISE EXCEPTION 'All approval steps must be complete before issue' USING ERRCODE='P0409'; END IF;
 ELSE
  SELECT audience INTO STRICT scope FROM documents WHERE id=NEW.document_id AND project_id=NEW.project_id;
  PERFORM pg_advisory_xact_lock_shared(hashtextextended(NEW.project_id::text || scope,61));
  SELECT COALESCE(max(revision),0) INTO base FROM document_revisions WHERE document_id=NEW.document_id;
  IF (SELECT cardinality(reviewers) FROM effective_document_route(NEW.project_id,scope,base))>0 THEN
   RAISE EXCEPTION 'Submit this file through Document approvals' USING ERRCODE='P0409'; END IF;
 END IF;
 RETURN NEW;
END $$;
