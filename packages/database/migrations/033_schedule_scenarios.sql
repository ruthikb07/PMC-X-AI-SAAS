CREATE TABLE schedule_scenarios (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id uuid NOT NULL REFERENCES projects(id),
  actor text NOT NULL REFERENCES "user"(id),
  operation uuid NOT NULL,
  fingerprint text NOT NULL CHECK (fingerprint ~ '^[a-f0-9]{64}$'),
  network_hash text NOT NULL CHECK (network_hash ~ '^[a-f0-9]{64}$'),
  name text NOT NULL CHECK (length(trim(name)) BETWEEN 1 AND 140),
  reason text NOT NULL CHECK (length(trim(reason)) BETWEEN 1 AND 600),
  original_finish date NOT NULL,
  simulated_finish date NOT NULL,
  changes jsonb NOT NULL CHECK (jsonb_typeof(changes)='array' AND jsonb_array_length(changes)>0),
  results jsonb NOT NULL CHECK (jsonb_typeof(results)='array' AND jsonb_array_length(results)>0),
  recorded_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(project_id,actor,operation)
);
CREATE INDEX schedule_scenarios_project_date ON schedule_scenarios(project_id,recorded_at DESC);
CREATE TRIGGER immutable_schedule_scenario BEFORE UPDATE OR DELETE ON schedule_scenarios
  FOR EACH ROW EXECUTE FUNCTION deny_change();
