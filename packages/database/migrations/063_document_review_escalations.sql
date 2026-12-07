ALTER TABLE document_review_chains
 ADD COLUMN deadline_minutes integer,
 ADD COLUMN escalation_recipient text,
 ADD FOREIGN KEY(project_id,escalation_recipient) REFERENCES members(project_id,user_id),
 ADD CHECK ((deadline_minutes IS NULL AND escalation_recipient IS NULL) OR
   (deadline_minutes IS NOT NULL AND deadline_minutes BETWEEN 1 AND 525600 AND escalation_recipient IS NOT NULL AND cardinality(reviewers)>0));

CREATE FUNCTION check_review_escalation_recipient() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NEW.escalation_recipient IS NOT NULL THEN
  PERFORM meeting_member_name(NEW.project_id,NEW.escalation_recipient,true);
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER check_escalation_recipient BEFORE INSERT ON document_review_chains FOR EACH ROW EXECUTE FUNCTION check_review_escalation_recipient();

ALTER TABLE document_review_notifications DROP CONSTRAINT document_review_notifications_event_check,
 ADD CHECK(event IN ('assigned','approve','revise','reject','overdue')),
 ADD COLUMN due_at timestamptz,
 ADD CHECK(event<>'overdue' OR due_at IS NOT NULL);

CREATE FUNCTION stamp_review_deadline() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NEW.event='assigned' THEN
  SELECT NEW.delivered_at+make_interval(mins=>p.deadline_minutes) INTO NEW.due_at
  FROM document_candidates c JOIN document_review_chains p ON p.id=c.chain_id
  WHERE c.id=NEW.candidate_id AND c.project_id=NEW.project_id AND p.deadline_minutes IS NOT NULL;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER stamp_review_assignment BEFORE INSERT ON document_review_notifications FOR EACH ROW EXECUTE FUNCTION stamp_review_deadline();
CREATE INDEX pending_review_deadlines ON document_review_notifications(due_at,id) WHERE event='assigned' AND due_at IS NOT NULL;

CREATE VIEW pending_document_escalations AS
 SELECT n.id,n.project_id,n.candidate_id,n.step,n.due_at,p.escalation_recipient
 FROM document_review_notifications n JOIN document_candidates c ON c.id=n.candidate_id
 JOIN document_review_chains p ON p.id=c.chain_id
 JOIN members recipient ON recipient.project_id=n.project_id AND recipient.user_id=p.escalation_recipient
 JOIN document_review_progress s ON s.id=c.id
 WHERE n.event='assigned' AND n.due_at IS NOT NULL AND recipient.role='manager' AND recipient.revoked_at IS NULL
  AND s.next_reviewer=n.recipient AND s.reviewed_steps+1=n.step AND s.final_outcome IS NULL
  AND NOT EXISTS(SELECT 1 FROM document_candidates newer WHERE newer.project_id=c.project_id AND newer.name=c.name AND newer.audience=c.audience AND newer.attempt>c.attempt)
  AND NOT EXISTS(SELECT 1 FROM document_review_notifications old WHERE old.candidate_id=c.id AND old.step=n.step AND old.event='overdue');

CREATE FUNCTION deliver_overdue_document_reviews(batch_size integer DEFAULT 100) RETURNS integer LANGUAGE plpgsql AS $$
DECLARE item record; inserted integer; delivered integer:=0;
BEGIN
 IF batch_size IS NULL OR batch_size NOT BETWEEN 1 AND 1000 THEN RAISE EXCEPTION 'Invalid escalation batch size' USING ERRCODE='23514'; END IF;
 FOR item IN SELECT id,project_id FROM pending_document_escalations WHERE due_at<=statement_timestamp() ORDER BY due_at,id LOOP
  -- Review, submission and membership transactions take the same per-project lock.
  -- Refresh eligibility after taking it. A busy project is retried on a later pass.
  IF pg_try_advisory_xact_lock(hashtextextended(item.project_id::text,9)) THEN
   INSERT INTO document_review_notifications(project_id,candidate_id,recipient,step,event,due_at)
    SELECT project_id,candidate_id,escalation_recipient,step,'overdue',due_at FROM pending_document_escalations
    WHERE id=item.id AND due_at<=statement_timestamp()
    ON CONFLICT(candidate_id,step,event) DO NOTHING;
   GET DIAGNOSTICS inserted=ROW_COUNT;
   delivered:=delivered+inserted;
   EXIT WHEN delivered>=batch_size;
  END IF;
 END LOOP;
 RETURN delivered;
END $$;
