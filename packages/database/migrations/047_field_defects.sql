CREATE TABLE field_defects (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),project_id uuid NOT NULL,location_id uuid NOT NULL,package_id uuid NOT NULL,
 title text NOT NULL CHECK(length(trim(title)) BETWEEN 1 AND 160),
 description text NOT NULL CHECK(length(trim(description)) BETWEEN 1 AND 2000),
 severity text NOT NULL CHECK(severity IN ('minor','major','critical')),observed_on date NOT NULL,
 photo_key text NOT NULL,photo_hash text NOT NULL CHECK(photo_hash ~ '^[0-9a-f]{64}$'),
 actor text NOT NULL,operation uuid NOT NULL,fingerprint text NOT NULL,reported_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(project_id,id),UNIQUE(project_id,actor,operation),
 FOREIGN KEY(project_id,actor) REFERENCES members(project_id,user_id),
 FOREIGN KEY(project_id,location_id) REFERENCES locations(project_id,id),
 FOREIGN KEY(project_id,package_id) REFERENCES packages(project_id,id),
 CHECK(observed_on<=(reported_at AT TIME ZONE 'UTC')::date)
);
CREATE TRIGGER immutable_field_defects BEFORE UPDATE OR DELETE ON field_defects FOR EACH ROW EXECUTE FUNCTION deny_change();
ALTER TABLE nonconformances ADD COLUMN defect_id uuid,
 ADD UNIQUE(project_id,defect_id),ADD FOREIGN KEY(project_id,defect_id) REFERENCES field_defects(project_id,id);
ALTER TABLE nonconformances DROP CONSTRAINT nonconformances_check,
 ADD CONSTRAINT one_original_finding CHECK(num_nonnulls(inspection_id,lab_result_id,defect_id)=1 AND
 ((inspection_id IS NULL AND item IS NULL) OR (inspection_id IS NOT NULL AND item IS NOT NULL AND item>0)));

ALTER VIEW nonconformance_sources RENAME TO inspection_and_lab_findings;
CREATE VIEW nonconformance_sources AS
SELECT * FROM inspection_and_lab_findings
UNION ALL
SELECT d.project_id,'defect',d.id,0,d.actor,d.title || ' · ' || l.name || ' · ' || k.name,d.description,d.observed_on,d.photo_hash
FROM field_defects d JOIN locations l ON (l.project_id,l.id)=(d.project_id,d.location_id)
JOIN packages k ON (k.project_id,k.id)=(d.project_id,d.package_id);
CREATE VIEW nonconformance_case_sources AS
SELECT n.id case_id,f.* FROM nonconformances n JOIN nonconformance_sources f ON
 f.project_id=n.project_id AND f.source_id=coalesce(n.inspection_id,n.lab_result_id,n.defect_id) AND f.item=coalesce(n.item,0)
 AND f.kind=CASE WHEN n.inspection_id IS NOT NULL THEN 'inspection' WHEN n.lab_result_id IS NOT NULL THEN 'laboratory' ELSE 'defect' END;
CREATE OR REPLACE FUNCTION check_nonconformance() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 PERFORM 1 FROM members WHERE project_id=NEW.project_id AND user_id=NEW.actor AND role='manager' AND revoked_at IS NULL FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Project manager access required to open a case' USING ERRCODE='23514'; END IF;
 IF NOT EXISTS(SELECT 1 FROM nonconformance_sources f WHERE f.project_id=NEW.project_id AND
 ((f.kind='inspection' AND f.source_id=NEW.inspection_id AND f.item=NEW.item) OR (f.kind='laboratory' AND f.source_id=NEW.lab_result_id)
 OR (f.kind='defect' AND f.source_id=NEW.defect_id)) AND f.observed_on<=NEW.due_on)
 THEN RAISE EXCEPTION 'Choose an original finding and a target date on or after observation' USING ERRCODE='23514'; END IF;
 PERFORM 1 FROM members WHERE project_id=NEW.project_id AND user_id=NEW.assignee AND revoked_at IS NULL FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Choose an active responsible person' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
-- Migration 046 enforces transitions for all cases and the original two kinds' dates.
CREATE FUNCTION check_defect_assignment_date() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF EXISTS(SELECT 1 FROM nonconformances n JOIN field_defects d ON d.project_id=n.project_id AND d.id=n.defect_id
 WHERE n.project_id=NEW.project_id AND n.id=NEW.case_id AND NEW.due_on<d.observed_on)
 THEN RAISE EXCEPTION 'Defect target precedes observation' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER check_defect_target BEFORE INSERT ON nonconformance_events FOR EACH ROW
 WHEN (NEW.action='assigned') EXECUTE FUNCTION check_defect_assignment_date();
CREATE VIEW field_defect_register AS
SELECT d.*,l.name location,k.name work_package,u.name observer,c.id case_id,c.reference case_reference,c.status case_status,
 c.revision case_revision,c.current_due,c.responsible,a.name responsible_name
FROM field_defects d JOIN locations l ON (l.project_id,l.id)=(d.project_id,d.location_id)
JOIN packages k ON (k.project_id,k.id)=(d.project_id,d.package_id) JOIN "user" u ON u.id=d.actor
LEFT JOIN nonconformances n ON (n.project_id,n.defect_id)=(d.project_id,d.id)
LEFT JOIN nonconformance_register c ON (c.project_id,c.id)=(n.project_id,n.id)
LEFT JOIN "user" a ON a.id=c.responsible;
