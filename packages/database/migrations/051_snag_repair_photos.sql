ALTER TABLE snag_item_events DROP CONSTRAINT snag_item_events_check1,
 ADD COLUMN photo_key text, ADD COLUMN photo_hash text,
 ADD CONSTRAINT snag_evidence_kind CHECK(num_nonnulls(photo_key,document_id) = CASE WHEN action='repaired' THEN 1 ELSE 0 END),
 ADD CONSTRAINT snag_evidence_revision CHECK((document_id IS NULL)=(document_revision IS NULL)),
 ADD CONSTRAINT snag_evidence_digest CHECK((photo_key IS NULL)=(photo_hash IS NULL) AND photo_hash ~ '^[0-9a-f]{64}$'),
 ADD CONSTRAINT snag_evidence_path CHECK(photo_key IS NULL OR photo_key IN (
 project_id::text||'/'||photo_hash||'.jpg',project_id::text||'/'||photo_hash||'.png',
 'firebase/'||project_id::text||'/'||photo_hash||'.jpg','firebase/'||project_id::text||'/'||photo_hash||'.png'));
CREATE OR REPLACE FUNCTION check_snag_event() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE s snag_item_register%ROWTYPE; parent_list_id uuid;
BEGIN
 SELECT list_id INTO STRICT parent_list_id FROM snag_items WHERE project_id=NEW.project_id AND id=NEW.item_id;
 PERFORM lock_open_snag_list(NEW.project_id,parent_list_id);
 SELECT * INTO STRICT s FROM snag_item_register WHERE id=NEW.item_id;
 IF NEW.revision<>s.revision+1 OR s.status='verified' OR
  ((s.status='repaired')<>(NEW.action IN ('returned','verified'))) THEN
  RAISE EXCEPTION 'Snag changed or already verified' USING ERRCODE='23505';
 END IF;
 IF NEW.action='repaired' THEN
  PERFORM check_snag_owner(NEW.project_id,NEW.actor);
  IF s.responsible<>NEW.actor OR (NEW.document_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM documents WHERE project_id=NEW.project_id AND id=NEW.document_id AND audience='project'))
  THEN RAISE EXCEPTION 'Assigned owner and issued evidence required' USING ERRCODE='23514'; END IF;
 ELSE
  PERFORM snag_manager(NEW.project_id,NEW.actor);
  IF NEW.action='assigned' THEN
   PERFORM check_snag_owner(NEW.project_id,NEW.assignee);
   IF NEW.due_on < (SELECT greatest(l.walked_on,d.observed_on) FROM snag_lists l JOIN field_defects d ON d.id=s.defect_id WHERE l.id=s.list_id)
   THEN RAISE EXCEPTION 'Invalid due date' USING ERRCODE='23514'; END IF;
  ELSIF NEW.actor=s.last_actor THEN RAISE EXCEPTION 'Independent reviewer required' USING ERRCODE='23514';
  END IF;
 END IF;
 RETURN NEW;
END $$;
