CREATE TABLE snag_lists (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), project_id uuid NOT NULL,
 reference text NOT NULL CHECK(length(trim(reference)) BETWEEN 1 AND 80),
 location_id uuid NOT NULL,package_id uuid NOT NULL,walked_on date NOT NULL,
 offset_minutes smallint NOT NULL CHECK(offset_minutes BETWEEN -720 AND 840),
 actor text NOT NULL,operation uuid NOT NULL,fingerprint text NOT NULL,recorded_at timestamptz NOT NULL DEFAULT now(),
 CHECK(walked_on<=((recorded_at AT TIME ZONE 'UTC')+offset_minutes*interval '1 minute')::date),
 UNIQUE(project_id,id),UNIQUE(project_id,actor,operation),
 FOREIGN KEY(project_id,location_id) REFERENCES locations(project_id,id),
 FOREIGN KEY(project_id,package_id) REFERENCES packages(project_id,id),
 FOREIGN KEY(project_id,actor) REFERENCES members(project_id,user_id)
);
CREATE UNIQUE INDEX snag_list_reference ON snag_lists(project_id,lower(trim(reference)));
CREATE TABLE snag_items (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),project_id uuid NOT NULL,list_id uuid NOT NULL,defect_id uuid NOT NULL,
 assignee text NOT NULL,due_on date NOT NULL, instruction text NOT NULL CHECK(length(trim(instruction)) BETWEEN 1 AND 2000),
 actor text NOT NULL,operation uuid NOT NULL,fingerprint text NOT NULL,recorded_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(project_id,id),UNIQUE(list_id,defect_id),UNIQUE(project_id,actor,operation),
 FOREIGN KEY(project_id,list_id) REFERENCES snag_lists(project_id,id),
 FOREIGN KEY(project_id,defect_id) REFERENCES field_defects(project_id,id),
 FOREIGN KEY(project_id,assignee) REFERENCES members(project_id,user_id),
 FOREIGN KEY(project_id,actor) REFERENCES members(project_id,user_id)
);
CREATE TABLE snag_item_events (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),project_id uuid NOT NULL,item_id uuid NOT NULL,
 revision integer NOT NULL CHECK(revision>0),action text NOT NULL CHECK(action IN ('assigned','repaired','returned','verified')),
 reason text NOT NULL CHECK(length(trim(reason)) BETWEEN 1 AND 2000),
 assignee text,due_on date,document_id uuid,document_revision integer,
 actor text NOT NULL,operation uuid NOT NULL,fingerprint text NOT NULL,recorded_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(item_id,revision),UNIQUE(project_id,actor,operation),
 FOREIGN KEY(project_id,item_id) REFERENCES snag_items(project_id,id),
 FOREIGN KEY(project_id,document_id) REFERENCES documents(project_id,id),
 FOREIGN KEY(document_id,document_revision) REFERENCES document_revisions(document_id,revision),
 FOREIGN KEY(project_id,assignee) REFERENCES members(project_id,user_id),
 FOREIGN KEY(project_id,actor) REFERENCES members(project_id,user_id),
 CHECK((assignee IS NOT NULL)=(action='assigned') AND (due_on IS NOT NULL)=(action='assigned')),
 CHECK((document_id IS NOT NULL)=(action='repaired') AND (document_revision IS NOT NULL)=(action='repaired'))
);
CREATE TABLE snag_closures (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),project_id uuid NOT NULL,list_id uuid NOT NULL UNIQUE,
 item_count integer NOT NULL CHECK(item_count>0),reason text NOT NULL CHECK(length(trim(reason)) BETWEEN 1 AND 2000),
 actor text NOT NULL,operation uuid NOT NULL,fingerprint text NOT NULL,recorded_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(project_id,actor,operation),
 FOREIGN KEY(project_id,list_id) REFERENCES snag_lists(project_id,id),
 FOREIGN KEY(project_id,actor) REFERENCES members(project_id,user_id)
);
CREATE VIEW snag_item_register AS
SELECT i.*,coalesce(a.assignee,i.assignee) responsible,coalesce(a.due_on,i.due_on) current_due,
 coalesce(e.revision,0) revision,coalesce(e.action,'open') status,e.actor last_actor
FROM snag_items i
LEFT JOIN LATERAL (SELECT revision,action,actor FROM snag_item_events WHERE item_id=i.id ORDER BY revision DESC LIMIT 1)e ON true
LEFT JOIN LATERAL (SELECT assignee,due_on FROM snag_item_events WHERE item_id=i.id AND action='assigned' ORDER BY revision DESC LIMIT 1)a ON true;

CREATE FUNCTION snag_manager(p uuid,who text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
 PERFORM 1 FROM members WHERE project_id=p AND user_id=who AND role='manager' AND revoked_at IS NULL FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Project manager required' USING ERRCODE='23514'; END IF;
END $$;
CREATE FUNCTION check_snag_list() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 PERFORM snag_manager(NEW.project_id,NEW.actor);
 RETURN NEW;
END $$;
CREATE FUNCTION lock_open_snag_list(p uuid,l uuid) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
 PERFORM 1 FROM snag_lists WHERE project_id=p AND id=l FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Unknown project snag list' USING ERRCODE='23503'; END IF;
 IF EXISTS(SELECT 1 FROM snag_closures WHERE list_id=l) THEN
  RAISE EXCEPTION 'Walkdown already closed' USING ERRCODE='23505';
 END IF;
END $$;
CREATE FUNCTION check_snag_owner(p uuid,who text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
 PERFORM 1 FROM members WHERE project_id=p AND user_id=who AND revoked_at IS NULL FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Choose an active snag owner' USING ERRCODE='23514'; END IF;
END $$;
CREATE FUNCTION check_snag_item() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 PERFORM snag_manager(NEW.project_id,NEW.actor);
 PERFORM lock_open_snag_list(NEW.project_id,NEW.list_id);
 PERFORM check_snag_owner(NEW.project_id,NEW.assignee);
 IF NOT EXISTS(SELECT 1 FROM snag_lists l JOIN field_defects d ON
 (d.project_id,d.location_id,d.package_id)=(l.project_id,l.location_id,l.package_id)
 WHERE l.id=NEW.list_id AND d.id=NEW.defect_id AND NEW.due_on>=greatest(l.walked_on,d.observed_on))
 THEN RAISE EXCEPTION 'Defect scope or due date mismatch' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
CREATE FUNCTION check_snag_event() RETURNS trigger LANGUAGE plpgsql AS $$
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
  IF s.responsible<>NEW.actor OR NOT EXISTS(SELECT 1 FROM documents WHERE project_id=NEW.project_id AND id=NEW.document_id AND audience='project')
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
CREATE FUNCTION check_snag_closure() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 PERFORM snag_manager(NEW.project_id,NEW.actor);
 PERFORM lock_open_snag_list(NEW.project_id,NEW.list_id);
 IF NEW.item_count<>(SELECT count(*) FROM snag_items WHERE list_id=NEW.list_id)
 OR EXISTS(SELECT 1 FROM snag_item_register WHERE list_id=NEW.list_id AND status<>'verified')
 THEN RAISE EXCEPTION 'Every current snag requires independent verification' USING ERRCODE='23505'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER valid_snag_list BEFORE INSERT ON snag_lists FOR EACH ROW EXECUTE FUNCTION check_snag_list();
CREATE TRIGGER valid_snag_item BEFORE INSERT ON snag_items FOR EACH ROW EXECUTE FUNCTION check_snag_item();
CREATE TRIGGER valid_snag_event BEFORE INSERT ON snag_item_events FOR EACH ROW EXECUTE FUNCTION check_snag_event();
CREATE TRIGGER valid_snag_closure BEFORE INSERT ON snag_closures FOR EACH ROW EXECUTE FUNCTION check_snag_closure();
CREATE TRIGGER immutable_snag_lists BEFORE UPDATE OR DELETE ON snag_lists FOR EACH ROW EXECUTE FUNCTION deny_change();
CREATE TRIGGER immutable_snag_items BEFORE UPDATE OR DELETE ON snag_items FOR EACH ROW EXECUTE FUNCTION deny_change();
CREATE TRIGGER immutable_snag_events BEFORE UPDATE OR DELETE ON snag_item_events FOR EACH ROW EXECUTE FUNCTION deny_change();
CREATE TRIGGER immutable_snag_closures BEFORE UPDATE OR DELETE ON snag_closures FOR EACH ROW EXECUTE FUNCTION deny_change();
