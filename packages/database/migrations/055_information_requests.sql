CREATE TABLE information_requests (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 project_id uuid NOT NULL, actor text NOT NULL, respondent text NOT NULL CHECK(actor<>respondent), response_due date NOT NULL,
 reference text NOT NULL CHECK(length(trim(reference)) BETWEEN 1 AND 80),
 subject text NOT NULL CHECK(length(trim(subject)) BETWEEN 1 AND 160),
 question text NOT NULL CHECK(length(trim(question)) BETWEEN 1 AND 4000),
 location_id uuid NOT NULL, package_id uuid NOT NULL, document_id uuid, document_revision integer,
 cost_impact text NOT NULL CHECK(cost_impact IN ('unknown','none_reported','possible')),
 schedule_impact text NOT NULL CHECK(schedule_impact IN ('unknown','none_reported','possible')),
 operation uuid NOT NULL, fingerprint text NOT NULL, recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 UNIQUE(project_id,id), UNIQUE(project_id,actor,operation), CHECK((document_id IS NULL)=(document_revision IS NULL)),
 FOREIGN KEY(project_id,location_id) REFERENCES locations(project_id,id),
 FOREIGN KEY(project_id,package_id) REFERENCES packages(project_id,id),
 FOREIGN KEY(project_id,actor) REFERENCES members, FOREIGN KEY(project_id,respondent) REFERENCES members,
 FOREIGN KEY(project_id,document_id) REFERENCES documents(project_id,id),
 FOREIGN KEY(document_id,document_revision) REFERENCES document_revisions(document_id,revision)
);
CREATE UNIQUE INDEX rfi_project_reference ON information_requests(project_id,lower(trim(reference)));
CREATE TABLE information_request_events (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), project_id uuid NOT NULL, request_id uuid NOT NULL,
 revision integer NOT NULL CHECK(revision>0), action text NOT NULL CHECK(action IN ('reassigned','answered','returned','closed')),
 actor text NOT NULL, note text NOT NULL CHECK(length(trim(note)) BETWEEN 1 AND 4000),
 respondent text, response_due date, document_id uuid, document_revision integer,
 operation uuid NOT NULL, fingerprint text NOT NULL, recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 UNIQUE(request_id,revision), UNIQUE(project_id,actor,operation),
 CHECK((respondent IS NOT NULL)=(action='reassigned') AND (response_due IS NOT NULL)=(action='reassigned')),
 CHECK((document_id IS NULL)=(document_revision IS NULL) AND (document_id IS NULL OR action='answered')),
 FOREIGN KEY(project_id,request_id) REFERENCES information_requests(project_id,id),
 FOREIGN KEY(project_id,actor) REFERENCES members, FOREIGN KEY(project_id,respondent) REFERENCES members,
 FOREIGN KEY(project_id,document_id) REFERENCES documents(project_id,id),
 FOREIGN KEY(document_id,document_revision) REFERENCES document_revisions(document_id,revision)
);
CREATE VIEW information_request_register AS
 SELECT r.*,coalesce(last.revision,0) revision,coalesce(last.action,'open') status,last.actor last_actor,
 coalesce(assignment.respondent,r.respondent) responsible,coalesce(assignment.response_due,r.response_due) due_on
 FROM information_requests r
 LEFT JOIN LATERAL(SELECT revision,actor,action FROM information_request_events WHERE request_id=r.id ORDER BY revision DESC LIMIT 1) last ON true
 LEFT JOIN LATERAL(SELECT respondent,response_due FROM information_request_events WHERE request_id=r.id AND action='reassigned' ORDER BY revision DESC LIMIT 1) assignment ON true;

-- Permit and RFI evidence use the same current-revision locks as document issuance.
ALTER FUNCTION permit_evidence_current(uuid,uuid,integer) RENAME TO require_current_project_document;
CREATE FUNCTION permit_evidence_current(p uuid,doc uuid,rev integer) RETURNS void LANGUAGE sql AS $$
 SELECT require_current_project_document(p,doc,rev);
$$;
CREATE FUNCTION check_rfi_request() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 PERFORM 1 FROM members WHERE project_id=NEW.project_id AND user_id=NEW.actor AND revoked_at IS NULL FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Active project requester required' USING ERRCODE='P0403'; END IF;
 PERFORM 1 FROM members WHERE project_id=NEW.project_id AND user_id=NEW.respondent AND revoked_at IS NULL FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Choose an active respondent' USING ERRCODE='23514'; END IF;
 IF NEW.document_id IS NOT NULL THEN PERFORM require_current_project_document(NEW.project_id,NEW.document_id,NEW.document_revision); END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER validate_rfi_request BEFORE INSERT ON information_requests FOR EACH ROW EXECUTE FUNCTION check_rfi_request();

CREATE FUNCTION check_rfi_event() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE prior information_request_register%ROWTYPE; member_role text;
BEGIN
 PERFORM 1 FROM information_requests WHERE project_id=NEW.project_id AND id=NEW.request_id FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Unknown project RFI' USING ERRCODE='23503'; END IF;
 SELECT * INTO STRICT prior FROM information_request_register WHERE id=NEW.request_id;
 IF NEW.revision<>prior.revision+1 OR prior.status='closed' THEN RAISE EXCEPTION 'Refresh the RFI before recording a decision' USING ERRCODE='P0409'; END IF;
 SELECT role INTO member_role FROM members WHERE project_id=NEW.project_id AND user_id=NEW.actor AND revoked_at IS NULL FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Active project member required' USING ERRCODE='P0403'; END IF;
 CASE NEW.action
 WHEN 'reassigned' THEN
  IF member_role<>'manager' THEN RAISE EXCEPTION 'Only a project manager may reassign an RFI' USING ERRCODE='P0403'; END IF;
  IF prior.status='answered' THEN RAISE EXCEPTION 'Review the submitted answer before reassigning' USING ERRCODE='P0409'; END IF;
  PERFORM 1 FROM members WHERE project_id=NEW.project_id AND user_id=NEW.respondent AND user_id<>prior.actor AND revoked_at IS NULL FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Choose a current respondent other than the requester' USING ERRCODE='23514'; END IF;
 WHEN 'answered' THEN
  IF NEW.actor<>prior.responsible THEN RAISE EXCEPTION 'Only the assigned respondent may answer' USING ERRCODE='P0403'; END IF;
  IF prior.status='answered' THEN RAISE EXCEPTION 'The submitted answer is awaiting review' USING ERRCODE='P0409'; END IF;
  IF NEW.document_id IS NOT NULL THEN PERFORM require_current_project_document(NEW.project_id,NEW.document_id,NEW.document_revision); END IF;
 ELSE
  IF prior.status<>'answered' THEN RAISE EXCEPTION 'An answer must be submitted before review' USING ERRCODE='P0409'; END IF;
  IF NEW.actor=prior.last_actor OR (member_role<>'manager' AND NEW.actor<>prior.actor) THEN
   RAISE EXCEPTION 'The requester or a separate manager must review the answer' USING ERRCODE='P0403'; END IF;
 END CASE;
 RETURN NEW;
END $$;
CREATE TRIGGER validate_rfi_event BEFORE INSERT ON information_request_events FOR EACH ROW EXECUTE FUNCTION check_rfi_event();
CREATE TRIGGER immutable_rfi_requests BEFORE UPDATE OR DELETE ON information_requests FOR EACH ROW EXECUTE FUNCTION deny_change();
CREATE TRIGGER immutable_rfi_events BEFORE UPDATE OR DELETE ON information_request_events FOR EACH ROW EXECUTE FUNCTION deny_change();
