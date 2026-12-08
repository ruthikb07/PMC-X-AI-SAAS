ALTER TABLE activity_revisions
  ADD COLUMN IF NOT EXISTS dependency_links jsonb NOT NULL DEFAULT '[]'::jsonb;

CREATE OR REPLACE VIEW current_activities AS
SELECT DISTINCT ON (project_id, code) *
FROM activity_revisions
ORDER BY project_id, code, revision DESC;

CREATE FUNCTION validate_activity_dependency_links() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  link jsonb;
  seen text[] := '{}'::text[];
  link_code text;
  link_type text;
  link_lag numeric;
  pair text;
BEGIN
  IF jsonb_typeof(NEW.dependency_links) <> 'array' OR jsonb_array_length(NEW.dependency_links) > 200 THEN
    RAISE EXCEPTION 'Invalid dependency links payload' USING ERRCODE = '23514';
  END IF;
  IF jsonb_array_length(NEW.dependency_links) > 0 THEN
    FOR link IN SELECT * FROM jsonb_array_elements(NEW.dependency_links) LOOP
      IF jsonb_typeof(link) <> 'object' THEN
        RAISE EXCEPTION 'Invalid dependency link item' USING ERRCODE = '23514';
      END IF;
      link_code := link->>'code';
      link_type := link->>'type';
      IF link_code IS NULL OR NOT (link_code = ANY(NEW.predecessors)) THEN
        RAISE EXCEPTION 'Dependency link code missing from predecessors' USING ERRCODE = '23514';
      END IF;
      IF link_type NOT IN ('FS', 'SS', 'FF', 'SF') THEN
        RAISE EXCEPTION 'Unsupported dependency type' USING ERRCODE = '23514';
      END IF;
      IF jsonb_typeof(link->'lag') <> 'number' THEN
        RAISE EXCEPTION 'Dependency lag must be numeric' USING ERRCODE = '23514';
      END IF;
      link_lag := (link->>'lag')::numeric;
      IF link_lag <> trunc(link_lag) OR link_lag < -365 OR link_lag > 365 THEN
        RAISE EXCEPTION 'Dependency lag out of range' USING ERRCODE = '23514';
      END IF;
      pair := link_code || ':' || link_type;
      IF pair = ANY(seen) THEN
        RAISE EXCEPTION 'Duplicate dependency relationship' USING ERRCODE = '23514';
      END IF;
      seen := array_append(seen, pair);
    END LOOP;
    IF EXISTS (
      SELECT 1 FROM unnest(NEW.predecessors) p
      WHERE NOT EXISTS (
        SELECT 1 FROM jsonb_array_elements(NEW.dependency_links) el WHERE el->>'code' = p
      )
    ) THEN
      RAISE EXCEPTION 'Every predecessor must appear in dependency_links' USING ERRCODE = '23514';
    END IF;
  END IF;
  RETURN NEW;
END $$;

CREATE TRIGGER check_activity_dependency_links
BEFORE INSERT ON activity_revisions
FOR EACH ROW EXECUTE FUNCTION validate_activity_dependency_links();
