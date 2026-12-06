CREATE TABLE equipment_assets (
 project_id uuid NOT NULL REFERENCES projects(id), asset text NOT NULL CHECK(asset ~ '^[A-Z0-9][A-Z0-9._-]{0,39}$'),
 revision integer NOT NULL CHECK(revision>0), name text NOT NULL CHECK(length(trim(name)) BETWEEN 1 AND 140),
 pool text NOT NULL,pool_revision integer NOT NULL,effective_on date NOT NULL,active boolean NOT NULL,
 reason text NOT NULL CHECK(length(trim(reason)) BETWEEN 1 AND 600),actor text NOT NULL REFERENCES "user"(id),
 operation uuid NOT NULL,fingerprint text NOT NULL, recorded_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(project_id,asset,revision), UNIQUE(project_id,asset,revision,pool), UNIQUE(project_id,actor,operation),
 FOREIGN KEY(project_id,pool,pool_revision) REFERENCES planning_resources(project_id,code,revision)
);
CREATE TABLE equipment_shifts (
 project_id uuid NOT NULL, reference text NOT NULL CHECK(reference ~ '^[A-Z0-9][A-Z0-9._-]{0,39}$'),revision integer NOT NULL CHECK(revision>0),
 asset text NOT NULL,asset_revision integer NOT NULL,pool text NOT NULL, work_date date NOT NULL,
 start_minute integer NOT NULL CHECK(start_minute BETWEEN 0 AND 1439), end_minute integer NOT NULL CHECK(end_minute BETWEEN 0 AND 1440),
 start_offset integer, end_offset integer, started_at timestamptz NOT NULL, ended_at timestamptz NOT NULL,
 running integer NOT NULL CHECK(running>=0), idle integer NOT NULL CHECK(idle>=0),down integer NOT NULL CHECK(down>=0),
 downtime_reason text NOT NULL CHECK(length(downtime_reason)<=600 AND ((down>0)=(length(trim(downtime_reason))>0))),
 booking text,booking_revision integer,voided boolean NOT NULL,
 reason text NOT NULL CHECK(length(trim(reason)) BETWEEN 1 AND 600),actor text NOT NULL REFERENCES "user"(id),
 operation uuid NOT NULL,fingerprint text NOT NULL,recorded_at timestamptz NOT NULL DEFAULT now(),
 CONSTRAINT shift_elapsed_matches_categories CHECK(ended_at>started_at AND ended_at-started_at=(running+idle+down)*interval '1 minute'), CHECK((booking IS NULL)=(booking_revision IS NULL)),
 PRIMARY KEY(project_id,reference,revision), UNIQUE(project_id,actor,operation),
 FOREIGN KEY(project_id,asset,asset_revision,pool) REFERENCES equipment_assets(project_id,asset,revision,pool),
 FOREIGN KEY(project_id,booking,booking_revision) REFERENCES planning_allocations(project_id,reference,revision)
);
CREATE INDEX equipment_asset_day ON equipment_shifts(project_id,asset,work_date);
CREATE VIEW current_equipment_shifts AS SELECT DISTINCT ON(project_id,reference) * FROM equipment_shifts
 ORDER BY project_id,reference,revision DESC;
CREATE FUNCTION check_equipment_asset() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE prior equipment_assets;
BEGIN
 PERFORM pg_advisory_xact_lock(hashtextextended(NEW.project_id::text,31));
 SELECT * INTO prior FROM equipment_assets WHERE project_id=NEW.project_id AND asset=NEW.asset ORDER BY revision DESC LIMIT 1;
 IF NEW.revision<>coalesce(prior.revision,0)+1 THEN RAISE EXCEPTION 'Asset changed; refresh the register' USING ERRCODE='23505'; END IF;
 IF NEW.effective_on<prior.effective_on OR NOT EXISTS(SELECT 1 FROM planning_resources p WHERE
 (p.project_id,p.code,p.revision)=(NEW.project_id,NEW.pool,NEW.pool_revision) AND kind='equipment' AND effective_from<=NEW.effective_on)
 THEN RAISE EXCEPTION 'Select equipment capacity effective on the roster date' USING ERRCODE='23514'; END IF;
 IF EXISTS(SELECT 1 FROM current_equipment_shifts s WHERE s.project_id=NEW.project_id AND s.asset=NEW.asset AND NOT s.voided
 AND s.work_date>=NEW.effective_on AND (NOT NEW.active OR s.pool<>NEW.pool))
 THEN RAISE EXCEPTION 'Asset change conflicts with recorded shifts' USING ERRCODE='23505'; END IF;
 RETURN NEW;
END $$;
CREATE FUNCTION check_equipment_shift() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE prior equipment_shifts; roster equipment_assets; zone text; wall_start timestamp; wall_end timestamp;
BEGIN
 PERFORM pg_advisory_xact_lock(hashtextextended(NEW.project_id::text,31));
 SELECT * INTO prior FROM current_equipment_shifts WHERE project_id=NEW.project_id AND reference=NEW.reference;
 IF NEW.revision<>coalesce(prior.revision,0)+1 THEN RAISE EXCEPTION 'Shift changed; refresh the register' USING ERRCODE='23505'; END IF;
 IF prior.revision IS NOT NULL AND (prior.asset,prior.work_date)<>(NEW.asset,NEW.work_date)
 THEN RAISE EXCEPTION 'Void and re-enter a different asset or work date' USING ERRCODE='23514'; END IF;
 IF NEW.voided THEN
  IF prior.revision IS NULL OR prior.voided OR (prior.asset_revision,prior.pool,prior.start_minute,prior.end_minute,prior.running,prior.idle,prior.down,prior.downtime_reason,prior.booking,prior.booking_revision)
    IS DISTINCT FROM (NEW.asset_revision,NEW.pool,NEW.start_minute,NEW.end_minute,NEW.running,NEW.idle,NEW.down,NEW.downtime_reason,NEW.booking,NEW.booking_revision)
  THEN RAISE EXCEPTION 'Void the original effective shift' USING ERRCODE='23514'; END IF;
  NEW.started_at=prior.started_at; NEW.ended_at=prior.ended_at; NEW.start_offset=prior.start_offset; NEW.end_offset=prior.end_offset; RETURN NEW;
 END IF;
 SELECT * INTO roster FROM equipment_assets WHERE project_id=NEW.project_id AND asset=NEW.asset AND effective_on<=NEW.work_date ORDER BY effective_on DESC,revision DESC LIMIT 1;
 IF roster.revision IS NULL OR (roster.revision,roster.active)<>(NEW.asset_revision,true)
 THEN RAISE EXCEPTION 'Asset availability changed' USING ERRCODE='23505'; END IF;
 SELECT time_zone INTO zone FROM planning_resources
 WHERE (project_id,code,revision)=(roster.project_id,roster.pool,roster.pool_revision);
 wall_start=NEW.work_date+NEW.start_minute*interval '1 minute';
 wall_end=NEW.work_date+NEW.end_minute*interval '1 minute';
 NEW.started_at=CASE WHEN NEW.start_offset IS NULL THEN wall_start AT TIME ZONE zone ELSE (wall_start-NEW.start_offset*interval '1 minute') AT TIME ZONE 'UTC' END;
 NEW.ended_at=CASE WHEN NEW.end_offset IS NULL THEN wall_end AT TIME ZONE zone ELSE (wall_end-NEW.end_offset*interval '1 minute') AT TIME ZONE 'UTC' END;
 IF NEW.started_at AT TIME ZONE zone<>wall_start OR NEW.ended_at AT TIME ZONE zone<>wall_end
 THEN RAISE EXCEPTION 'Clock time or UTC offset is invalid for this equipment time zone' USING ERRCODE='P4002'; END IF;
 NEW.start_offset=extract(epoch FROM wall_start-(NEW.started_at AT TIME ZONE 'UTC'))/60;
 NEW.end_offset=extract(epoch FROM wall_end-(NEW.ended_at AT TIME ZONE 'UTC'))/60;
 IF NEW.ended_at<=NEW.started_at OR (NEW.running+NEW.idle+NEW.down)*interval '1 minute'<>NEW.ended_at-NEW.started_at THEN RAISE EXCEPTION 'Shift minutes do not add up' USING ERRCODE='P4005'; END IF;
 IF NEW.ended_at>now() THEN RAISE EXCEPTION 'Shift end is in the future' USING ERRCODE='P4003'; END IF;
 IF EXISTS(SELECT 1 FROM current_equipment_shifts s WHERE s.project_id=NEW.project_id AND s.asset=NEW.asset
   AND s.reference<>NEW.reference AND NOT s.voided AND s.started_at<NEW.ended_at AND NEW.started_at<s.ended_at)
 THEN RAISE EXCEPTION 'Shift overlaps another record for this asset' USING ERRCODE='P4001'; END IF;
 IF NEW.booking IS NOT NULL AND NOT EXISTS(SELECT 1 FROM planning_allocations b WHERE
 (b.project_id,b.reference,b.revision)=(NEW.project_id,NEW.booking,NEW.booking_revision) AND b.status='reserved' AND b.resource=NEW.pool AND NEW.work_date=ANY(b.work_days)
 AND ((NOT prior.voided AND (prior.booking,prior.booking_revision)=(b.reference,b.revision)) OR EXISTS(SELECT 1 FROM current_planning_allocations c
 WHERE (c.project_id,c.reference,c.revision)=(b.project_id,b.reference,b.revision))))
 THEN RAISE EXCEPTION 'Choose an equipment reservation for this date and pool' USING ERRCODE='P4004'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER validate_equipment_asset BEFORE INSERT ON equipment_assets FOR EACH ROW EXECUTE FUNCTION check_equipment_asset();
CREATE TRIGGER validate_equipment_shift BEFORE INSERT ON equipment_shifts FOR EACH ROW EXECUTE FUNCTION check_equipment_shift();
CREATE TRIGGER immutable_equipment_asset BEFORE UPDATE OR DELETE ON equipment_assets FOR EACH ROW EXECUTE FUNCTION deny_change();
CREATE TRIGGER immutable_equipment_shift BEFORE UPDATE OR DELETE ON equipment_shifts FOR EACH ROW EXECUTE FUNCTION deny_change();
