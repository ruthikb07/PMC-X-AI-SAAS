CREATE TABLE final_inspection_appointments (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),project_id uuid NOT NULL,reference text NOT NULL CHECK(length(trim(reference)) BETWEEN 1 AND 80),
 code text NOT NULL,template_revision integer NOT NULL,package_id uuid NOT NULL,area text NOT NULL CHECK(length(trim(area)) BETWEEN 1 AND 240),
 inspector text NOT NULL,due_on date NOT NULL,instruction text NOT NULL CHECK(length(trim(instruction)) BETWEEN 1 AND 2000),
 actor text NOT NULL,operation uuid NOT NULL,fingerprint text NOT NULL,issued_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 UNIQUE(project_id,id),UNIQUE(project_id,actor,operation),
 FOREIGN KEY(project_id,code,template_revision) REFERENCES inspection_templates(project_id,code,revision),
 FOREIGN KEY(project_id,package_id) REFERENCES packages(project_id,id),FOREIGN KEY(project_id,inspector) REFERENCES members,
 FOREIGN KEY(project_id,actor) REFERENCES members
);
CREATE UNIQUE INDEX final_inspection_reference ON final_inspection_appointments(project_id,lower(trim(reference)));
CREATE TABLE final_inspection_cancellations (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),project_id uuid NOT NULL,appointment_id uuid NOT NULL UNIQUE,
 actor text NOT NULL,reason text NOT NULL CHECK(length(trim(reason)) BETWEEN 1 AND 2000),operation uuid NOT NULL,fingerprint text NOT NULL,
 recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(), UNIQUE(project_id,actor,operation),
 FOREIGN KEY(project_id,appointment_id) REFERENCES final_inspection_appointments(project_id,id),FOREIGN KEY(project_id,actor) REFERENCES members
);
ALTER TABLE quality_inspections ADD COLUMN final_appointment_id uuid,
 ADD FOREIGN KEY(project_id,final_appointment_id) REFERENCES final_inspection_appointments(project_id,id);
CREATE UNIQUE INDEX one_initial_final_inspection ON quality_inspections(final_appointment_id) WHERE final_appointment_id IS NOT NULL AND previous_id IS NULL;
CREATE INDEX final_inspection_observations ON quality_inspections(final_appointment_id,submitted_at) WHERE final_appointment_id IS NOT NULL;

CREATE FUNCTION check_final_appointment() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE plan final_inspection_appointments%ROWTYPE; previous_plan uuid;
BEGIN
 IF TG_TABLE_NAME IN ('final_inspection_appointments','final_inspection_cancellations') THEN
   PERFORM 1 FROM members WHERE project_id=NEW.project_id AND user_id=NEW.actor AND role='manager' AND revoked_at IS NULL FOR SHARE;
   IF NOT FOUND THEN RAISE EXCEPTION 'Project manager required' USING ERRCODE='P0403'; END IF;
 END IF;
 IF TG_TABLE_NAME='final_inspection_appointments' THEN
   PERFORM 1 FROM members WHERE project_id=NEW.project_id AND user_id=NEW.inspector AND revoked_at IS NULL FOR SHARE;
   IF NOT FOUND THEN RAISE EXCEPTION 'Appoint an active project member' USING ERRCODE='23514'; END IF;
   PERFORM pg_advisory_xact_lock(hashtextextended(NEW.project_id::text||NEW.code,44));
   IF NEW.template_revision IS DISTINCT FROM (SELECT max(revision) FROM inspection_templates WHERE project_id=NEW.project_id AND code=NEW.code)
   THEN RAISE EXCEPTION 'Refresh and select the current checklist revision' USING ERRCODE='P0409'; END IF;
 ELSIF TG_TABLE_NAME='final_inspection_cancellations' THEN
   PERFORM 1 FROM final_inspection_appointments WHERE project_id=NEW.project_id AND id=NEW.appointment_id FOR UPDATE;
   IF NOT FOUND THEN RAISE EXCEPTION 'Unknown appointment' USING ERRCODE='23503'; END IF;
   IF EXISTS(SELECT 1 FROM quality_inspections WHERE final_appointment_id=NEW.appointment_id)
   THEN RAISE EXCEPTION 'A field observation already exists for this appointment' USING ERRCODE='P0409'; END IF;
 ELSE
   IF NEW.previous_id IS NOT NULL THEN
     SELECT final_appointment_id INTO previous_plan FROM quality_inspections WHERE project_id=NEW.project_id AND id=NEW.previous_id;
     IF NEW.final_appointment_id IS NULL THEN NEW.final_appointment_id=previous_plan; END IF;
     IF NEW.final_appointment_id IS DISTINCT FROM previous_plan THEN RAISE EXCEPTION 'Follow the original appointment' USING ERRCODE='P0409'; END IF;
   END IF;
   IF NEW.final_appointment_id IS NULL THEN RETURN NEW; END IF;
   SELECT * INTO plan FROM final_inspection_appointments WHERE project_id=NEW.project_id AND id=NEW.final_appointment_id FOR UPDATE;
   IF NOT FOUND THEN RAISE EXCEPTION 'Unknown appointment' USING ERRCODE='23503'; END IF;
   IF plan.inspector<>NEW.actor THEN RAISE EXCEPTION 'Only the appointed inspector can submit' USING ERRCODE='P0403'; END IF;
   IF (plan.code,plan.template_revision,plan.package_id,plan.area)<>(NEW.code,NEW.template_revision,NEW.package_id,NEW.area)
      OR EXISTS(SELECT 1 FROM final_inspection_cancellations WHERE appointment_id=plan.id)
   THEN RAISE EXCEPTION 'Observation must match the active appointment' USING ERRCODE='P0409'; END IF;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER validate_final_appointment BEFORE INSERT ON final_inspection_appointments FOR EACH ROW EXECUTE FUNCTION check_final_appointment();
CREATE TRIGGER validate_final_cancellation BEFORE INSERT ON final_inspection_cancellations FOR EACH ROW EXECUTE FUNCTION check_final_appointment();
CREATE TRIGGER validate_final_observation BEFORE INSERT ON quality_inspections FOR EACH ROW EXECUTE FUNCTION check_final_appointment();
CREATE TRIGGER immutable_final_appointments BEFORE UPDATE OR DELETE ON final_inspection_appointments FOR EACH ROW EXECUTE FUNCTION deny_change();
CREATE TRIGGER immutable_final_cancellations BEFORE UPDATE OR DELETE ON final_inspection_cancellations FOR EACH ROW EXECUTE FUNCTION deny_change();
