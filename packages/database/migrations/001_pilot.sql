CREATE TABLE companies (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), name text NOT NULL, owner_id text NOT NULL REFERENCES "user"(id)
);
CREATE TABLE projects (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), company_id uuid NOT NULL REFERENCES companies, name text NOT NULL
);
CREATE TABLE members (
 project_id uuid REFERENCES projects, user_id text REFERENCES "user"(id), role text NOT NULL CHECK(role IN ('manager','engineer')),
 PRIMARY KEY(project_id,user_id)
);
CREATE TABLE invitations (
 digest text PRIMARY KEY, project_id uuid NOT NULL REFERENCES projects, email text NOT NULL,
 expires_at timestamptz NOT NULL DEFAULT now()+interval '48 hours', redeemed_at timestamptz
);
CREATE TABLE locations (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), project_id uuid NOT NULL REFERENCES projects, name text NOT NULL,
 UNIQUE(project_id,id), UNIQUE(project_id,name)
);
CREATE TABLE packages (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), project_id uuid NOT NULL REFERENCES projects, name text NOT NULL,
 UNIQUE(project_id,id), UNIQUE(project_id,name)
);
CREATE TABLE tasks (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), project_id uuid NOT NULL REFERENCES projects, name text NOT NULL,
 assignee text NOT NULL, location_id uuid NOT NULL, package_id uuid NOT NULL, unit text NOT NULL,
 planned numeric(15,3) NOT NULL CHECK(planned>0), due date NOT NULL, UNIQUE(project_id,id),
 FOREIGN KEY(project_id,assignee) REFERENCES members, FOREIGN KEY(project_id,location_id) REFERENCES locations(project_id,id),
 FOREIGN KEY(project_id,package_id) REFERENCES packages(project_id,id)
);
CREATE TABLE reports (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), project_id uuid NOT NULL, task_id uuid NOT NULL,
 actor text NOT NULL REFERENCES "user"(id), work_date date NOT NULL, quantity numeric(15,3) NOT NULL CHECK(quantity>0),
 notes text NOT NULL, photo_key text NOT NULL, photo_hash text NOT NULL, created_at timestamptz NOT NULL DEFAULT now(),
 operation uuid NOT NULL, fingerprint text NOT NULL, UNIQUE(actor,operation), UNIQUE(project_id,id),
 FOREIGN KEY(project_id,task_id) REFERENCES tasks(project_id,id)
);
CREATE TABLE reviews (
 report_id uuid PRIMARY KEY, project_id uuid NOT NULL, actor text NOT NULL REFERENCES "user"(id),
 decision text NOT NULL CHECK(decision IN ('approved','returned')), reason text NOT NULL, created_at timestamptz NOT NULL DEFAULT now(),
 FOREIGN KEY(project_id,report_id) REFERENCES reports(project_id,id), CHECK(decision='approved' OR length(trim(reason))>0)
);
CREATE TABLE audit (
 seq bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, company_id uuid NOT NULL REFERENCES companies, project_id uuid REFERENCES projects,
 actor text NOT NULL REFERENCES "user"(id), action text NOT NULL, entity uuid NOT NULL, revision int NOT NULL DEFAULT 1,
 at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX reports_by_task ON reports(project_id,task_id);
CREATE INDEX members_by_user ON members(user_id);
CREATE INDEX audit_by_project ON audit(project_id,seq);
CREATE FUNCTION deny_change() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'Immutable project record'; END $$;
CREATE TRIGGER protect_reports BEFORE UPDATE OR DELETE ON reports FOR EACH ROW EXECUTE FUNCTION deny_change();
CREATE TRIGGER protect_reviews BEFORE UPDATE OR DELETE ON reviews FOR EACH ROW EXECUTE FUNCTION deny_change();
CREATE TRIGGER protect_audit BEFORE UPDATE OR DELETE ON audit FOR EACH ROW EXECUTE FUNCTION deny_change();
