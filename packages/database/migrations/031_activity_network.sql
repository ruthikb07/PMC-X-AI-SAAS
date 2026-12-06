CREATE TABLE activity_revisions (
 project_id uuid NOT NULL REFERENCES projects(id),code text NOT NULL CHECK(code ~ '^[A-Z0-9][A-Z0-9._-]{0,39}$'),
 revision int NOT NULL CHECK(revision>0),name text NOT NULL CHECK(length(trim(name)) BETWEEN 1 AND 140),
 task_id uuid,calendar_code text NOT NULL,calendar_revision int NOT NULL,earliest_start date NOT NULL CHECK(earliest_start BETWEEN '0001-01-01' AND '9999-12-31'),
 duration int NOT NULL CHECK(duration BETWEEN 0 AND 36500),predecessors text[] NOT NULL CHECK(cardinality(predecessors)<=200),
 reason text NOT NULL CHECK(length(trim(reason)) BETWEEN 1 AND 600),actor text NOT NULL REFERENCES "user"(id),
 operation uuid NOT NULL,fingerprint text NOT NULL,recorded_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(project_id,code,revision),UNIQUE(project_id,actor,operation),
 FOREIGN KEY(project_id,calendar_code,calendar_revision) REFERENCES project_calendars(project_id,code,revision),
 FOREIGN KEY(project_id,task_id) REFERENCES tasks(project_id,id)
);
CREATE VIEW current_activities AS SELECT DISTINCT ON(project_id,code) * FROM activity_revisions ORDER BY project_id,code,revision DESC;
CREATE FUNCTION validate_activity_revision() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 PERFORM pg_advisory_xact_lock(hashtextextended(NEW.project_id::text,31));
 IF NEW.revision<>(SELECT coalesce(max(revision),0)+1 FROM activity_revisions WHERE project_id=NEW.project_id AND code=NEW.code)
 THEN RAISE EXCEPTION 'Activity revision changed' USING ERRCODE='23505'; END IF;
 IF (SELECT count(DISTINCT v)<>cardinality(NEW.predecessors) FROM unnest(NEW.predecessors) v)
 OR EXISTS(SELECT 1 FROM unnest(NEW.predecessors) v WHERE NOT EXISTS(SELECT 1 FROM current_activities a WHERE a.project_id=NEW.project_id AND a.code=v))
 OR NEW.code=ANY(NEW.predecessors) THEN RAISE EXCEPTION 'Invalid project predecessor' USING ERRCODE='23514'; END IF;
 IF EXISTS(WITH RECURSIVE upstream(code) AS (SELECT unnest(NEW.predecessors) UNION
     SELECT unnest(a.predecessors) FROM upstream u JOIN current_activities a ON a.project_id=NEW.project_id AND a.code=u.code)
   SELECT 1 FROM upstream WHERE code=NEW.code)
 THEN RAISE EXCEPTION 'Activity dependencies form a cycle' USING ERRCODE='23514'; END IF;
 IF EXISTS(SELECT 1 FROM current_activities a JOIN project_calendars c ON (c.project_id,c.code,c.revision)=(a.project_id,a.calendar_code,a.calendar_revision)
      JOIN project_calendars n ON (n.project_id,n.code,n.revision)=(NEW.project_id,NEW.calendar_code,NEW.calendar_revision)
      WHERE a.project_id=NEW.project_id AND (a.code=ANY(NEW.predecessors) OR NEW.code=ANY(a.predecessors)) AND c.time_zone<>n.time_zone)
 THEN RAISE EXCEPTION 'Linked activities require the same planning time zone' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER check_activity_revision BEFORE INSERT ON activity_revisions FOR EACH ROW EXECUTE FUNCTION validate_activity_revision();
CREATE TRIGGER immutable_activity_revision BEFORE UPDATE OR DELETE ON activity_revisions FOR EACH ROW EXECUTE FUNCTION deny_change();
