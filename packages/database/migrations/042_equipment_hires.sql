CREATE TABLE equipment_hires (
 project_id uuid NOT NULL REFERENCES projects(id), reference text NOT NULL CHECK(reference ~ '^[A-Z0-9][A-Z0-9._-]{0,39}$'),
 revision integer NOT NULL CHECK(revision>0),asset text NOT NULL,asset_revision integer NOT NULL,
 supplier_id uuid NOT NULL,supplier_revision integer NOT NULL,
 planned_from date NOT NULL,planned_through date NOT NULL CHECK(planned_through>=planned_from),
 currency text NOT NULL CHECK(currency IN ('AED','EUR','GBP','INR','USD')),
 basis text NOT NULL CHECK(basis IN ('day','week_prorated')), rate numeric(16,4) NOT NULL CHECK(rate>0),
 terms text NOT NULL CHECK(length(trim(terms)) BETWEEN 1 AND 600),
 status text NOT NULL CHECK(status IN ('booked','on_hire','returned','cancelled')),on_hire date,off_hire date,
 reason text NOT NULL CHECK(length(trim(reason)) BETWEEN 1 AND 600),
 actor text NOT NULL REFERENCES "user"(id),operation uuid NOT NULL,fingerprint text NOT NULL, recorded_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(project_id,reference,revision), UNIQUE(project_id,actor,operation),
 FOREIGN KEY(project_id,asset,asset_revision) REFERENCES equipment_assets(project_id,asset,revision),
 FOREIGN KEY(project_id,supplier_id,supplier_revision) REFERENCES supplier_revisions(project_id,supplier_id,revision),
 CHECK ((status IN ('booked','cancelled') AND on_hire IS NULL AND off_hire IS NULL) OR
   (status='on_hire' AND on_hire IS NOT NULL AND off_hire IS NULL) OR
   (status='returned' AND on_hire IS NOT NULL AND off_hire IS NOT NULL AND off_hire>=on_hire))
);
CREATE VIEW current_equipment_hires AS SELECT DISTINCT ON(project_id,reference) * FROM equipment_hires ORDER BY project_id,reference,revision DESC;
CREATE FUNCTION equipment_hire_estimate(amount numeric,basis text,days integer) RETURNS numeric LANGUAGE sql IMMUTABLE STRICT AS $$
 SELECT round(div(amount * 10000 * days + divisor/2,divisor)*0.01,2)
 FROM (VALUES(CASE basis WHEN 'day' THEN 100 WHEN 'week_prorated' THEN 700 END)) AS units(divisor)
$$;
CREATE VIEW equipment_hire_register AS SELECT h.*,a.name AS machine_name,s.code AS supplier_code,v.name AS supplier_name,
 h.planned_through-h.planned_from+1 AS planned_days,
 equipment_hire_estimate(h.rate,h.basis,h.planned_through-h.planned_from+1) AS planned_estimate,
 h.off_hire-h.on_hire+1 AS returned_days,equipment_hire_estimate(h.rate,h.basis,h.off_hire-h.on_hire+1) AS returned_estimate
 FROM equipment_hires h JOIN equipment_assets a ON (a.project_id,a.asset,a.revision)=(h.project_id,h.asset,h.asset_revision)
 JOIN suppliers s ON (s.project_id,s.id)=(h.project_id,h.supplier_id)
 JOIN supplier_revisions v ON (v.project_id,v.supplier_id,v.revision)=(h.project_id,h.supplier_id,h.supplier_revision);
CREATE FUNCTION check_equipment_hire() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE prior equipment_hires; machine equipment_assets; vendor supplier_revisions; local_today date;
BEGIN
 PERFORM pg_advisory_xact_lock(hashtextextended(NEW.project_id::text,31));
 SELECT * INTO prior FROM current_equipment_hires WHERE project_id=NEW.project_id AND reference=NEW.reference;
 IF NEW.revision<>coalesce(prior.revision,0)+1 THEN RAISE EXCEPTION 'Agreement revision changed' USING ERRCODE='P4201'; END IF;
 IF (prior.revision IS NULL AND NEW.status<>'booked') OR prior.status='cancelled' OR
 (prior.status='on_hire' AND NEW.status NOT IN ('on_hire','returned')) OR
 (prior.status='returned' AND NEW.status<>'returned') THEN RAISE EXCEPTION 'Invalid hire transition' USING ERRCODE='P4201'; END IF;
 IF prior.revision IS NOT NULL AND (prior.asset,prior.supplier_id) IS DISTINCT FROM (NEW.asset,NEW.supplier_id) THEN RAISE EXCEPTION 'Agreement parties are fixed' USING ERRCODE='P4202'; END IF;
 IF NEW.status='booked' THEN
   SELECT * INTO machine FROM equipment_assets WHERE project_id=NEW.project_id AND asset=NEW.asset AND effective_on<=NEW.planned_from ORDER BY effective_on DESC,revision DESC LIMIT 1;
   SELECT * INTO vendor FROM supplier_revisions WHERE project_id=NEW.project_id AND supplier_id=NEW.supplier_id ORDER BY revision DESC LIMIT 1;
   IF machine.revision IS NULL OR NOT machine.active OR machine.revision<>NEW.asset_revision OR vendor.revision IS NULL OR NOT vendor.active OR vendor.revision<>NEW.supplier_revision
   THEN RAISE EXCEPTION 'Selected master record changed' USING ERRCODE='P4203'; END IF;
   IF EXISTS(SELECT 1 FROM current_equipment_hires h WHERE h.project_id=NEW.project_id AND h.asset=NEW.asset AND h.reference<>NEW.reference AND h.status<>'cancelled'
    AND daterange(NEW.planned_from,NEW.planned_through,'[]') && daterange(coalesce(h.on_hire,h.planned_from),coalesce(h.off_hire,greatest(h.on_hire,h.planned_through)),'[]'))
   THEN RAISE EXCEPTION 'Overlapping hire agreement' USING ERRCODE='P4204'; END IF;
 ELSE
   IF (NEW.asset_revision,NEW.supplier_revision,NEW.planned_from,NEW.planned_through,NEW.currency,NEW.basis,NEW.rate,NEW.terms)
   IS DISTINCT FROM (prior.asset_revision,prior.supplier_revision,prior.planned_from,prior.planned_through,prior.currency,prior.basis,prior.rate,prior.terms)
   THEN RAISE EXCEPTION 'Physical movement cannot change hire terms' USING ERRCODE='P4202'; END IF;
 END IF;
 IF NEW.on_hire IS NOT NULL THEN
  SELECT * INTO machine FROM equipment_assets WHERE project_id=NEW.project_id AND asset=NEW.asset AND effective_on<=NEW.on_hire ORDER BY effective_on DESC,revision DESC LIMIT 1;
  IF machine.revision IS NULL OR NOT machine.active THEN RAISE EXCEPTION 'Machine inactive on hire date' USING ERRCODE='P4203'; END IF;
  SELECT (now() AT TIME ZONE r.time_zone)::date INTO local_today FROM equipment_assets a JOIN planning_resources r
   ON (r.project_id,r.code,r.revision)=(a.project_id,a.pool,a.pool_revision)
   WHERE (a.project_id,a.asset,a.revision)=(NEW.project_id,NEW.asset,NEW.asset_revision);
  IF NEW.on_hire>local_today OR NEW.off_hire>local_today THEN RAISE EXCEPTION 'Physical movement is in the future' USING ERRCODE='P4205'; END IF;
  IF EXISTS(SELECT 1 FROM current_equipment_hires h WHERE h.project_id=NEW.project_id AND h.asset=NEW.asset AND h.reference<>NEW.reference
   AND h.on_hire IS NOT NULL AND daterange(NEW.on_hire,NEW.off_hire,'[]') && daterange(h.on_hire,h.off_hire,'[]'))
  THEN RAISE EXCEPTION 'Overlapping physical hire' USING ERRCODE='P4206'; END IF;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER validate_equipment_hire BEFORE INSERT ON equipment_hires FOR EACH ROW EXECUTE FUNCTION check_equipment_hire();
CREATE TRIGGER immutable_equipment_hire BEFORE UPDATE OR DELETE ON equipment_hires FOR EACH ROW EXECUTE FUNCTION deny_change();
