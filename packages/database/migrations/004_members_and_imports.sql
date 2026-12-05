ALTER TABLE members ADD COLUMN revoked_at timestamptz;
CREATE TABLE task_imports (
 operation uuid NOT NULL, project_id uuid NOT NULL REFERENCES projects, actor text NOT NULL REFERENCES "user"(id),
 fingerprint text NOT NULL, task_ids uuid[] NOT NULL, PRIMARY KEY(project_id,operation)
);
ALTER TABLE audit ADD COLUMN details jsonb NOT NULL DEFAULT '{}'::jsonb;
