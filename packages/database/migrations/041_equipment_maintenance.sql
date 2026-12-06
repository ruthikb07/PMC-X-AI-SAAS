CREATE TABLE equipment_maintenance (
 project_id uuid NOT NULL REFERENCES projects(id), reference text NOT NULL CHECK(reference ~ '^[A-Z0-9][A-Z0-9._-]{0,39}$'),
 revision integer NOT NULL CHECK(revision>0), asset text NOT NULL,asset_revision integer NOT NULL,
 kind text NOT NULL CHECK(kind IN ('preventive','corrective')),due_on date NOT NULL,
 scope text NOT NULL CHECK(length(trim(scope)) BETWEEN 1 AND 600),
 status text NOT NULL CHECK(status IN ('scheduled','completed','cancelled')),performed_on date,
 work_done text,technician text,shift_ref text,shift_revision integer,
 reason text NOT NULL CHECK(length(trim(reason)) BETWEEN 1 AND 600),actor text NOT NULL REFERENCES "user"(id),
 operation uuid NOT NULL,fingerprint text NOT NULL,recorded_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(project_id,reference,revision),UNIQUE(project_id,actor,operation),
 FOREIGN KEY(project_id,asset,asset_revision) REFERENCES equipment_assets(project_id,asset,revision),
 FOREIGN KEY(project_id,shift_ref,shift_revision) REFERENCES equipment_shifts(project_id,reference,revision),
 CHECK((shift_ref IS NULL)=(shift_revision IS NULL)),
 CHECK((status='completed' AND performed_on IS NOT NULL AND work_done IS NOT NULL AND length(trim(work_done)) BETWEEN 1 AND 1200
   AND technician IS NOT NULL AND length(trim(technician)) BETWEEN 1 AND 140)
   OR (status<>'completed' AND performed_on IS NULL AND work_done IS NULL AND technician IS NULL AND shift_ref IS NULL))
);
CREATE VIEW current_equipment_maintenance AS SELECT DISTINCT ON(project_id,reference) * FROM equipment_maintenance
 ORDER BY project_id,reference,revision DESC;
CREATE FUNCTION check_equipment_maintenance() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE prior equipment_maintenance; machine equipment_assets; zone text;
BEGIN
 PERFORM pg_advisory_xact_lock(hashtextextended(NEW.project_id::text,31));
 SELECT * INTO prior FROM current_equipment_maintenance WHERE project_id=NEW.project_id AND reference=NEW.reference;
 IF NEW.revision<>coalesce(prior.revision,0)+1 THEN RAISE EXCEPTION 'Service record changed' USING ERRCODE='23505'; END IF;
 IF (prior.revision IS NULL AND NEW.status<>'scheduled') OR prior.status='cancelled' OR (prior.status='completed' AND NEW.status<>'completed')
 OR (prior.revision IS NOT NULL AND NEW.asset<>prior.asset) THEN RAISE EXCEPTION 'Invalid service transition' USING ERRCODE='23514'; END IF;
 IF NEW.status='scheduled' THEN
   SELECT * INTO machine FROM equipment_assets WHERE project_id=NEW.project_id AND asset=NEW.asset AND effective_on<=NEW.due_on ORDER BY effective_on DESC,revision DESC LIMIT 1;
   IF machine.revision IS NULL OR machine.revision<>NEW.asset_revision OR NOT machine.active THEN RAISE EXCEPTION 'Select a current asset revision for this service date' USING ERRCODE='P4101'; END IF;
 ELSE
   IF (NEW.asset_revision,NEW.due_on,NEW.kind,NEW.scope) IS DISTINCT FROM (prior.asset_revision,prior.due_on,prior.kind,prior.scope)
   THEN RAISE EXCEPTION 'Service plan changed during disposition' USING ERRCODE='23514'; END IF;
 END IF;
 IF NEW.status='completed' THEN
   SELECT * INTO machine FROM equipment_assets WHERE project_id=NEW.project_id AND asset=NEW.asset AND effective_on<=NEW.performed_on ORDER BY effective_on DESC,revision DESC LIMIT 1;
   IF machine.revision IS NULL OR NOT machine.active THEN RAISE EXCEPTION 'Machine was unavailable on service date' USING ERRCODE='P4102'; END IF;
   SELECT time_zone INTO zone FROM planning_resources WHERE (project_id,code,revision)=(machine.project_id,machine.pool,machine.pool_revision);
   IF NEW.performed_on>(now() AT TIME ZONE zone)::date THEN RAISE EXCEPTION 'Future completion date' USING ERRCODE='P4103'; END IF;
   IF NEW.shift_ref IS NOT NULL AND NOT EXISTS(SELECT 1 FROM equipment_shifts s WHERE (s.project_id,s.reference,s.revision)=(NEW.project_id,NEW.shift_ref,NEW.shift_revision)
   AND s.asset=NEW.asset AND s.down>0 AND NOT s.voided AND s.work_date<=NEW.performed_on
   AND ((prior.shift_ref,prior.shift_revision)=(s.reference,s.revision) OR EXISTS(SELECT 1 FROM current_equipment_shifts cur WHERE (cur.project_id,cur.reference,cur.revision)=(s.project_id,s.reference,s.revision))))
   THEN RAISE EXCEPTION 'Downtime evidence is unavailable' USING ERRCODE='P4104'; END IF;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER validate_equipment_maintenance BEFORE INSERT ON equipment_maintenance FOR EACH ROW EXECUTE FUNCTION check_equipment_maintenance();
CREATE TRIGGER immutable_equipment_maintenance BEFORE UPDATE OR DELETE ON equipment_maintenance FOR EACH ROW EXECUTE FUNCTION deny_change();
