CREATE TABLE material_requisitions (
  id uuid PRIMARY KEY, project_id uuid NOT NULL REFERENCES projects(id),
  number int NOT NULL CHECK(number>0), revision int NOT NULL CHECK(revision>0),
  replaces uuid UNIQUE, package_id uuid NOT NULL, required_by date NOT NULL,
  purpose text NOT NULL CHECK(length(trim(purpose)) BETWEEN 1 AND 1500),
  requester text NOT NULL REFERENCES "user"(id), operation uuid NOT NULL, fingerprint text NOT NULL,
  submitted_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(project_id,id), UNIQUE(project_id,id,requester), UNIQUE(project_id,number,revision),
  UNIQUE(project_id,requester,operation),
  FOREIGN KEY(project_id,replaces) REFERENCES material_requisitions(project_id,id),
  FOREIGN KEY(project_id,package_id) REFERENCES packages(project_id,id),
  CHECK ((replaces IS NULL)=(revision=1))
);
CREATE TABLE requisition_lines (
  project_id uuid NOT NULL, requisition_id uuid NOT NULL, material_id uuid NOT NULL,
  material_revision int NOT NULL, quantity numeric(15,3) NOT NULL CHECK(quantity>0),
  PRIMARY KEY(project_id,requisition_id,material_id),
  FOREIGN KEY(project_id,requisition_id) REFERENCES material_requisitions(project_id,id) DEFERRABLE INITIALLY DEFERRED,
  FOREIGN KEY(project_id,material_id,material_revision) REFERENCES material_revisions(project_id,material_id,revision)
);
CREATE TABLE requisition_reviews (
  project_id uuid NOT NULL, requisition_id uuid PRIMARY KEY, requester text NOT NULL,
  reviewer text NOT NULL REFERENCES "user"(id), decision text NOT NULL CHECK(decision IN ('approved','returned')),
  reason text NOT NULL CHECK(decision='approved' OR length(trim(reason))>0),
  reviewed_at timestamptz NOT NULL DEFAULT now(),CHECK(requester<>reviewer),
  FOREIGN KEY(project_id,requisition_id,requester) REFERENCES material_requisitions(project_id,id,requester)
);
CREATE FUNCTION seal_requisition() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_TABLE_NAME='requisition_lines' THEN
    IF EXISTS(SELECT 1 FROM material_requisitions WHERE id=NEW.requisition_id) THEN
      RAISE EXCEPTION 'Submitted requisition lines are immutable' USING ERRCODE='23514';
    END IF;
  ELSE
    IF NOT EXISTS(SELECT 1 FROM requisition_lines WHERE project_id=NEW.project_id AND requisition_id=NEW.id) THEN
      RAISE EXCEPTION 'A requisition must contain a material line' USING ERRCODE='23514';
    END IF;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER check_requisition_lines BEFORE INSERT ON requisition_lines FOR EACH ROW EXECUTE FUNCTION seal_requisition();
CREATE TRIGGER check_requisition_complete BEFORE INSERT ON material_requisitions FOR EACH ROW EXECUTE FUNCTION seal_requisition();
CREATE TRIGGER immutable_requisitions BEFORE UPDATE OR DELETE ON material_requisitions FOR EACH ROW EXECUTE FUNCTION deny_change();
CREATE TRIGGER immutable_requisition_lines BEFORE UPDATE OR DELETE ON requisition_lines FOR EACH ROW EXECUTE FUNCTION deny_change();
CREATE TRIGGER immutable_requisition_reviews BEFORE UPDATE OR DELETE ON requisition_reviews FOR EACH ROW EXECUTE FUNCTION deny_change();
