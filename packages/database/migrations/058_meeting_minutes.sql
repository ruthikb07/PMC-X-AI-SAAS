CREATE TABLE meeting_minutes(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),project_id uuid NOT NULL,actor text NOT NULL,issuer text NOT NULL,
 reference text NOT NULL CHECK(length(trim(reference)) BETWEEN 1 AND 80),title text NOT NULL CHECK(length(trim(title)) BETWEEN 1 AND 160),
 held_on date NOT NULL,minutes text NOT NULL CHECK(length(trim(minutes)) BETWEEN 1 AND 12000),decisions text[] NOT NULL,
 attendee_count integer NOT NULL CHECK(attendee_count BETWEEN 1 AND 100),action_count integer NOT NULL CHECK(action_count BETWEEN 0 AND 100),
 operation uuid NOT NULL,fingerprint text NOT NULL,issued_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 UNIQUE(project_id,id),UNIQUE(project_id,actor,operation),FOREIGN KEY(project_id,actor) REFERENCES members,
 CHECK(cardinality(decisions)<=100)
);
CREATE UNIQUE INDEX meeting_reference ON meeting_minutes(project_id,lower(trim(reference)));
CREATE TABLE meeting_attendees(
 project_id uuid NOT NULL, meeting_id uuid NOT NULL,member_id text NOT NULL,name text NOT NULL,
 PRIMARY KEY(meeting_id,member_id),FOREIGN KEY(project_id,meeting_id) REFERENCES meeting_minutes(project_id,id),FOREIGN KEY(project_id,member_id) REFERENCES members
);
CREATE TABLE meeting_actions(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),project_id uuid NOT NULL,meeting_id uuid NOT NULL,position integer NOT NULL CHECK(position BETWEEN 1 AND 100),
 description text NOT NULL CHECK(length(trim(description)) BETWEEN 1 AND 2000),original_owner text NOT NULL,original_name text NOT NULL,original_due date NOT NULL,
 UNIQUE(project_id,id),UNIQUE(meeting_id,position),FOREIGN KEY(project_id,meeting_id) REFERENCES meeting_minutes(project_id,id),FOREIGN KEY(project_id,original_owner) REFERENCES members
);
CREATE TABLE meeting_action_events(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),project_id uuid NOT NULL,action_id uuid NOT NULL,revision integer NOT NULL CHECK(revision>0),
 actor text NOT NULL,actor_name text NOT NULL,kind text NOT NULL CHECK(kind IN ('update','complete','reassign','reopen')),
 note text NOT NULL CHECK(length(trim(note)) BETWEEN 1 AND 2000),owner text NOT NULL,owner_name text NOT NULL,due date NOT NULL,
 operation uuid NOT NULL,fingerprint text NOT NULL,recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 UNIQUE(action_id,revision),UNIQUE(project_id,actor,operation),FOREIGN KEY(project_id,action_id) REFERENCES meeting_actions(project_id,id),
 FOREIGN KEY(project_id,actor) REFERENCES members, FOREIGN KEY(project_id,owner) REFERENCES members
);
CREATE FUNCTION meeting_member_name(project uuid,member text,manager_only boolean DEFAULT false) RETURNS text LANGUAGE plpgsql AS $$
DECLARE person text;
BEGIN
 SELECT u.name INTO person FROM members m JOIN "user" u ON u.id=m.user_id WHERE m.project_id=project AND m.user_id=member AND m.revoked_at IS NULL
 AND (NOT manager_only OR m.role='manager') FOR SHARE OF m;
 IF NOT FOUND THEN RAISE EXCEPTION 'Current project membership and role required' USING ERRCODE='P0403'; END IF;
 RETURN person;
END $$;
CREATE FUNCTION validate_meeting_minutes() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 NEW.issuer:=meeting_member_name(NEW.project_id,NEW.actor,true);
 IF EXISTS(SELECT 1 FROM unnest(NEW.decisions) d WHERE d IS NULL OR length(trim(d)) NOT BETWEEN 1 AND 2000) THEN
  RAISE EXCEPTION 'Invalid meeting decision' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER check_meeting_minutes BEFORE INSERT ON meeting_minutes FOR EACH ROW EXECUTE FUNCTION validate_meeting_minutes();
CREATE FUNCTION validate_minute_item() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE meeting meeting_minutes%ROWTYPE;
BEGIN
 SELECT * INTO STRICT meeting FROM meeting_minutes WHERE project_id=NEW.project_id AND id=NEW.meeting_id FOR UPDATE;
 IF TG_TABLE_NAME='meeting_attendees' THEN
  IF (SELECT count(*) FROM meeting_attendees WHERE meeting_id=meeting.id)>=meeting.attendee_count THEN RAISE EXCEPTION 'Issued attendee list is sealed' USING ERRCODE='23514'; END IF;
  NEW.name:=meeting_member_name(NEW.project_id,NEW.member_id);
 ELSE
  IF NEW.position>meeting.action_count OR NEW.original_due<meeting.held_on THEN RAISE EXCEPTION 'Invalid action position or due date' USING ERRCODE='23514'; END IF;
  NEW.original_name:=meeting_member_name(NEW.project_id,NEW.original_owner);
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER check_meeting_attendee BEFORE INSERT ON meeting_attendees FOR EACH ROW EXECUTE FUNCTION validate_minute_item();
CREATE TRIGGER check_meeting_action BEFORE INSERT ON meeting_actions FOR EACH ROW EXECUTE FUNCTION validate_minute_item();
CREATE FUNCTION seal_meeting_minutes() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NEW.attendee_count<>(SELECT count(*) FROM meeting_attendees WHERE meeting_id=NEW.id) OR NEW.action_count<>(SELECT count(*) FROM meeting_actions WHERE meeting_id=NEW.id) THEN
 RAISE EXCEPTION 'Incomplete meeting minutes' USING ERRCODE='23514'; END IF; RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER seal_minutes AFTER INSERT ON meeting_minutes DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION seal_meeting_minutes();
CREATE VIEW meeting_action_register AS
 SELECT a.*,coalesce(e.owner,a.original_owner) owner,coalesce(e.owner_name,a.original_name) owner_name,coalesce(e.due,a.original_due) due,
 coalesce(e.revision,0) revision,coalesce(e.kind='complete',false) closed
 FROM meeting_actions a LEFT JOIN LATERAL (SELECT v.* FROM meeting_action_events v WHERE v.action_id=a.id ORDER BY revision DESC LIMIT 1) e ON true;
CREATE FUNCTION validate_meeting_followup() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE current_action meeting_action_register%ROWTYPE; meeting_date date;
BEGIN
 PERFORM 1 FROM meeting_actions WHERE project_id=NEW.project_id AND id=NEW.action_id FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Unknown project action' USING ERRCODE='23503'; END IF;
 SELECT * INTO STRICT current_action FROM meeting_action_register WHERE id=NEW.action_id;
 NEW.actor_name:=meeting_member_name(NEW.project_id,NEW.actor,NEW.kind IN ('reassign','reopen'));
 IF NEW.kind IN ('update','complete') AND NEW.actor<>current_action.owner THEN RAISE EXCEPTION 'Only the assigned owner can report on this action' USING ERRCODE='P0403'; END IF;
 IF NEW.revision<>current_action.revision+1 OR current_action.closed<>(NEW.kind='reopen') THEN RAISE EXCEPTION 'Action changed. Refresh the meeting before continuing' USING ERRCODE='P0409'; END IF;
 IF NEW.kind='reassign' THEN
  NEW.owner_name:=meeting_member_name(NEW.project_id,NEW.owner);
  SELECT held_on INTO meeting_date FROM meeting_minutes WHERE id=current_action.meeting_id;
  IF NEW.due<meeting_date OR (NEW.owner=current_action.owner AND NEW.due=current_action.due) THEN RAISE EXCEPTION 'Choose a new owner or deadline on or after the meeting' USING ERRCODE='23514'; END IF;
 ELSE
  NEW.owner:=current_action.owner;NEW.owner_name:=current_action.owner_name;NEW.due:=current_action.due;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER check_meeting_event BEFORE INSERT ON meeting_action_events FOR EACH ROW EXECUTE FUNCTION validate_meeting_followup();
CREATE TRIGGER immutable_meeting_minutes BEFORE UPDATE OR DELETE ON meeting_minutes FOR EACH ROW EXECUTE FUNCTION deny_change();
CREATE TRIGGER immutable_meeting_attendees BEFORE UPDATE OR DELETE ON meeting_attendees FOR EACH ROW EXECUTE FUNCTION deny_change();
CREATE TRIGGER immutable_meeting_actions BEFORE UPDATE OR DELETE ON meeting_actions FOR EACH ROW EXECUTE FUNCTION deny_change();
CREATE TRIGGER immutable_meeting_events BEFORE UPDATE OR DELETE ON meeting_action_events FOR EACH ROW EXECUTE FUNCTION deny_change();
