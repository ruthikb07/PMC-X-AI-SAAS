ALTER TABLE projects ADD COLUMN reporting_timezone text;

WITH zones AS MATERIALIZED (SELECT name FROM pg_timezone_names),
calendar_zones AS (
  SELECT project_id, min(time_zone) AS name
  FROM project_calendars GROUP BY project_id
  HAVING count(DISTINCT time_zone) = 1
)
UPDATE projects p SET reporting_timezone = coalesce(
  (SELECT z.name FROM calendar_zones c JOIN zones z USING (name) WHERE c.project_id = p.id),
  (SELECT z.name FROM current_organization_settings s JOIN zones z ON z.name = s.timezone
   WHERE s.company_id = p.company_id),
  'UTC'
);

ALTER TABLE projects ALTER COLUMN reporting_timezone SET DEFAULT 'UTC',
                     ALTER COLUMN reporting_timezone SET NOT NULL;

CREATE FUNCTION validate_project_reporting_timezone() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (SELECT FROM pg_timezone_names WHERE name = NEW.reporting_timezone) THEN
    RAISE EXCEPTION 'Unknown project reporting timezone' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER validate_reporting_timezone BEFORE INSERT OR UPDATE OF reporting_timezone ON projects
FOR EACH ROW EXECUTE FUNCTION validate_project_reporting_timezone();
