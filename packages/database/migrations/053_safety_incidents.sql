CREATE TABLE safety_incidents (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), project_id uuid NOT NULL,
 reference text NOT NULL CHECK(length(trim(reference)) BETWEEN 1 AND 80),
 category text NOT NULL CHECK(category IN ('near_miss','injury','property_damage','environmental','other')),
 location_id uuid NOT NULL, package_id uuid NOT NULL, observation_id uuid,
 occurred_at timestamptz NOT NULL, offset_minutes smallint NOT NULL CHECK(offset_minutes BETWEEN -840 AND 840),
 account text NOT NULL CHECK(length(trim(account)) BETWEEN 1 AND 2000),
 actual_impact text NOT NULL CHECK(length(trim(actual_impact)) BETWEEN 1 AND 2000),
 immediate_action text NOT NULL CHECK(length(trim(immediate_action)) BETWEEN 1 AND 2000),
 photo_key text, photo_hash text, actor text NOT NULL, operation uuid NOT NULL, fingerprint text NOT NULL,
 recorded_at timestamptz NOT NULL DEFAULT now(), CHECK(occurred_at<=recorded_at),
 CHECK((photo_key IS NULL)=(photo_hash IS NULL) AND photo_hash ~ '^[0-9a-f]{64}$'),
 CHECK(photo_key IS NULL OR photo_key IN (
  project_id::text||'/'||photo_hash||'.jpg', project_id::text||'/'||photo_hash||'.png',
  'firebase/'||project_id::text||'/'||photo_hash||'.jpg', 'firebase/'||project_id::text||'/'||photo_hash||'.png')),
 UNIQUE(project_id,id), UNIQUE(project_id,actor,operation),
 FOREIGN KEY(project_id,location_id) REFERENCES locations(project_id,id),
 FOREIGN KEY(project_id,package_id) REFERENCES packages(project_id,id),
 FOREIGN KEY(project_id,observation_id) REFERENCES safety_observations(project_id,id),
 FOREIGN KEY(project_id,actor) REFERENCES members(project_id,user_id)
);
CREATE UNIQUE INDEX safety_incident_reference ON safety_incidents(project_id,lower(trim(reference)));
CREATE FUNCTION check_incident_source() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM safety_observations WHERE id=NEW.observation_id AND project_id=NEW.project_id
   AND location_id=NEW.location_id AND package_id=NEW.package_id AND observed_at<=NEW.occurred_at)
 THEN RAISE EXCEPTION 'Related observation must match the incident scope and chronology' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER validate_incident_source BEFORE INSERT ON safety_incidents
 FOR EACH ROW WHEN (NEW.observation_id IS NOT NULL) EXECUTE FUNCTION check_incident_source();

CREATE TABLE safety_incident_events (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), project_id uuid NOT NULL, incident_id uuid NOT NULL,
 revision integer NOT NULL CHECK(revision>0), action text NOT NULL CHECK(action IN ('assigned','investigated','returned','reviewed')),
 note text CHECK(length(trim(note)) BETWEEN 1 AND 2000), investigator text, due_on date,
 findings text CHECK(length(trim(findings)) BETWEEN 1 AND 2000), corrective_action text CHECK(length(trim(corrective_action)) BETWEEN 1 AND 2000),
 document_id uuid, document_revision integer, actor text NOT NULL, operation uuid NOT NULL, fingerprint text NOT NULL,
 recorded_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(incident_id,revision), UNIQUE(project_id,actor,operation),
 FOREIGN KEY(project_id,incident_id) REFERENCES safety_incidents(project_id,id),
 FOREIGN KEY(project_id,investigator) REFERENCES members(project_id,user_id),
 FOREIGN KEY(project_id,actor) REFERENCES members(project_id,user_id),
 FOREIGN KEY(project_id,document_id) REFERENCES documents(project_id,id),
 FOREIGN KEY(document_id,document_revision) REFERENCES document_revisions(document_id,revision),
 CHECK((investigator IS NOT NULL)=(action='assigned') AND (due_on IS NOT NULL)=(action='assigned')),
 CHECK((note IS NULL)=(action='investigated') AND (findings IS NOT NULL)=(action='investigated')
 AND (corrective_action IS NOT NULL)=(action='investigated') AND (document_id IS NOT NULL)=(action='investigated')
 AND (document_revision IS NOT NULL)=(action='investigated'))
);
CREATE VIEW safety_incident_register AS
SELECT i.*,coalesce(e.revision,0) revision,coalesce(e.action,'reported') status,
 e.actor last_actor,a.investigator responsible,a.due_on FROM safety_incidents i
LEFT JOIN LATERAL (SELECT revision,action,actor FROM safety_incident_events
 WHERE incident_id=i.id ORDER BY revision DESC LIMIT 1)e ON true
LEFT JOIN LATERAL (SELECT investigator,due_on FROM safety_incident_events
 WHERE incident_id=i.id AND action='assigned' ORDER BY revision DESC LIMIT 1)a ON true;

CREATE FUNCTION check_incident_event() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE prior safety_incident_register%ROWTYPE; member_role text;
BEGIN
 PERFORM 1 FROM safety_incidents WHERE project_id=NEW.project_id AND id=NEW.incident_id FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Unknown incident' USING ERRCODE='23503'; END IF;
 SELECT * INTO STRICT prior FROM safety_incident_register WHERE id=NEW.incident_id;
 IF NEW.revision<>prior.revision+1 OR prior.status='reviewed' THEN
  RAISE EXCEPTION 'Incident revision changed or review completed' USING ERRCODE='23505';
 END IF;
 SELECT role INTO member_role FROM members WHERE project_id=NEW.project_id AND user_id=NEW.actor AND revoked_at IS NULL FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Active project member required' USING ERRCODE='23514'; END IF;
 IF NEW.action='investigated' THEN
  IF prior.status NOT IN ('assigned','returned') OR prior.responsible IS DISTINCT FROM NEW.actor
   OR NOT EXISTS(SELECT 1 FROM documents WHERE id=NEW.document_id AND project_id=NEW.project_id AND audience='project')
  THEN RAISE EXCEPTION 'Appointed investigator and project evidence required' USING ERRCODE='23514'; END IF;
 ELSE
  IF member_role<>'manager' THEN RAISE EXCEPTION 'Manager required for assignment or review' USING ERRCODE='23514'; END IF;
  IF NEW.action='assigned' THEN
   IF prior.status='investigated' OR NEW.due_on < ((prior.occurred_at AT TIME ZONE 'UTC')+prior.offset_minutes*interval '1 minute')::date THEN
    RAISE EXCEPTION 'Invalid investigation assignment or due date' USING ERRCODE='23514';
   END IF;
   PERFORM 1 FROM members WHERE project_id=NEW.project_id AND user_id=NEW.investigator AND revoked_at IS NULL FOR SHARE;
   IF NOT FOUND THEN RAISE EXCEPTION 'Active investigator required' USING ERRCODE='23514'; END IF;
  ELSIF prior.status<>'investigated' OR NEW.actor=prior.last_actor THEN
   RAISE EXCEPTION 'Independent review of a submitted investigation required' USING ERRCODE='23514';
  END IF;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER validate_incident_event BEFORE INSERT ON safety_incident_events
 FOR EACH ROW EXECUTE FUNCTION check_incident_event();
CREATE TRIGGER immutable_safety_incidents BEFORE UPDATE OR DELETE ON safety_incidents
 FOR EACH ROW EXECUTE FUNCTION deny_change();
CREATE TRIGGER immutable_incident_events BEFORE UPDATE OR DELETE ON safety_incident_events
 FOR EACH ROW EXECUTE FUNCTION deny_change();
