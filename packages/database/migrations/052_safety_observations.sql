CREATE TABLE safety_observations (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 project_id uuid NOT NULL, location_id uuid NOT NULL, package_id uuid NOT NULL,
 observed_at timestamptz NOT NULL, observed_offset_minutes smallint NOT NULL CHECK(observed_offset_minutes BETWEEN -840 AND 840),
 hazard text NOT NULL CHECK(length(trim(hazard)) BETWEEN 1 AND 2000),
 severity text NOT NULL CHECK(severity IN ('low','moderate','high','critical')),
 immediate_action text NOT NULL CHECK(length(trim(immediate_action)) BETWEEN 1 AND 2000),
 photo_key text, photo_hash text, actor text NOT NULL, operation uuid NOT NULL, fingerprint text NOT NULL,
 recorded_at timestamptz NOT NULL DEFAULT now(), CHECK(observed_at<=recorded_at),
 CHECK((photo_key IS NULL)=(photo_hash IS NULL) AND photo_hash ~ '^[0-9a-f]{64}$'),
 CHECK(photo_key IS NULL OR photo_key IN (
  project_id::text||'/'||photo_hash||'.jpg', project_id::text||'/'||photo_hash||'.png',
  'firebase/'||project_id::text||'/'||photo_hash||'.jpg', 'firebase/'||project_id::text||'/'||photo_hash||'.png')),
 UNIQUE(project_id,id), UNIQUE(project_id,actor,operation),
 FOREIGN KEY(project_id,location_id) REFERENCES locations(project_id,id),
 FOREIGN KEY(project_id,package_id) REFERENCES packages(project_id,id),
 FOREIGN KEY(project_id,actor) REFERENCES members(project_id,user_id)
);
CREATE TABLE safety_observation_events (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), project_id uuid NOT NULL, observation_id uuid NOT NULL,
 revision integer NOT NULL CHECK(revision>0), action text NOT NULL CHECK(action IN ('assigned','responded','returned','reviewed')),
 note text NOT NULL CHECK(length(trim(note)) BETWEEN 1 AND 2000), assignee text, due_on date,
 document_id uuid, document_revision integer, actor text NOT NULL, operation uuid NOT NULL, fingerprint text NOT NULL,
 recorded_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(observation_id,revision), UNIQUE(project_id,actor,operation),
 FOREIGN KEY(project_id,observation_id) REFERENCES safety_observations(project_id,id),
 FOREIGN KEY(project_id,assignee) REFERENCES members(project_id,user_id),
 FOREIGN KEY(project_id,actor) REFERENCES members(project_id,user_id),
 FOREIGN KEY(project_id,document_id) REFERENCES documents(project_id,id),
 FOREIGN KEY(document_id,document_revision) REFERENCES document_revisions(document_id,revision),
 CHECK((assignee IS NOT NULL)=(action='assigned') AND (due_on IS NOT NULL)=(action='assigned')),
 CHECK((document_id IS NOT NULL)=(action='responded') AND (document_revision IS NOT NULL)=(action='responded'))
);
CREATE VIEW safety_observation_register AS
SELECT o.*,coalesce(e.revision,0) revision,coalesce(e.action,'reported') status,
 e.actor last_actor,a.assignee responsible,a.due_on
FROM safety_observations o
LEFT JOIN LATERAL (SELECT revision,action,actor FROM safety_observation_events
 WHERE observation_id=o.id ORDER BY revision DESC LIMIT 1)e ON true
LEFT JOIN LATERAL (SELECT assignee,due_on FROM safety_observation_events
 WHERE observation_id=o.id AND action='assigned' ORDER BY revision DESC LIMIT 1)a ON true;

CREATE FUNCTION check_safety_follow_up() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE prior safety_observation_register%ROWTYPE; member_role text;
BEGIN
 PERFORM 1 FROM safety_observations WHERE project_id=NEW.project_id AND id=NEW.observation_id FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Unknown observation' USING ERRCODE='23503'; END IF;
 SELECT * INTO STRICT prior FROM safety_observation_register WHERE id=NEW.observation_id;
 IF NEW.revision<>prior.revision+1 OR prior.status='reviewed' THEN
  RAISE EXCEPTION 'Observation revision changed or already reviewed' USING ERRCODE='23505';
 END IF;
 SELECT role INTO member_role FROM members WHERE project_id=NEW.project_id AND user_id=NEW.actor AND revoked_at IS NULL FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Active project member required' USING ERRCODE='23514'; END IF;
 IF NEW.action='responded' THEN
  IF prior.status NOT IN ('assigned','returned') OR prior.responsible IS DISTINCT FROM NEW.actor
   OR NOT EXISTS(SELECT 1 FROM documents WHERE id=NEW.document_id AND project_id=NEW.project_id AND audience='project')
  THEN RAISE EXCEPTION 'Assigned responder and project evidence required' USING ERRCODE='23514'; END IF;
 ELSE
  IF member_role<>'manager' THEN RAISE EXCEPTION 'Manager required for follow-up' USING ERRCODE='23514'; END IF;
  IF NEW.action='assigned' THEN
   IF prior.status='responded' OR NEW.due_on < ((prior.observed_at AT TIME ZONE 'UTC')+prior.observed_offset_minutes*interval '1 minute')::date THEN
    RAISE EXCEPTION 'Invalid assignment or due date' USING ERRCODE='23514';
   END IF;
   PERFORM 1 FROM members WHERE project_id=NEW.project_id AND user_id=NEW.assignee AND revoked_at IS NULL FOR SHARE;
   IF NOT FOUND THEN RAISE EXCEPTION 'Active assignee required' USING ERRCODE='23514'; END IF;
  ELSIF prior.status<>'responded' OR NEW.actor=prior.last_actor THEN
   RAISE EXCEPTION 'Independent review of a submitted response required' USING ERRCODE='23514';
  END IF;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER validate_safety_follow_up BEFORE INSERT ON safety_observation_events
 FOR EACH ROW EXECUTE FUNCTION check_safety_follow_up();
CREATE TRIGGER immutable_safety_observations BEFORE UPDATE OR DELETE ON safety_observations
 FOR EACH ROW EXECUTE FUNCTION deny_change();
CREATE TRIGGER immutable_safety_follow_up BEFORE UPDATE OR DELETE ON safety_observation_events
 FOR EACH ROW EXECUTE FUNCTION deny_change();
