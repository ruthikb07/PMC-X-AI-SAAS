-- Original answers remain immutable alongside their citations.
ALTER TABLE ai_intelligence_logs
  ADD COLUMN answer_snapshot jsonb CHECK (jsonb_typeof(answer_snapshot) = 'object'),
  ADD COLUMN answered_as_manager boolean;
