CREATE TABLE cost_code_revisions (
 id uuid NOT NULL DEFAULT gen_random_uuid() UNIQUE,
 project_id uuid NOT NULL REFERENCES projects(id),code text NOT NULL CHECK(code ~ '^[A-Z0-9][A-Z0-9._/-]{0,39}$'),
 revision integer NOT NULL CHECK(revision>0),name text NOT NULL CHECK(length(trim(name)) BETWEEN 1 AND 160),
 description text NOT NULL CHECK(length(trim(description))<=1000),active boolean NOT NULL,
 actor text NOT NULL,operation uuid NOT NULL,fingerprint text NOT NULL,
 recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(project_id,code,revision),UNIQUE(project_id,actor,operation),
 FOREIGN KEY(project_id,actor) REFERENCES members(project_id,user_id)
);
CREATE TABLE boq_cost_classification_sets (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),project_id uuid NOT NULL REFERENCES projects(id),
 boq_revision integer NOT NULL,revision integer NOT NULL CHECK(revision>0),actor text NOT NULL,
 reason text NOT NULL CHECK(length(trim(reason)) BETWEEN 1 AND 800),
 operation uuid NOT NULL,fingerprint text NOT NULL,recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 UNIQUE(project_id,boq_revision,revision),UNIQUE(project_id,actor,operation),
 UNIQUE(project_id,id,boq_revision,revision),
 FOREIGN KEY(project_id,actor) REFERENCES members(project_id,user_id),
 FOREIGN KEY(project_id,boq_revision) REFERENCES boq_approvals(project_id,revision)
);
CREATE TABLE boq_cost_classifications (
 set_id uuid NOT NULL REFERENCES boq_cost_classification_sets(id),
 project_id uuid NOT NULL,boq_revision integer NOT NULL,classification_revision integer NOT NULL,
 line_code text NOT NULL,cost_code text,cost_code_revision integer,
 CHECK((cost_code IS NULL)=(cost_code_revision IS NULL)),
 PRIMARY KEY(set_id,line_code),
 FOREIGN KEY(project_id,set_id,boq_revision,classification_revision) REFERENCES boq_cost_classification_sets(project_id,id,boq_revision,revision),
 FOREIGN KEY(project_id,cost_code,cost_code_revision) REFERENCES cost_code_revisions(project_id,code,revision)
);
CREATE FUNCTION validate_cost_code_revision() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE latest integer;
BEGIN
 PERFORM 1 FROM members WHERE project_id=NEW.project_id AND user_id=NEW.actor AND role='manager' AND revoked_at IS NULL FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Project manager required' USING ERRCODE='P0403'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(NEW.project_id::text,71));
 SELECT max(revision) INTO latest FROM cost_code_revisions WHERE project_id=NEW.project_id AND code=NEW.code;
 IF NEW.revision<>coalesce(latest,0)+1 OR (latest IS NULL AND NOT NEW.active) THEN RAISE EXCEPTION 'Refresh the current cost code' USING ERRCODE='P0409'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER validate_cost_code_revision BEFORE INSERT ON cost_code_revisions FOR EACH ROW EXECUTE FUNCTION validate_cost_code_revision();
CREATE FUNCTION validate_cost_classification_set() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE latest integer; approved boolean;
BEGIN
 PERFORM 1 FROM members WHERE project_id=NEW.project_id AND user_id=NEW.actor AND role='manager' AND revoked_at IS NULL FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Project manager required' USING ERRCODE='P0403'; END IF;
 SELECT EXISTS(SELECT 1 FROM boq_approvals WHERE project_id=NEW.project_id AND revision=NEW.boq_revision) INTO approved;
 IF NOT approved THEN RAISE EXCEPTION 'Classify an approved BOQ revision' USING ERRCODE='P0409'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(NEW.project_id::text||NEW.boq_revision::text,72));
 SELECT max(revision) INTO latest FROM boq_cost_classification_sets WHERE project_id=NEW.project_id AND boq_revision=NEW.boq_revision;
 IF NEW.revision<>coalesce(latest,0)+1 THEN RAISE EXCEPTION 'Refresh the current classification' USING ERRCODE='P0409'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER validate_cost_classification_set BEFORE INSERT ON boq_cost_classification_sets FOR EACH ROW EXECUTE FUNCTION validate_cost_classification_set();
CREATE FUNCTION check_boq_cost_snapshot() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF EXISTS (
   SELECT 1 FROM (
     (SELECT item->>'code' FROM boq_versions b CROSS JOIN LATERAL jsonb_array_elements(b.items) item
      WHERE b.project_id=NEW.project_id AND b.revision=NEW.boq_revision)
     EXCEPT SELECT line_code FROM boq_cost_classifications WHERE set_id=NEW.id
   ) missing
 ) THEN RAISE EXCEPTION 'Classification must cover every approved line' USING ERRCODE='23514'; END IF;
 RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER complete_cost_snapshot AFTER INSERT ON boq_cost_classification_sets DEFERRABLE INITIALLY DEFERRED
 FOR EACH ROW EXECUTE FUNCTION check_boq_cost_snapshot();
CREATE FUNCTION check_boq_cost_line() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF EXISTS (
   SELECT project_id,boq_revision,line_code FROM inserted
   EXCEPT
   SELECT b.project_id,b.revision,item->>'code' FROM
    (SELECT DISTINCT project_id,boq_revision FROM inserted) source
    JOIN boq_versions b ON (b.project_id,b.revision)=(source.project_id,source.boq_revision)
    CROSS JOIN LATERAL jsonb_array_elements(b.items) item
 )
 THEN RAISE EXCEPTION 'Unknown baseline line' USING ERRCODE='23514'; END IF;
 RETURN NULL;
END $$;
CREATE TRIGGER check_boq_cost_line AFTER INSERT ON boq_cost_classifications REFERENCING NEW TABLE AS inserted FOR EACH STATEMENT EXECUTE FUNCTION check_boq_cost_line();
CREATE TRIGGER immutable_cost_code_revisions BEFORE UPDATE OR DELETE ON cost_code_revisions FOR EACH ROW EXECUTE FUNCTION deny_change();
CREATE TRIGGER immutable_cost_classification_sets BEFORE UPDATE OR DELETE ON boq_cost_classification_sets FOR EACH ROW EXECUTE FUNCTION deny_change();
CREATE TRIGGER immutable_cost_classifications BEFORE UPDATE OR DELETE ON boq_cost_classifications FOR EACH ROW EXECUTE FUNCTION deny_change();
