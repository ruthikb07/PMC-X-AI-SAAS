CREATE TABLE planning_resources (
 project_id uuid NOT NULL REFERENCES projects(id),code text NOT NULL CHECK(code ~ '^[A-Z0-9][A-Z0-9._-]{0,39}$'),
 revision int NOT NULL CHECK(revision>0),kind text NOT NULL CHECK(kind IN ('crew','equipment')),
 name text NOT NULL CHECK(length(trim(name)) BETWEEN 1 AND 140),time_zone text NOT NULL,
 capacity int NOT NULL CHECK(capacity BETWEEN 0 AND 100000),effective_from date NOT NULL,
 reason text NOT NULL CHECK(length(trim(reason)) BETWEEN 1 AND 600),
 actor text NOT NULL REFERENCES "user"(id), operation uuid NOT NULL,fingerprint text NOT NULL,recorded_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(project_id,code,revision),UNIQUE(project_id,actor,operation)
);
CREATE TABLE planning_allocations (
 project_id uuid NOT NULL, reference text NOT NULL CHECK(reference ~ '^[A-Z0-9][A-Z0-9._-]{0,39}$'),
 revision int NOT NULL CHECK(revision>0),resource text NOT NULL,resource_revision int NOT NULL,
 activity text NOT NULL,activity_revision int NOT NULL,scheduled_start date NOT NULL,scheduled_finish date NOT NULL,
 starts date NOT NULL,ends date NOT NULL CHECK(ends>=starts),quantity int NOT NULL CHECK(quantity BETWEEN 1 AND 100000),
 status text NOT NULL CHECK(status IN ('reserved','released')), work_days date[] NOT NULL,
 reason text NOT NULL CHECK(length(trim(reason)) BETWEEN 1 AND 600),actor text NOT NULL REFERENCES "user"(id),
 operation uuid NOT NULL,fingerprint text NOT NULL,recorded_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(project_id,reference,revision),UNIQUE(project_id,actor,operation),
 FOREIGN KEY(project_id,resource,resource_revision) REFERENCES planning_resources(project_id,code,revision),
 FOREIGN KEY(project_id,activity,activity_revision) REFERENCES activity_revisions(project_id,code,revision),
 CHECK(starts>=scheduled_start AND ends<=scheduled_finish)
);
CREATE VIEW current_planning_allocations AS SELECT DISTINCT ON(project_id,reference) *
 FROM planning_allocations ORDER BY project_id,reference,revision DESC;
CREATE VIEW planning_resource_demand AS SELECT a.project_id,a.resource,d.day,sum(a.quantity)::int AS reserved
 FROM current_planning_allocations a CROSS JOIN LATERAL unnest(a.work_days) d(day)
 WHERE a.status='reserved' GROUP BY a.project_id,a.resource,d.day;
CREATE FUNCTION planning_capacity_days(p uuid,res text,days date[],excluded text)
RETURNS TABLE(day date,capacity int,reserved int,available int) LANGUAGE sql STABLE AS $$
 WITH requested(day) AS (SELECT unnest(days)), usage AS (
 SELECT d.day,sum(a.quantity)::int AS reserved FROM current_planning_allocations a CROSS JOIN LATERAL unnest(a.work_days) d(day)
 JOIN requested want ON want.day=d.day
 WHERE a.project_id=p AND a.resource=res AND a.status='reserved' AND a.reference IS DISTINCT FROM excluded
 AND a.starts<=(SELECT max(day) FROM requested) AND a.ends>=(SELECT min(day) FROM requested) GROUP BY d.day)
 SELECT d.day,coalesce(c.capacity,0),coalesce(u.reserved,0),coalesce(c.capacity,0)-coalesce(u.reserved,0)
 FROM requested d LEFT JOIN usage u USING(day)
 LEFT JOIN LATERAL(SELECT r.capacity FROM planning_resources r WHERE r.project_id=p AND r.code=res AND r.effective_from<=d.day
 ORDER BY r.effective_from DESC,r.revision DESC LIMIT 1)c ON true ORDER BY d.day
$$;
CREATE FUNCTION check_planning_resource() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE prev planning_resources;
BEGIN
 PERFORM pg_advisory_xact_lock(hashtextextended(NEW.project_id::text,31));
 SELECT * INTO prev FROM planning_resources WHERE project_id=NEW.project_id AND code=NEW.code ORDER BY revision DESC LIMIT 1;
 IF NEW.revision<>coalesce(prev.revision,0)+1 THEN RAISE EXCEPTION 'Resource revision changed' USING ERRCODE='23505'; END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_timezone_names WHERE name=NEW.time_zone) OR (prev.revision IS NOT NULL AND
 (NEW.kind<>prev.kind OR NEW.time_zone<>prev.time_zone OR NEW.effective_from<prev.effective_from))
 THEN RAISE EXCEPTION 'Invalid resource identity or effective date' USING ERRCODE='23514'; END IF;
 IF EXISTS(SELECT 1 FROM planning_resource_demand WHERE project_id=NEW.project_id AND resource=NEW.code AND day>=NEW.effective_from AND reserved>NEW.capacity)
 THEN RAISE EXCEPTION 'Capacity is below existing reservations' USING ERRCODE='23505'; END IF;
 RETURN NEW;
END $$;
CREATE FUNCTION check_planning_allocation() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE prev planning_allocations; a activity_revisions; zone text;
BEGIN
 PERFORM pg_advisory_xact_lock(hashtextextended(NEW.project_id::text,31));
 SELECT * INTO prev FROM current_planning_allocations WHERE project_id=NEW.project_id AND reference=NEW.reference;
 IF NEW.revision<>coalesce(prev.revision,0)+1 THEN RAISE EXCEPTION 'Allocation revision changed' USING ERRCODE='23505'; END IF;
 IF prev.status='released' OR (prev.revision IS NOT NULL AND NEW.resource<>prev.resource)
 THEN RAISE EXCEPTION 'Invalid allocation revision' USING ERRCODE='23514'; END IF;
 IF NEW.status='released' THEN
   IF prev.revision IS NULL OR (NEW.resource_revision,NEW.activity,NEW.activity_revision,NEW.scheduled_start,NEW.scheduled_finish,NEW.starts,NEW.ends,NEW.quantity)
     IS DISTINCT FROM (prev.resource_revision,prev.activity,prev.activity_revision,prev.scheduled_start,prev.scheduled_finish,prev.starts,prev.ends,prev.quantity)
   THEN RAISE EXCEPTION 'Release must reference the previous reservation' USING ERRCODE='23514'; END IF;
   NEW.work_days=prev.work_days; RETURN NEW;
 END IF;
 SELECT * INTO STRICT a FROM activity_revisions WHERE (project_id,code,revision)=(NEW.project_id,NEW.activity,NEW.activity_revision);
 SELECT c.time_zone INTO zone FROM project_calendars c WHERE (c.project_id,c.code,c.revision)=(a.project_id,a.calendar_code,a.calendar_revision);
 IF NOT EXISTS(SELECT 1 FROM planning_resources r WHERE (r.project_id,r.code,r.revision)=(NEW.project_id,NEW.resource,NEW.resource_revision) AND r.time_zone=zone)
 THEN RAISE EXCEPTION 'Resource and activity time zones differ' USING ERRCODE='23514'; END IF;
 SELECT array_agg(d.day ORDER BY d.day) INTO NEW.work_days FROM project_calendar_days(a.project_id,a.calendar_code,a.calendar_revision,NEW.starts,NEW.ends)d WHERE d.working;
 IF NEW.work_days IS NULL OR a.duration=0 THEN RAISE EXCEPTION 'Choose working days of a scheduled activity' USING ERRCODE='23514'; END IF;
 IF EXISTS(SELECT 1 FROM planning_capacity_days(NEW.project_id,NEW.resource,NEW.work_days,NEW.reference) WHERE available<NEW.quantity)
 THEN RAISE EXCEPTION 'Insufficient resource capacity' USING ERRCODE='23505'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER validate_planning_resource BEFORE INSERT ON planning_resources FOR EACH ROW EXECUTE FUNCTION check_planning_resource();
CREATE TRIGGER validate_planning_allocation BEFORE INSERT ON planning_allocations FOR EACH ROW EXECUTE FUNCTION check_planning_allocation();
CREATE TRIGGER immutable_planning_resource BEFORE UPDATE OR DELETE ON planning_resources FOR EACH ROW EXECUTE FUNCTION deny_change();
CREATE TRIGGER immutable_planning_allocation BEFORE UPDATE OR DELETE ON planning_allocations FOR EACH ROW EXECUTE FUNCTION deny_change();
