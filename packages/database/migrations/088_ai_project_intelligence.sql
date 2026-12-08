-- Migration 088: AI Project Intelligence, Project Memory, Isolated Commercial What-If Scenarios,
-- and Audit-Backed Read-Only Assistant Query Logs (P01-P19, Q26).

CREATE TABLE ai_project_memory_notes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id uuid NOT NULL REFERENCES projects(id),
  category text NOT NULL CHECK (category IN ('lesson','decision_rationale','risk_note','assumption','handover_note')),
  title text NOT NULL CHECK (length(trim(title)) BETWEEN 1 AND 160),
  summary text NOT NULL CHECK (length(trim(summary)) BETWEEN 1 AND 2400),
  entity_type text CHECK (entity_type IS NULL OR entity_type IN ('task','document','boq','work_order','contract','purchase_order','ncr','permit','activity','forecast','estimate')),
  entity_id uuid,
  entity_revision integer CHECK (entity_revision IS NULL OR entity_revision > 0),
  managers_only boolean NOT NULL DEFAULT false,
  tags text[] NOT NULL DEFAULT '{}'::text[] CHECK (cardinality(tags) <= 20),
  actor text NOT NULL,
  operation uuid NOT NULL,
  fingerprint text NOT NULL,
  recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE (project_id, id),
  UNIQUE (project_id, actor, operation),
  FOREIGN KEY (project_id, actor) REFERENCES members(project_id, user_id)
);

CREATE FUNCTION validate_ai_memory_note() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  tag_item text;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended(NEW.project_id::text, 88));
  PERFORM meeting_member_name(NEW.project_id, NEW.actor, NEW.managers_only);
  FOREACH tag_item IN ARRAY NEW.tags LOOP
    IF tag_item IS NULL OR length(trim(tag_item)) NOT BETWEEN 1 AND 40 THEN
      RAISE EXCEPTION 'Invalid project memory tag' USING ERRCODE = '23514';
    END IF;
  END LOOP;
  RETURN NEW;
END $$;

CREATE TRIGGER validate_ai_memory_insert
  BEFORE INSERT ON ai_project_memory_notes
  FOR EACH ROW EXECUTE FUNCTION validate_ai_memory_note();

CREATE TRIGGER immutable_ai_project_memory_notes
  BEFORE UPDATE OR DELETE ON ai_project_memory_notes
  FOR EACH ROW EXECUTE FUNCTION deny_change();

CREATE TABLE ai_commercial_simulations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id uuid NOT NULL REFERENCES projects(id),
  scenario_name text NOT NULL CHECK (length(trim(scenario_name)) BETWEEN 1 AND 140),
  currency char(3) NOT NULL CHECK (currency IN ('AED','EUR','GBP','INR','USD')),
  base_eac numeric(18,2) NOT NULL,
  cost_delta numeric(18,2) NOT NULL,
  simulated_eac numeric(18,2) NOT NULL,
  base_revenue numeric(18,2) NOT NULL,
  revenue_delta numeric(18,2) NOT NULL,
  simulated_margin numeric(18,2) NOT NULL,
  schedule_delay_days integer NOT NULL DEFAULT 0 CHECK (schedule_delay_days BETWEEN -365 AND 3650),
  assumptions text NOT NULL CHECK (length(trim(assumptions)) BETWEEN 1 AND 2000),
  isolated boolean NOT NULL DEFAULT true CHECK (isolated = true),
  actor text NOT NULL,
  operation uuid NOT NULL,
  fingerprint text NOT NULL,
  recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE (project_id, id),
  UNIQUE (project_id, actor, operation),
  FOREIGN KEY (project_id, actor) REFERENCES members(project_id, user_id)
);

CREATE FUNCTION validate_ai_commercial_simulation() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended(NEW.project_id::text, 88));
  PERFORM meeting_member_name(NEW.project_id, NEW.actor, true);
  IF NEW.simulated_eac <> NEW.base_eac + NEW.cost_delta THEN
    RAISE EXCEPTION 'Simulated EAC must equal base EAC plus cost delta' USING ERRCODE = '23514';
  END IF;
  IF NEW.simulated_margin <> (NEW.base_revenue + NEW.revenue_delta) - NEW.simulated_eac THEN
    RAISE EXCEPTION 'Simulated margin must reconcile to simulated revenue minus EAC' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;

CREATE TRIGGER validate_ai_commercial_sim_insert
  BEFORE INSERT ON ai_commercial_simulations
  FOR EACH ROW EXECUTE FUNCTION validate_ai_commercial_simulation();

CREATE TRIGGER immutable_ai_commercial_simulations
  BEFORE UPDATE OR DELETE ON ai_commercial_simulations
  FOR EACH ROW EXECUTE FUNCTION deny_change();

CREATE TABLE ai_intelligence_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id uuid NOT NULL REFERENCES projects(id),
  assistant_role text NOT NULL CHECK (assistant_role IN ('project_manager','planning','commercial','procurement','site','document','risk','executive','search','voice_draft','photo_draft')),
  actor text NOT NULL,
  query_text text NOT NULL CHECK (length(trim(query_text)) BETWEEN 1 AND 2400),
  abstained boolean NOT NULL DEFAULT false,
  citations jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(citations) = 'array'),
  untrusted_signals text[] NOT NULL DEFAULT '{}'::text[],
  processing_provider text NOT NULL CHECK (length(trim(processing_provider)) BETWEEN 1 AND 120),
  eval_tag text,
  operation uuid NOT NULL,
  fingerprint text NOT NULL,
  recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE (project_id, id),
  UNIQUE (project_id, actor, operation),
  FOREIGN KEY (project_id, actor) REFERENCES members(project_id, user_id)
);

CREATE TRIGGER immutable_ai_intelligence_logs
  BEFORE UPDATE OR DELETE ON ai_intelligence_logs
  FOR EACH ROW EXECUTE FUNCTION deny_change();
