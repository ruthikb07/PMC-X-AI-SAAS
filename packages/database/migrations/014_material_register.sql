CREATE TABLE materials (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id uuid NOT NULL REFERENCES projects(id),
  code text NOT NULL CHECK(code ~ '^[A-Z0-9][A-Z0-9./_-]{0,39}$'),
  unit text NOT NULL CHECK(length(trim(unit)) BETWEEN 1 AND 20),
  UNIQUE(project_id,code), UNIQUE(project_id,id)
);
CREATE TABLE material_revisions (
  project_id uuid NOT NULL, material_id uuid NOT NULL, revision integer NOT NULL CHECK(revision>0),
  name text NOT NULL CHECK(length(trim(name)) BETWEEN 1 AND 160),
  category text NOT NULL CHECK(length(trim(category)) BETWEEN 1 AND 100),
  specification text NOT NULL CHECK(length(specification)<=2000),
  active boolean NOT NULL, actor text NOT NULL REFERENCES "user"(id),
  operation uuid NOT NULL, fingerprint text NOT NULL, recorded_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(project_id,material_id,revision), FOREIGN KEY(project_id,material_id) REFERENCES materials(project_id,id),
  UNIQUE(project_id,actor,operation)
);
CREATE VIEW current_project_materials AS
  SELECT DISTINCT ON (m.project_id,m.id) m.project_id,m.id,m.code,m.unit,r.revision,r.name,r.category,r.specification,r.active,r.recorded_at
  FROM materials m JOIN material_revisions r ON (m.project_id,m.id)=(r.project_id,r.material_id)
  ORDER BY m.project_id,m.id,r.revision DESC;
CREATE TRIGGER immutable_materials BEFORE UPDATE OR DELETE ON materials FOR EACH ROW EXECUTE FUNCTION deny_change();
CREATE TRIGGER immutable_material_revisions BEFORE UPDATE OR DELETE ON material_revisions FOR EACH ROW EXECUTE FUNCTION deny_change();
