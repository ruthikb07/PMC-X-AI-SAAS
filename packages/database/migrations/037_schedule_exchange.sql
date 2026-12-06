CREATE TABLE schedule_imports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), project_id uuid NOT NULL REFERENCES projects(id),
  actor text NOT NULL REFERENCES "user"(id), operation uuid NOT NULL,
  fingerprint text NOT NULL, source_project uuid NOT NULL, source_digest text NOT NULL,
  network_before text NOT NULL, network_after text NOT NULL, reason text NOT NULL,
  mappings jsonb NOT NULL CHECK(jsonb_typeof(mappings)='object'),
  revisions jsonb NOT NULL CHECK(jsonb_typeof(revisions)='array'),
  recorded_at timestamptz NOT NULL DEFAULT now(), UNIQUE(project_id,actor,operation)
);
CREATE TRIGGER immutable_schedule_import BEFORE UPDATE OR DELETE ON schedule_imports
  FOR EACH ROW EXECUTE FUNCTION deny_change();

-- Check revision order under the existing project lock. Validate relationships
-- after the statement so a batch can move both ends of a dependency together.
CREATE OR REPLACE FUNCTION validate_activity_revision() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended(NEW.project_id::text,31));
  IF NEW.revision<>(SELECT coalesce(max(revision),0)+1 FROM activity_revisions WHERE project_id=NEW.project_id AND code=NEW.code)
  THEN RAISE EXCEPTION 'Activity revision changed' USING ERRCODE='23505'; END IF;
  RETURN NEW;
END $$;
CREATE FUNCTION validate_activity_graph_statement() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF EXISTS(SELECT 1 FROM incoming n WHERE n.code=ANY(n.predecessors)
    OR (SELECT count(DISTINCT pred) FROM unnest(n.predecessors) pred)<>cardinality(n.predecessors)
    OR EXISTS(SELECT 1 FROM unnest(n.predecessors) pred WHERE NOT EXISTS
      (SELECT 1 FROM current_activities a WHERE a.project_id=n.project_id AND a.code=pred)))
  THEN RAISE EXCEPTION 'Invalid project predecessor' USING ERRCODE='23514'; END IF;
  IF EXISTS(WITH RECURSIVE upstream(project_id,root,code) AS
    (SELECT project_id,code,unnest(predecessors) FROM incoming UNION
     SELECT a.project_id,u.root,unnest(a.predecessors) FROM upstream u JOIN current_activities a
       ON (a.project_id,a.code)=(u.project_id,u.code))
    SELECT 1 FROM upstream WHERE code=root)
  THEN RAISE EXCEPTION 'Activity dependencies form a cycle' USING ERRCODE='23514'; END IF;
  IF EXISTS(SELECT 1 FROM current_activities a JOIN current_activities b ON a.project_id=b.project_id AND b.code=ANY(a.predecessors)
    JOIN project_calendars c ON (a.project_id,a.calendar_code,a.calendar_revision)=(c.project_id,c.code,c.revision)
    JOIN project_calendars d ON (b.project_id,b.calendar_code,b.calendar_revision)=(d.project_id,d.code,d.revision)
    WHERE c.time_zone<>d.time_zone AND EXISTS(SELECT 1 FROM incoming n WHERE n.project_id=a.project_id AND n.code IN(a.code,b.code)))
  THEN RAISE EXCEPTION 'Linked activities require the same planning time zone' USING ERRCODE='23514'; END IF;
  RETURN NULL;
END $$;
CREATE TRIGGER check_activity_graph AFTER INSERT ON activity_revisions REFERENCING NEW TABLE AS incoming
  FOR EACH STATEMENT EXECUTE FUNCTION validate_activity_graph_statement();
