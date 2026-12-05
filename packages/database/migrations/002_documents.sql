CREATE TABLE documents (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), project_id uuid NOT NULL REFERENCES projects,
 name text NOT NULL, UNIQUE(project_id,name), UNIQUE(project_id,id)
);
CREATE TABLE document_revisions (
 project_id uuid NOT NULL, document_id uuid NOT NULL, revision int NOT NULL CHECK(revision>0),
 digest text NOT NULL, object_key text NOT NULL, media_type text NOT NULL CHECK(media_type IN ('image/jpeg','image/png')),
 actor text NOT NULL REFERENCES "user"(id), issued_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(document_id,revision), FOREIGN KEY(project_id,document_id) REFERENCES documents(project_id,id)
);
CREATE TRIGGER protect_document_revisions BEFORE UPDATE OR DELETE ON document_revisions FOR EACH ROW EXECUTE FUNCTION deny_change();
