CREATE TABLE project_calendars (
  project_id uuid NOT NULL REFERENCES projects(id), code text NOT NULL CHECK(code ~ '^[A-Z0-9][A-Z0-9._-]{0,39}$'),
  revision integer NOT NULL CHECK(revision>0), name text NOT NULL CHECK(length(trim(name)) BETWEEN 1 AND 140),
  time_zone text NOT NULL, working_days smallint[] NOT NULL,
  exceptions jsonb NOT NULL CHECK(jsonb_typeof(exceptions)='array' AND jsonb_array_length(exceptions)<=730),
  reason text NOT NULL CHECK(length(trim(reason)) BETWEEN 1 AND 600), actor text NOT NULL REFERENCES "user"(id),
  operation uuid NOT NULL, fingerprint text NOT NULL, recorded_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(project_id,code,revision), UNIQUE(project_id,actor,operation)
);
CREATE FUNCTION check_project_calendar() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 PERFORM pg_advisory_xact_lock(hashtextextended(NEW.project_id::text,30));
 IF NEW.revision<>(SELECT coalesce(max(revision),0)+1 FROM project_calendars WHERE project_id=NEW.project_id AND code=NEW.code)
 THEN RAISE EXCEPTION 'Stale calendar revision' USING ERRCODE='23505'; END IF;
 IF cardinality(NEW.working_days) NOT BETWEEN 1 AND 7 OR
   (SELECT count(DISTINCT n)<>cardinality(NEW.working_days) OR bool_or(n NOT BETWEEN 1 AND 7) FROM unnest(NEW.working_days) n)
   OR NOT EXISTS(SELECT 1 FROM pg_timezone_names WHERE name=NEW.time_zone)
 THEN RAISE EXCEPTION 'Invalid calendar week or time zone' USING ERRCODE='23514'; END IF;
 IF EXISTS(SELECT 1 FROM jsonb_array_elements(NEW.exceptions) e
   WHERE jsonb_typeof(e->'working') IS DISTINCT FROM 'boolean' OR jsonb_typeof(e->'reason') IS DISTINCT FROM 'string'
   OR length(trim(e->>'reason')) NOT BETWEEN 1 AND 300 OR e->>'date' IS NULL OR e->>'date' !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
   OR to_char((e->>'date')::date,'YYYY-MM-DD')<>e->>'date')
   OR (SELECT count(DISTINCT e->>'date')<>count(*) FROM jsonb_array_elements(NEW.exceptions) e)
 THEN RAISE EXCEPTION 'Invalid or duplicate calendar exception' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER validate_project_calendar BEFORE INSERT ON project_calendars FOR EACH ROW EXECUTE FUNCTION check_project_calendar();
CREATE TRIGGER immutable_project_calendar BEFORE UPDATE OR DELETE ON project_calendars FOR EACH ROW EXECUTE FUNCTION deny_change();

-- Dates are project-local civil dates. Iterating integer days avoids DST-dependent interval arithmetic.
CREATE FUNCTION project_calendar_days(p_project uuid,p_code text,p_revision int,p_from date,p_to date)
RETURNS TABLE(day date,working boolean,exception_reason text) LANGUAGE sql STABLE AS $$
 SELECT p_from+i,coalesce(e.working,extract(isodow FROM p_from+i)::int=ANY(c.working_days)),e.reason
 FROM project_calendars c CROSS JOIN generate_series(0,p_to-p_from) i
 LEFT JOIN LATERAL jsonb_to_recordset(c.exceptions) e(date date,working boolean,reason text) ON e.date=p_from+i
 WHERE c.project_id=p_project AND c.code=p_code AND c.revision=p_revision ORDER BY i
$$;
