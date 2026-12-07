CREATE TABLE document_review_notifications (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 project_id uuid NOT NULL, candidate_id uuid NOT NULL, recipient text NOT NULL,
 step integer NOT NULL CHECK(step BETWEEN 1 AND 12),
 event text NOT NULL CHECK(event IN ('assigned','approve','revise','reject')),
 delivered_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 UNIQUE(candidate_id,step,event), UNIQUE(project_id,recipient,id),
 FOREIGN KEY(project_id,candidate_id) REFERENCES document_candidates(project_id,id),
 FOREIGN KEY(project_id,recipient) REFERENCES members
);
CREATE INDEX review_inbox_by_recipient ON document_review_notifications(project_id,recipient,id DESC);
CREATE TABLE document_review_receipts (
 project_id uuid NOT NULL, recipient text NOT NULL, notification_id bigint PRIMARY KEY,
 read_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 FOREIGN KEY(project_id,recipient,notification_id) REFERENCES document_review_notifications(project_id,recipient,id)
);
CREATE TRIGGER protect_review_notifications BEFORE UPDATE OR DELETE ON document_review_notifications FOR EACH ROW EXECUTE FUNCTION deny_change();
CREATE TRIGGER protect_review_receipts BEFORE UPDATE OR DELETE ON document_review_receipts FOR EACH ROW EXECUTE FUNCTION deny_change();

CREATE FUNCTION notify_document_reviewer() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE candidate uuid; progress document_review_progress%ROWTYPE; recipient text; event text; step_number integer;
BEGIN
 IF TG_TABLE_NAME='document_candidates' THEN candidate:=NEW.id; ELSE candidate:=NEW.candidate_id; END IF;
 SELECT * INTO STRICT progress FROM document_review_progress WHERE id=candidate;
 IF progress.final_outcome IS NULL THEN
  recipient:=progress.next_reviewer; event:='assigned'; step_number:=progress.reviewed_steps+1;
 ELSE
  SELECT actor INTO STRICT recipient FROM document_candidates WHERE id=candidate;
  event:=progress.final_outcome; step_number:=progress.reviewed_steps;
 END IF;
 INSERT INTO document_review_notifications(project_id,candidate_id,recipient,step,event) VALUES(NEW.project_id,candidate,recipient,step_number,event);
 RETURN NEW;
END $$;
CREATE TRIGGER deliver_candidate_assignment AFTER INSERT ON document_candidates FOR EACH ROW EXECUTE FUNCTION notify_document_reviewer();
CREATE TRIGGER deliver_document_decision AFTER INSERT ON document_candidate_reviews FOR EACH ROW EXECUTE FUNCTION notify_document_reviewer();

-- Reconstruct only outstanding assignments at upgrade. Historical reviews should not appear as new alerts.
INSERT INTO document_review_notifications(project_id,candidate_id,recipient,step,event)
 SELECT c.project_id,c.id,v.next_reviewer,v.reviewed_steps+1,'assigned'
 FROM document_candidates c JOIN document_review_progress v ON v.id=c.id
 JOIN members m ON m.project_id=c.project_id AND m.user_id=v.next_reviewer AND m.role='manager' AND m.revoked_at IS NULL
 WHERE v.final_outcome IS NULL AND NOT EXISTS(
  SELECT 1 FROM document_candidates n WHERE n.project_id=c.project_id AND n.name=c.name AND n.audience=c.audience AND n.attempt>c.attempt);
