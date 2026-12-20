-- Local capture only. These snapshots are never queued for external delivery.
CREATE TABLE project_email_captures (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id uuid NOT NULL,
  actor text NOT NULL,
  operation uuid NOT NULL,
  fingerprint text NOT NULL,
  subject text NOT NULL CHECK (length(subject) BETWEEN 1 AND 160),
  message text NOT NULL CHECK (length(message) BETWEEN 1 AND 5000),
  photos jsonb NOT NULL CHECK (jsonb_typeof(photos) = 'array' AND jsonb_array_length(photos) <= 6),
  captured_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  FOREIGN KEY (project_id, actor) REFERENCES members(project_id, user_id),
  UNIQUE (project_id, actor, operation),
  UNIQUE (project_id, id)
);

CREATE TABLE project_email_recipients (
  project_id uuid NOT NULL,
  capture_id uuid NOT NULL,
  recipient text NOT NULL,
  ordinal integer NOT NULL CHECK (ordinal BETWEEN 1 AND 30),
  PRIMARY KEY (capture_id, recipient),
  UNIQUE (capture_id, ordinal),
  FOREIGN KEY (project_id, capture_id) REFERENCES project_email_captures(project_id, id),
  FOREIGN KEY (project_id, recipient) REFERENCES members(project_id, user_id)
);

CREATE TRIGGER immutable_project_email_captures BEFORE UPDATE OR DELETE ON project_email_captures
  FOR EACH ROW EXECUTE FUNCTION deny_change();
CREATE TRIGGER immutable_project_email_recipients BEFORE UPDATE OR DELETE ON project_email_recipients
  FOR EACH ROW EXECUTE FUNCTION deny_change();
