-- Item numbers are one-based and refer to the original immutable checklist revision.
CREATE VIEW nonconformance_sources AS
SELECT q.project_id, 'inspection'::text kind,q.id source_id,i.item,q.actor observer,
 t.name || ' R' || q.template_revision || ' · ' || q.area || ' · ' || t.items[i.item] label,
 q.notes[i.item] finding,q.work_date observed_on,q.photo_hash digest
FROM quality_inspections q JOIN inspection_templates t ON (t.project_id,t.code,t.revision)=(q.project_id,q.code,q.template_revision)
CROSS JOIN LATERAL generate_subscripts(q.outcomes,1) i(item) WHERE q.outcomes[i.item]='fail'
UNION ALL
SELECT r.project_id,'laboratory',r.id,0,r.actor,s.reference || ' · ' || s.method || ' R' || r.revision,
 r.measured || ' ' || s.unit || ' outside limits · ' || s.criteria_source,r.tested_on,e.digest
FROM material_lab_findings r JOIN material_samples s ON s.id=r.sample_id
JOIN document_revisions e ON (e.document_id,e.revision)=(r.document_id,r.document_revision)
WHERE r.finding='outside';

CREATE TABLE nonconformances (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),project_id uuid NOT NULL,reference text NOT NULL CHECK(length(trim(reference)) BETWEEN 1 AND 80),
 inspection_id uuid,item int,lab_result_id uuid, description text NOT NULL CHECK(length(trim(description)) BETWEEN 1 AND 2000),
 assignee text NOT NULL,due_on date NOT NULL,actor text NOT NULL REFERENCES "user"(id),operation uuid NOT NULL,fingerprint text NOT NULL,
 opened_at timestamptz NOT NULL DEFAULT now(), UNIQUE(project_id,id),UNIQUE(project_id,actor,operation),
 UNIQUE(project_id,inspection_id,item),UNIQUE(project_id,lab_result_id),
 FOREIGN KEY(project_id,inspection_id) REFERENCES quality_inspections(project_id,id),
 FOREIGN KEY(project_id,lab_result_id) REFERENCES material_lab_results(project_id,id),
 FOREIGN KEY(project_id,assignee) REFERENCES members(project_id,user_id),
 CHECK((inspection_id IS NOT NULL AND item IS NOT NULL AND item>0 AND lab_result_id IS NULL)
 OR (lab_result_id IS NOT NULL AND inspection_id IS NULL AND item IS NULL))
);
CREATE UNIQUE INDEX nonconformance_reference ON nonconformances(project_id,upper(trim(reference)));
CREATE TABLE nonconformance_events (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),project_id uuid NOT NULL,case_id uuid NOT NULL,revision int NOT NULL CHECK(revision>0),
 action text NOT NULL CHECK(action IN ('assigned','submitted','returned','closed')),reason text NOT NULL CHECK(length(trim(reason)) BETWEEN 1 AND 2000),
 assignee text,due_on date,document_id uuid,document_revision int, actor text NOT NULL REFERENCES "user"(id),operation uuid NOT NULL,fingerprint text NOT NULL,
 recorded_at timestamptz NOT NULL DEFAULT now(), UNIQUE(project_id,actor,operation), UNIQUE(project_id,case_id,revision),
 FOREIGN KEY(project_id,case_id) REFERENCES nonconformances(project_id,id),
 FOREIGN KEY(project_id,assignee) REFERENCES members(project_id,user_id),
 FOREIGN KEY(project_id,document_id) REFERENCES documents(project_id,id),
 FOREIGN KEY(document_id,document_revision) REFERENCES document_revisions(document_id,revision),
 CHECK((assignee IS NOT NULL)=(action='assigned') AND (due_on IS NOT NULL)=(action='assigned')),
 CHECK((document_id IS NOT NULL)=(action='submitted') AND (document_revision IS NOT NULL)=(action='submitted'))
);
CREATE VIEW nonconformance_register AS
SELECT n.*,coalesce(a.assignee,n.assignee) responsible,coalesce(a.due_on,n.due_on) current_due,
 coalesce(e.revision,0) revision,coalesce(e.action,'opened') status,e.actor last_actor
FROM nonconformances n
LEFT JOIN LATERAL (SELECT revision,action,actor FROM nonconformance_events WHERE case_id=n.id AND project_id=n.project_id ORDER BY revision DESC LIMIT 1)e ON true
LEFT JOIN LATERAL (SELECT assignee,due_on FROM nonconformance_events WHERE case_id=n.id AND project_id=n.project_id AND action='assigned' ORDER BY revision DESC LIMIT 1)a ON true;
CREATE FUNCTION check_nonconformance() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 PERFORM 1 FROM members WHERE project_id=NEW.project_id AND user_id=NEW.actor AND role='manager' AND revoked_at IS NULL FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Project manager access required to open a case' USING ERRCODE='23514'; END IF;
 IF NOT EXISTS(SELECT 1 FROM nonconformance_sources f WHERE f.project_id=NEW.project_id AND
 ((f.kind='inspection' AND f.source_id=NEW.inspection_id AND f.item=NEW.item) OR (f.kind='laboratory' AND f.source_id=NEW.lab_result_id))
 AND f.observed_on<=NEW.due_on) THEN RAISE EXCEPTION 'Choose an existing failed finding and a due date on or after observation' USING ERRCODE='23514'; END IF;
 PERFORM 1 FROM members WHERE project_id=NEW.project_id AND user_id=NEW.assignee AND revoked_at IS NULL FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Choose an active responsible person' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
CREATE FUNCTION check_nonconformance_event() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE c nonconformance_register%ROWTYPE; member_role text;
BEGIN
 PERFORM 1 FROM nonconformances WHERE project_id=NEW.project_id AND id=NEW.case_id FOR UPDATE;
 SELECT * INTO STRICT c FROM nonconformance_register WHERE project_id=NEW.project_id AND id=NEW.case_id;
 SELECT role INTO member_role FROM members WHERE project_id=NEW.project_id AND user_id=NEW.actor AND revoked_at IS NULL FOR SHARE;
 IF member_role IS NULL OR NEW.revision<>c.revision+1 OR c.status='closed'
 OR ((c.status='submitted')<>(NEW.action IN ('returned','closed')))
 OR (NEW.action='submitted' AND (c.responsible<>NEW.actor OR NOT EXISTS(SELECT 1 FROM documents WHERE project_id=NEW.project_id AND id=NEW.document_id AND audience='project')))
 OR (NEW.action<>'submitted' AND member_role<>'manager')
 OR (NEW.action IN ('returned','closed') AND c.last_actor=NEW.actor)
 THEN RAISE EXCEPTION 'Invalid non-conformance transition or authority' USING ERRCODE='23514'; END IF;
 IF NEW.action='assigned' THEN
  PERFORM 1 FROM members WHERE project_id=NEW.project_id AND user_id=NEW.assignee AND revoked_at IS NULL FOR SHARE;
  IF NOT FOUND OR EXISTS(SELECT 1 FROM nonconformance_sources f WHERE f.project_id=c.project_id AND
   ((f.kind='inspection' AND f.source_id=c.inspection_id AND f.item=c.item) OR (f.kind='laboratory' AND f.source_id=c.lab_result_id))
   AND NEW.due_on<f.observed_on) THEN RAISE EXCEPTION 'Invalid assignment or target date' USING ERRCODE='23514'; END IF;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER valid_nonconformance BEFORE INSERT ON nonconformances FOR EACH ROW EXECUTE FUNCTION check_nonconformance();
CREATE TRIGGER valid_nonconformance_event BEFORE INSERT ON nonconformance_events FOR EACH ROW EXECUTE FUNCTION check_nonconformance_event();
CREATE TRIGGER immutable_nonconformances BEFORE UPDATE OR DELETE ON nonconformances FOR EACH ROW EXECUTE FUNCTION deny_change();
CREATE TRIGGER immutable_nonconformance_events BEFORE UPDATE OR DELETE ON nonconformance_events FOR EACH ROW EXECUTE FUNCTION deny_change();
