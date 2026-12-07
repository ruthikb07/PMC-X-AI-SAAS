CREATE TABLE handover_checklists (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), project_id uuid NOT NULL, reference text NOT NULL CHECK(length(trim(reference)) BETWEEN 1 AND 80),
 package_id uuid NOT NULL, title text NOT NULL CHECK(length(trim(title)) BETWEEN 1 AND 160),
 due_on date NOT NULL, items text[] NOT NULL CHECK(cardinality(items) BETWEEN 1 AND 40 AND array_position(items,NULL) IS NULL),
 actor text NOT NULL, operation uuid NOT NULL, fingerprint text NOT NULL, issued_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 UNIQUE(project_id,id), UNIQUE(project_id,actor,operation),
 FOREIGN KEY(project_id,package_id) REFERENCES packages(project_id,id), FOREIGN KEY(project_id,actor) REFERENCES members
);
CREATE UNIQUE INDEX handover_checklist_reference ON handover_checklists(project_id,lower(trim(reference)));
CREATE TABLE handover_check_events (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), project_id uuid NOT NULL, checklist_id uuid NOT NULL,
 item_number integer NOT NULL CHECK(item_number>0), revision integer NOT NULL CHECK(revision>0),
 action text NOT NULL CHECK(action IN ('submitted','returned','verified','reopened')),
 reason text NOT NULL CHECK(length(trim(reason)) BETWEEN 1 AND 2000),
 document_id uuid, document_revision integer, actor text NOT NULL, operation uuid NOT NULL, fingerprint text NOT NULL,
 recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(), UNIQUE(checklist_id,item_number,revision), UNIQUE(project_id,actor,operation),
 CHECK((document_id IS NOT NULL)=(action='submitted') AND (document_revision IS NOT NULL)=(action='submitted')),
 FOREIGN KEY(project_id,checklist_id) REFERENCES handover_checklists(project_id,id), FOREIGN KEY(project_id,actor) REFERENCES members,
 FOREIGN KEY(project_id,document_id) REFERENCES documents(project_id,id), FOREIGN KEY(document_id,document_revision) REFERENCES document_revisions(document_id,revision)
);
CREATE TABLE handover_checklist_closures (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),project_id uuid NOT NULL,checklist_id uuid NOT NULL UNIQUE,
 reason text NOT NULL CHECK(length(trim(reason)) BETWEEN 1 AND 2000),actor text NOT NULL,operation uuid NOT NULL,fingerprint text NOT NULL,
 recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(), UNIQUE(project_id,actor,operation),
 FOREIGN KEY(project_id,checklist_id) REFERENCES handover_checklists(project_id,id),FOREIGN KEY(project_id,actor) REFERENCES members
);
CREATE FUNCTION validate_handover_check() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE list handover_checklists%ROWTYPE; prior handover_check_events%ROWTYPE; member_role text; evidence record;
BEGIN
 SELECT role INTO member_role FROM members WHERE project_id=NEW.project_id AND user_id=NEW.actor AND revoked_at IS NULL FOR SHARE;
 IF member_role IS NULL THEN RAISE EXCEPTION 'Project access required' USING ERRCODE='P0403'; END IF;
 IF TG_TABLE_NAME='handover_checklists' THEN
   IF member_role<>'manager' THEN RAISE EXCEPTION 'A project manager must issue the checklist' USING ERRCODE='P0403'; END IF;
   IF (SELECT count(DISTINCT lower(trim(item))) FROM unnest(NEW.items) AS item WHERE length(trim(item)) BETWEEN 1 AND 240)<>cardinality(NEW.items)
   THEN RAISE EXCEPTION 'Each checklist item needs a distinct description' USING ERRCODE='23514'; END IF;
   RETURN NEW;
 END IF;
 SELECT * INTO list FROM handover_checklists WHERE project_id=NEW.project_id AND id=NEW.checklist_id FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Unknown checklist for this project' USING ERRCODE='23503'; END IF;
 IF EXISTS(SELECT 1 FROM handover_checklist_closures WHERE checklist_id=list.id)
 THEN RAISE EXCEPTION 'This checklist is closed' USING ERRCODE='P0409'; END IF;
 IF TG_TABLE_NAME='handover_checklist_closures' THEN
   IF member_role<>'manager' THEN RAISE EXCEPTION 'Manager required to close the checklist' USING ERRCODE='P0403'; END IF;
   IF (SELECT count(*) FROM (SELECT DISTINCT ON(item_number) action FROM handover_check_events WHERE checklist_id=list.id ORDER BY item_number,revision DESC) item WHERE action='verified')<>cardinality(list.items)
   THEN RAISE EXCEPTION 'Every item needs independent verification' USING ERRCODE='P0409'; END IF;
   FOR evidence IN SELECT DISTINCT document_id,document_revision FROM (
      SELECT DISTINCT ON(item_number) document_id,document_revision FROM handover_check_events
      WHERE checklist_id=list.id AND action='submitted' ORDER BY item_number,revision DESC
    ) latest ORDER BY document_id,document_revision LOOP
      PERFORM require_current_project_document(NEW.project_id,evidence.document_id,evidence.document_revision);
   END LOOP;
   RETURN NEW;
 END IF;
 IF NEW.item_number>cardinality(list.items) THEN RAISE EXCEPTION 'Unknown checklist item' USING ERRCODE='23514'; END IF;
 SELECT * INTO prior FROM handover_check_events WHERE checklist_id=list.id AND item_number=NEW.item_number ORDER BY revision DESC LIMIT 1;
 IF NEW.revision<>coalesce(prior.revision,0)+1 THEN RAISE EXCEPTION 'Item changed. Refresh the checklist' USING ERRCODE='P0409'; END IF;
 IF NEW.action='submitted' THEN
   IF prior.action IN ('submitted','verified') THEN RAISE EXCEPTION 'This item cannot receive another submission yet' USING ERRCODE='P0409'; END IF;
   PERFORM require_current_project_document(NEW.project_id,NEW.document_id,NEW.document_revision);
 ELSE
   IF member_role<>'manager' OR (NEW.action<>'reopened' AND prior.actor=NEW.actor) THEN RAISE EXCEPTION 'Independent manager review required' USING ERRCODE='P0403'; END IF;
   IF (NEW.action='reopened' AND prior.action IS DISTINCT FROM 'verified') OR (NEW.action<>'reopened' AND prior.action IS DISTINCT FROM 'submitted')
   THEN RAISE EXCEPTION 'The requested decision does not apply to this item' USING ERRCODE='P0409'; END IF;
   IF NEW.action='verified' THEN PERFORM require_current_project_document(NEW.project_id,prior.document_id,prior.document_revision); END IF;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER validate_checklist BEFORE INSERT ON handover_checklists FOR EACH ROW EXECUTE FUNCTION validate_handover_check();
CREATE TRIGGER validate_check_event BEFORE INSERT ON handover_check_events FOR EACH ROW EXECUTE FUNCTION validate_handover_check();
CREATE TRIGGER validate_check_closure BEFORE INSERT ON handover_checklist_closures FOR EACH ROW EXECUTE FUNCTION validate_handover_check();
CREATE TRIGGER immutable_checklist BEFORE UPDATE OR DELETE ON handover_checklists FOR EACH ROW EXECUTE FUNCTION deny_change();
CREATE TRIGGER immutable_check_event BEFORE UPDATE OR DELETE ON handover_check_events FOR EACH ROW EXECUTE FUNCTION deny_change();
CREATE TRIGGER immutable_check_closure BEFORE UPDATE OR DELETE ON handover_checklist_closures FOR EACH ROW EXECUTE FUNCTION deny_change();
