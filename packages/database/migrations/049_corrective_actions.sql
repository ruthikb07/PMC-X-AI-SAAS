CREATE TABLE corrective_actions (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), project_id uuid NOT NULL, case_id uuid NOT NULL,
 reference text NOT NULL CHECK(length(trim(reference)) BETWEEN 1 AND 80),
 cause text NOT NULL CHECK(length(trim(cause)) BETWEEN 1 AND 2000),
 remedy text NOT NULL CHECK(length(trim(remedy)) BETWEEN 1 AND 2000),
 criterion text NOT NULL CHECK(length(trim(criterion)) BETWEEN 1 AND 2000),
 assignee text NOT NULL, due_on date NOT NULL, actor text NOT NULL, operation uuid NOT NULL,
 fingerprint text NOT NULL, recorded_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(project_id,id), UNIQUE(project_id,actor,operation),
 FOREIGN KEY(project_id,case_id) REFERENCES nonconformances(project_id,id),
 FOREIGN KEY(project_id,assignee) REFERENCES members(project_id,user_id),
 FOREIGN KEY(project_id,actor) REFERENCES members(project_id,user_id)
);
CREATE UNIQUE INDEX corrective_reference ON corrective_actions(project_id,lower(trim(reference)));
CREATE TABLE corrective_action_events (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), project_id uuid NOT NULL, plan_id uuid NOT NULL,
 revision int NOT NULL CHECK(revision>0), action text NOT NULL CHECK(action IN ('assigned','implemented','returned','effective')),
 reason text NOT NULL CHECK(length(trim(reason)) BETWEEN 1 AND 2000),
 assignee text, due_on date, document_id uuid, document_revision int, actor text NOT NULL,
 operation uuid NOT NULL, fingerprint text NOT NULL, recorded_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(project_id,plan_id,revision), UNIQUE(project_id,actor,operation),
 FOREIGN KEY(project_id,plan_id) REFERENCES corrective_actions(project_id,id),
 FOREIGN KEY(project_id,assignee) REFERENCES members(project_id,user_id),
 FOREIGN KEY(project_id,actor) REFERENCES members(project_id,user_id),
 FOREIGN KEY(project_id,document_id) REFERENCES documents(project_id,id),
 FOREIGN KEY(document_id,document_revision) REFERENCES document_revisions(document_id,revision),
 CHECK((assignee IS NOT NULL)=(action='assigned') AND (due_on IS NOT NULL)=(action='assigned')),
 CHECK((document_id IS NOT NULL)=(action IN ('implemented','effective')) AND
       (document_revision IS NOT NULL)=(action IN ('implemented','effective')))
);
CREATE VIEW corrective_action_register AS
SELECT p.*,coalesce(a.assignee,p.assignee) responsible,coalesce(a.due_on,p.due_on) current_due,
 coalesce(e.revision,0) revision,coalesce(e.action,'planned') status,e.actor last_actor
FROM corrective_actions p
LEFT JOIN LATERAL (SELECT revision,action,actor FROM corrective_action_events
 WHERE project_id=p.project_id AND plan_id=p.id ORDER BY revision DESC LIMIT 1)e ON true
LEFT JOIN LATERAL (SELECT assignee,due_on FROM corrective_action_events
 WHERE project_id=p.project_id AND plan_id=p.id AND action='assigned' ORDER BY revision DESC LIMIT 1)a ON true;
CREATE FUNCTION check_corrective_assignment(p uuid,c uuid,who text,due date) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
 PERFORM 1 FROM members WHERE project_id=p AND user_id=who AND revoked_at IS NULL FOR SHARE;
 IF NOT FOUND OR NOT EXISTS(SELECT 1 FROM nonconformance_case_sources WHERE project_id=p AND case_id=c AND observed_on<=due)
 THEN RAISE EXCEPTION 'Invalid action owner, source case or target date' USING ERRCODE='23514'; END IF;
END $$;
CREATE FUNCTION check_corrective_plan() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 PERFORM 1 FROM members WHERE project_id=NEW.project_id AND user_id=NEW.actor AND role='manager' AND revoked_at IS NULL FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Manager required to assign corrective work' USING ERRCODE='23514'; END IF;
 PERFORM check_corrective_assignment(NEW.project_id,NEW.case_id,NEW.assignee,NEW.due_on);
 RETURN NEW;
END $$;
CREATE FUNCTION check_corrective_event() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE p corrective_action_register%ROWTYPE; member_role text;
BEGIN
 PERFORM 1 FROM corrective_actions WHERE project_id=NEW.project_id AND id=NEW.plan_id FOR UPDATE;
 SELECT * INTO STRICT p FROM corrective_action_register WHERE project_id=NEW.project_id AND id=NEW.plan_id;
 SELECT role INTO member_role FROM members WHERE project_id=NEW.project_id AND user_id=NEW.actor AND revoked_at IS NULL FOR SHARE;
 IF member_role IS NULL OR NEW.revision<>p.revision+1 OR p.status='effective'
 OR ((p.status='implemented')<>(NEW.action IN ('returned','effective')))
 OR (NEW.action='implemented' AND NEW.actor<>p.responsible)
 OR (NEW.action<>'implemented' AND member_role<>'manager')
 OR (NEW.action IN ('returned','effective') AND NEW.actor=p.last_actor)
 THEN RAISE EXCEPTION 'Invalid corrective action transition or authority' USING ERRCODE='23514'; END IF;
 IF NEW.action='assigned' THEN
  PERFORM check_corrective_assignment(NEW.project_id,p.case_id,NEW.assignee,NEW.due_on);
 END IF;
 IF NEW.document_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM documents WHERE project_id=NEW.project_id AND id=NEW.document_id AND audience='project')
 THEN RAISE EXCEPTION 'Choose project-visible evidence' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER valid_corrective_plan BEFORE INSERT ON corrective_actions FOR EACH ROW EXECUTE FUNCTION check_corrective_plan();
CREATE TRIGGER valid_corrective_event BEFORE INSERT ON corrective_action_events FOR EACH ROW EXECUTE FUNCTION check_corrective_event();
CREATE TRIGGER immutable_corrective_actions BEFORE UPDATE OR DELETE ON corrective_actions FOR EACH ROW EXECUTE FUNCTION deny_change();
CREATE TRIGGER immutable_corrective_events BEFORE UPDATE OR DELETE ON corrective_action_events FOR EACH ROW EXECUTE FUNCTION deny_change();
