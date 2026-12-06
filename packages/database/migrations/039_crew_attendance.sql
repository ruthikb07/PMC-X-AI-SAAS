CREATE TABLE workforce_roster (
 project_id uuid NOT NULL,code text NOT NULL CHECK(code ~ '^[A-Z0-9][A-Z0-9._-]{0,39}$'),revision int NOT NULL CHECK(revision>0),
 name text NOT NULL CHECK(length(trim(name)) BETWEEN 1 AND 140),crew text NOT NULL,crew_revision int NOT NULL,
 active boolean NOT NULL,effective_from date NOT NULL,reason text NOT NULL CHECK(length(trim(reason)) BETWEEN 1 AND 600),
 actor text NOT NULL REFERENCES "user"(id),operation uuid NOT NULL,fingerprint text NOT NULL,recorded_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(project_id,code,revision),UNIQUE(project_id,code,revision,crew),UNIQUE(project_id,actor,operation),
 FOREIGN KEY(project_id,crew,crew_revision) REFERENCES planning_resources(project_id,code,revision)
);
CREATE TABLE crew_attendance (
 project_id uuid NOT NULL,worker text NOT NULL,work_date date NOT NULL,revision int NOT NULL CHECK(revision>0),
 worker_revision int NOT NULL,crew text NOT NULL,allocation text,allocation_revision int,
 status text NOT NULL CHECK(status IN ('present','absent','void')),minutes int NOT NULL CHECK(minutes BETWEEN 0 AND 1440),
 planned_workers int NOT NULL CHECK(planned_workers>=0),reason text NOT NULL CHECK(length(trim(reason)) BETWEEN 1 AND 600),
 actor text NOT NULL REFERENCES "user"(id),operation uuid NOT NULL,fingerprint text NOT NULL,recorded_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(project_id,worker,work_date,revision),UNIQUE(project_id,actor,operation),
 FOREIGN KEY(project_id,worker,worker_revision,crew) REFERENCES workforce_roster(project_id,code,revision,crew),
 FOREIGN KEY(project_id,allocation,allocation_revision) REFERENCES planning_allocations(project_id,reference,revision),
 CHECK((allocation IS NULL)=(allocation_revision IS NULL)),CHECK((status='present')=(minutes>0))
);
CREATE INDEX attendance_by_project_day ON crew_attendance(project_id,work_date,worker,revision DESC);
CREATE VIEW current_crew_attendance AS SELECT DISTINCT ON(project_id,work_date,worker) *
 FROM crew_attendance ORDER BY project_id,work_date,worker,revision DESC;
CREATE FUNCTION validate_roster_change() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE previous workforce_roster;
BEGIN
 PERFORM pg_advisory_xact_lock(hashtextextended(NEW.project_id::text,31));
 SELECT * INTO previous FROM workforce_roster WHERE project_id=NEW.project_id AND code=NEW.code ORDER BY revision DESC LIMIT 1;
 IF NEW.revision<>coalesce(previous.revision,0)+1 THEN RAISE EXCEPTION 'Roster revision changed' USING ERRCODE='23505'; END IF;
 IF NEW.effective_from<previous.effective_from OR NOT EXISTS(SELECT 1 FROM planning_resources r
   WHERE (r.project_id,r.code,r.revision)=(NEW.project_id,NEW.crew,NEW.crew_revision) AND r.kind='crew' AND r.effective_from<=NEW.effective_from)
 THEN RAISE EXCEPTION 'Invalid crew or roster effective date' USING ERRCODE='23514'; END IF;
 IF EXISTS(SELECT 1 FROM current_crew_attendance a WHERE a.project_id=NEW.project_id AND a.worker=NEW.code
   AND a.work_date>=NEW.effective_from AND a.status<>'void' AND (NOT NEW.active OR a.crew<>NEW.crew))
 THEN RAISE EXCEPTION 'Roster change conflicts with recorded attendance' USING ERRCODE='23505'; END IF;
 RETURN NEW;
END $$;
CREATE FUNCTION validate_attendance_change() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE previous crew_attendance; roster workforce_roster; zone text;
BEGIN
 PERFORM pg_advisory_xact_lock(hashtextextended(NEW.project_id::text,31));
 SELECT * INTO previous FROM current_crew_attendance WHERE project_id=NEW.project_id AND worker=NEW.worker AND work_date=NEW.work_date;
 IF NEW.revision<>coalesce(previous.revision,0)+1 THEN RAISE EXCEPTION 'Attendance revision changed' USING ERRCODE='23505'; END IF;
 SELECT * INTO roster FROM workforce_roster WHERE project_id=NEW.project_id AND code=NEW.worker AND effective_from<=NEW.work_date
 ORDER BY effective_from DESC,revision DESC LIMIT 1;
 IF NEW.status='void' THEN
   IF previous.revision IS NULL OR previous.status='void' OR (NEW.worker_revision,NEW.crew,NEW.allocation,NEW.allocation_revision) IS DISTINCT FROM
      (previous.worker_revision,previous.crew,previous.allocation,previous.allocation_revision)
   THEN RAISE EXCEPTION 'Only a recorded day may be voided' USING ERRCODE='23514'; END IF;
 ELSIF roster.revision IS NULL OR NOT roster.active OR roster.revision<>NEW.worker_revision OR roster.crew<>NEW.crew THEN
   RAISE EXCEPTION 'Worker unavailable for the selected day' USING ERRCODE='23514';
 END IF;
 SELECT time_zone INTO zone FROM planning_resources WHERE project_id=NEW.project_id AND code=NEW.crew ORDER BY revision DESC LIMIT 1;
 IF NEW.work_date>(now() AT TIME ZONE zone)::date THEN RAISE EXCEPTION 'Attendance day is in the future' USING ERRCODE='23514'; END IF;
 IF NEW.allocation IS NOT NULL AND NOT EXISTS(
   SELECT 1 FROM planning_allocations a WHERE (a.project_id,a.reference,a.revision)=(NEW.project_id,NEW.allocation,NEW.allocation_revision)
   AND a.resource=NEW.crew AND a.status='reserved' AND NEW.work_date=ANY(a.work_days) AND
   ( (previous.status<>'void' AND (previous.allocation,previous.allocation_revision)=(a.reference,a.revision)) OR
     EXISTS(SELECT 1 FROM current_planning_allocations c WHERE (c.project_id,c.reference,c.revision)=(a.project_id,a.reference,a.revision))))
 THEN RAISE EXCEPTION 'Invalid reservation for attendance' USING ERRCODE='23514'; END IF;
 SELECT coalesce((SELECT reserved FROM planning_resource_demand WHERE project_id=NEW.project_id AND resource=NEW.crew AND day=NEW.work_date),0)
 INTO NEW.planned_workers;
 RETURN NEW;
END $$;
CREATE TRIGGER check_workforce_roster BEFORE INSERT ON workforce_roster FOR EACH ROW EXECUTE FUNCTION validate_roster_change();
CREATE TRIGGER check_crew_attendance BEFORE INSERT ON crew_attendance FOR EACH ROW EXECUTE FUNCTION validate_attendance_change();
CREATE TRIGGER immutable_workforce_roster BEFORE UPDATE OR DELETE ON workforce_roster FOR EACH ROW EXECUTE FUNCTION deny_change();
CREATE TRIGGER immutable_crew_attendance BEFORE UPDATE OR DELETE ON crew_attendance FOR EACH ROW EXECUTE FUNCTION deny_change();
