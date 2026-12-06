CREATE TABLE inspection_templates (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 project_id uuid NOT NULL REFERENCES projects(id), code text NOT NULL, revision integer NOT NULL CHECK(revision>0),
 name text NOT NULL CHECK(length(trim(name)) BETWEEN 1 AND 140),
 items text[] NOT NULL CHECK(cardinality(items) BETWEEN 1 AND 40 AND array_position(items,NULL) IS NULL),
 actor text NOT NULL REFERENCES "user"(id), operation uuid NOT NULL, fingerprint text NOT NULL,
 issued_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(project_id,code,revision), UNIQUE(project_id,actor,operation)
);
CREATE TABLE quality_inspections (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), project_id uuid NOT NULL, code text NOT NULL, template_revision integer NOT NULL,
 package_id uuid NOT NULL, work_date date NOT NULL, area text NOT NULL CHECK(length(trim(area)) BETWEEN 1 AND 240),
 outcomes text[] NOT NULL, notes text[] NOT NULL, photo_key text NOT NULL, photo_hash text NOT NULL,
 previous_id uuid, actor text NOT NULL REFERENCES "user"(id), operation uuid NOT NULL, fingerprint text NOT NULL,
 submitted_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(project_id,id), UNIQUE(project_id,actor,operation), UNIQUE(project_id,previous_id),
 FOREIGN KEY(project_id,code,template_revision) REFERENCES inspection_templates(project_id,code,revision),
 FOREIGN KEY(project_id,package_id) REFERENCES packages(project_id,id),
 FOREIGN KEY(project_id,previous_id) REFERENCES quality_inspections(project_id,id),
 CHECK(cardinality(outcomes) BETWEEN 1 AND 40 AND cardinality(notes)=cardinality(outcomes)),
 CHECK(array_position(outcomes,NULL) IS NULL AND array_position(notes,NULL) IS NULL AND outcomes <@ ARRAY['pass','fail','na']),
 CHECK('pass'=ANY(outcomes) OR 'fail'=ANY(outcomes))
);
CREATE TABLE inspection_reviews (
 project_id uuid NOT NULL, inspection_id uuid PRIMARY KEY, actor text NOT NULL REFERENCES "user"(id),
 decision text NOT NULL CHECK(decision IN ('recorded','returned')), reason text NOT NULL CHECK(length(trim(reason)) BETWEEN 1 AND 1000),
 reviewed_at timestamptz NOT NULL DEFAULT now(),
 FOREIGN KEY(project_id,inspection_id) REFERENCES quality_inspections(project_id,id)
);
CREATE FUNCTION validate_quality_observation() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE item_count integer;
BEGIN
 SELECT cardinality(items) INTO STRICT item_count FROM inspection_templates WHERE (project_id,code,revision)=(NEW.project_id,NEW.code,NEW.template_revision);
 IF cardinality(NEW.outcomes)<>item_count OR EXISTS(SELECT 1 FROM unnest(NEW.outcomes,NEW.notes) AS a(outcome,note)
   WHERE a.outcome IN ('fail','na') AND length(trim(a.note))=0)
 THEN RAISE EXCEPTION 'Complete every issued inspection item' USING ERRCODE='23514'; END IF;
 IF NEW.previous_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM quality_inspections q JOIN inspection_reviews v ON v.inspection_id=q.id
   WHERE (q.project_id,q.id,q.code,q.package_id,q.actor)=(NEW.project_id,NEW.previous_id,NEW.code,NEW.package_id,NEW.actor)
   AND q.area=NEW.area AND q.template_revision=NEW.template_revision AND q.work_date<=NEW.work_date AND v.decision='returned')
 THEN RAISE EXCEPTION 'Follow up a returned inspection on the same package' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
CREATE FUNCTION validate_quality_review() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM quality_inspections q WHERE (q.project_id,q.id)=(NEW.project_id,NEW.inspection_id)
   AND q.actor<>NEW.actor AND (NEW.decision='returned' OR NOT 'fail'=ANY(q.outcomes)))
 THEN RAISE EXCEPTION 'Independent review required and failed checks must be returned' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER check_inspection BEFORE INSERT ON quality_inspections FOR EACH ROW EXECUTE FUNCTION validate_quality_observation();
CREATE TRIGGER check_inspection_review BEFORE INSERT ON inspection_reviews FOR EACH ROW EXECUTE FUNCTION validate_quality_review();
CREATE TRIGGER immutable_inspection_templates BEFORE UPDATE OR DELETE ON inspection_templates FOR EACH ROW EXECUTE FUNCTION deny_change();
CREATE TRIGGER immutable_quality_inspections BEFORE UPDATE OR DELETE ON quality_inspections FOR EACH ROW EXECUTE FUNCTION deny_change();
CREATE TRIGGER immutable_inspection_reviews BEFORE UPDATE OR DELETE ON inspection_reviews FOR EACH ROW EXECUTE FUNCTION deny_change();
