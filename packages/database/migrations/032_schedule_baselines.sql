CREATE TABLE schedule_baselines (
  project_id uuid NOT NULL REFERENCES projects(id),
  version integer NOT NULL CHECK (version > 0),
  name text NOT NULL CHECK (length(trim(name)) BETWEEN 1 AND 140),
  reason text NOT NULL CHECK (length(trim(reason)) BETWEEN 1 AND 600),
  actor text NOT NULL REFERENCES "user"(id),
  operation uuid NOT NULL,
  network_hash text NOT NULL CHECK (network_hash ~ '^[a-f0-9]{64}$'),
  finish date NOT NULL,
  activities jsonb NOT NULL CHECK (jsonb_typeof(activities)='array' AND jsonb_array_length(activities)>0),
  recorded_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (project_id,version),
  UNIQUE (project_id,actor,operation),
  UNIQUE (project_id,version,actor)
);
CREATE TABLE schedule_baseline_reviews (
  project_id uuid NOT NULL,
  version integer NOT NULL,
  submitted_by text NOT NULL,
  actor text NOT NULL REFERENCES "user"(id) CHECK (actor<>submitted_by),
  operation uuid NOT NULL,
  decision text NOT NULL CHECK (decision IN ('approved','returned')),
  reason text NOT NULL CHECK (length(trim(reason)) BETWEEN 1 AND 600),
  recorded_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (project_id,version),
  UNIQUE (project_id,actor,operation),
  FOREIGN KEY (project_id,version,submitted_by) REFERENCES schedule_baselines(project_id,version,actor)
);
CREATE TRIGGER immutable_schedule_baseline BEFORE UPDATE OR DELETE ON schedule_baselines
  FOR EACH ROW EXECUTE FUNCTION deny_change();
CREATE TRIGGER immutable_schedule_review BEFORE UPDATE OR DELETE ON schedule_baseline_reviews
  FOR EACH ROW EXECUTE FUNCTION deny_change();
