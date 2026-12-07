-- A new invitation after removal cannot revive an earlier appointment or holding.
ALTER TABLE members ADD COLUMN permit_membership_epoch bigint NOT NULL DEFAULT 1;
CREATE FUNCTION bump_permit_membership_epoch() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF OLD.revoked_at IS NULL AND NEW.revoked_at IS NOT NULL THEN
  NEW.permit_membership_epoch := OLD.permit_membership_epoch + 1;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER permit_membership_removed BEFORE UPDATE OF revoked_at ON members
 FOR EACH ROW EXECUTE FUNCTION bump_permit_membership_epoch();

CREATE TABLE permit_appointments (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), project_id uuid NOT NULL, actor text NOT NULL, member_id text NOT NULL,
 permit_type text NOT NULL CHECK(length(trim(permit_type)) BETWEEN 1 AND 80 AND permit_type=lower(trim(permit_type))),
 membership_epoch bigint NOT NULL, revision integer NOT NULL CHECK(revision>0), active boolean NOT NULL,
 reason text NOT NULL CHECK(length(trim(reason)) BETWEEN 1 AND 2000), recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 operation uuid NOT NULL, fingerprint text NOT NULL, UNIQUE(project_id,id), UNIQUE(project_id,actor,operation),
 UNIQUE(project_id,member_id,permit_type,revision), FOREIGN KEY(project_id,actor) REFERENCES members,
 FOREIGN KEY(project_id,member_id) REFERENCES members
);
CREATE VIEW latest_permit_appointments AS
 SELECT DISTINCT ON(project_id,member_id,permit_type) * FROM permit_appointments
 ORDER BY project_id,member_id,permit_type,revision DESC;
CREATE VIEW current_permit_issuers AS
 SELECT a.* FROM latest_permit_appointments a JOIN members m ON m.project_id=a.project_id AND m.user_id=a.member_id
 WHERE a.active AND m.revoked_at IS NULL AND m.permit_membership_epoch=a.membership_epoch;

CREATE TABLE work_permits (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), project_id uuid NOT NULL, reference text NOT NULL CHECK(length(trim(reference)) BETWEEN 1 AND 80),
 permit_type text NOT NULL CHECK(length(trim(permit_type)) BETWEEN 1 AND 80 AND permit_type=lower(trim(permit_type))),
 location_id uuid NOT NULL, package_id uuid NOT NULL, actor text NOT NULL, holder text NOT NULL, holder_epoch bigint NOT NULL,
 work text NOT NULL CHECK(length(trim(work)) BETWEEN 1 AND 2000), hazards text NOT NULL CHECK(length(trim(hazards)) BETWEEN 1 AND 2000),
 controls text NOT NULL CHECK(length(trim(controls)) BETWEEN 1 AND 2000), valid_from timestamptz NOT NULL, valid_until timestamptz NOT NULL,
 document_id uuid NOT NULL, document_revision integer NOT NULL, operation uuid NOT NULL, fingerprint text NOT NULL,
 recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(), CHECK(valid_until>valid_from AND valid_until>recorded_at),
 UNIQUE(project_id,id), UNIQUE(project_id,actor,operation), FOREIGN KEY(project_id,actor) REFERENCES members,
 FOREIGN KEY(project_id,holder) REFERENCES members, FOREIGN KEY(project_id,location_id) REFERENCES locations(project_id,id),
 FOREIGN KEY(project_id,package_id) REFERENCES packages(project_id,id), FOREIGN KEY(project_id,document_id) REFERENCES documents(project_id,id),
 FOREIGN KEY(document_id,document_revision) REFERENCES document_revisions(document_id,revision)
);
CREATE UNIQUE INDEX unique_permit_reference ON work_permits(project_id,lower(trim(reference)));
CREATE TABLE permit_decisions (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), project_id uuid NOT NULL, permit_id uuid NOT NULL, revision integer NOT NULL CHECK(revision>0),
 action text NOT NULL CHECK(action IN ('issued','declined','withdrawn','acknowledged','suspended','closed')), actor text NOT NULL,
 finding text NOT NULL CHECK(length(trim(finding)) BETWEEN 1 AND 2000), appointment_id uuid, document_id uuid, document_revision integer,
 recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(), operation uuid NOT NULL, fingerprint text NOT NULL,
 CHECK((action IN ('issued','declined'))=(appointment_id IS NOT NULL)),
 CHECK((action='issued')=(document_id IS NOT NULL) AND (action='issued')=(document_revision IS NOT NULL)),
 UNIQUE(permit_id,revision), UNIQUE(project_id,actor,operation),
 FOREIGN KEY(project_id,actor) REFERENCES members, FOREIGN KEY(project_id,permit_id) REFERENCES work_permits(project_id,id),
 FOREIGN KEY(project_id,appointment_id) REFERENCES permit_appointments(project_id,id),
 FOREIGN KEY(project_id,document_id) REFERENCES documents(project_id,id), FOREIGN KEY(document_id,document_revision) REFERENCES document_revisions(document_id,revision)
);
CREATE VIEW work_permit_register AS
 SELECT w.*,coalesce(last.revision,0) revision,coalesce(last.action,'requested') last_action,
 issue.actor issuer,issue.appointment_id,issue.document_id issue_document,issue.document_revision issue_document_revision,
 CASE WHEN last.action IN ('declined','withdrawn','suspended','closed') THEN last.action
      WHEN w.valid_until<=statement_timestamp() THEN 'expired'
      WHEN h.revoked_at IS NOT NULL OR h.permit_membership_epoch<>w.holder_epoch THEN 'holder_unavailable'
      WHEN issue.id IS NOT NULL AND current_issuer.id IS NULL THEN 'authority_lapsed'
      WHEN EXISTS(SELECT 1 FROM document_revisions r WHERE (r.document_id=w.document_id AND r.revision>w.document_revision)
             OR (r.document_id=issue.document_id AND r.revision>issue.document_revision)) THEN 'evidence_superseded'
      WHEN last.action IS NULL THEN 'requested'
      WHEN last.action='issued' THEN 'awaiting_holder'
      WHEN w.valid_from>statement_timestamp() THEN 'scheduled'
      ELSE 'active' END status
 FROM work_permits w JOIN members h ON h.project_id=w.project_id AND h.user_id=w.holder
 LEFT JOIN LATERAL(SELECT revision,action FROM permit_decisions e WHERE e.permit_id=w.id ORDER BY revision DESC LIMIT 1) last ON true
 LEFT JOIN permit_decisions issue ON issue.permit_id=w.id AND issue.action='issued'
 LEFT JOIN current_permit_issuers current_issuer ON current_issuer.id=issue.appointment_id;
CREATE UNIQUE INDEX one_permit_issue ON permit_decisions(permit_id) WHERE action='issued';
CREATE TRIGGER immutable_permit_appointments BEFORE UPDATE OR DELETE ON permit_appointments FOR EACH ROW EXECUTE FUNCTION deny_change();
CREATE TRIGGER immutable_work_permits BEFORE UPDATE OR DELETE ON work_permits FOR EACH ROW EXECUTE FUNCTION deny_change();
CREATE TRIGGER immutable_permit_decisions BEFORE UPDATE OR DELETE ON permit_decisions FOR EACH ROW EXECUTE FUNCTION deny_change();
CREATE FUNCTION permit_evidence_current(p uuid, doc uuid, rev integer) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
 PERFORM 1 FROM documents WHERE id=doc AND project_id=p AND audience='project' FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Select an issued project document' USING ERRCODE='23514'; END IF;
 IF rev IS DISTINCT FROM (SELECT max(revision) FROM document_revisions WHERE document_id=doc) THEN
  RAISE EXCEPTION 'Select the current issued document revision' USING ERRCODE='P0409';
 END IF;
END $$;

CREATE FUNCTION check_permit_appointment() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE prev latest_permit_appointments%ROWTYPE;
BEGIN
 PERFORM pg_advisory_xact_lock(hashtextextended(NEW.project_id::text,9));
 IF NOT EXISTS(SELECT 1 FROM projects p JOIN companies c ON c.id=p.company_id
  JOIN members m ON m.project_id=p.id WHERE p.id=NEW.project_id AND c.owner_id=NEW.actor AND m.user_id=NEW.actor AND m.revoked_at IS NULL)
 THEN RAISE EXCEPTION 'Only the company owner may appoint permit issuers' USING ERRCODE='P0403'; END IF;
 SELECT permit_membership_epoch INTO NEW.membership_epoch FROM members WHERE project_id=NEW.project_id AND user_id=NEW.member_id AND revoked_at IS NULL FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Active issuer membership required' USING ERRCODE='23514'; END IF;
 SELECT * INTO prev FROM latest_permit_appointments WHERE project_id=NEW.project_id AND member_id=NEW.member_id AND permit_type=NEW.permit_type;
 IF NEW.revision<>coalesce(prev.revision,0)+1 OR
  NEW.active=coalesce(prev.active AND prev.membership_epoch=NEW.membership_epoch,false)
 THEN RAISE EXCEPTION 'Appointment changed or already has the requested status' USING ERRCODE='P0409'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER validate_permit_appointment BEFORE INSERT ON permit_appointments FOR EACH ROW EXECUTE FUNCTION check_permit_appointment();

CREATE FUNCTION check_work_permit() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 PERFORM pg_advisory_xact_lock(hashtextextended(NEW.project_id::text,9));
 PERFORM 1 FROM members WHERE project_id=NEW.project_id AND user_id=NEW.actor AND revoked_at IS NULL FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Active requester required' USING ERRCODE='P0403'; END IF;
 SELECT permit_membership_epoch INTO NEW.holder_epoch FROM members WHERE project_id=NEW.project_id AND user_id=NEW.holder AND revoked_at IS NULL FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Active permit holder required' USING ERRCODE='23514'; END IF;
 PERFORM permit_evidence_current(NEW.project_id,NEW.document_id,NEW.document_revision);
 RETURN NEW;
END $$;
CREATE TRIGGER validate_work_permit BEFORE INSERT ON work_permits FOR EACH ROW EXECUTE FUNCTION check_work_permit();

CREATE FUNCTION permit_actions(w work_permit_register, viewer text) RETURNS text[] LANGUAGE sql STABLE AS $$
 SELECT array_remove(ARRAY[
  CASE WHEN w.status='requested' AND independent THEN 'issued' END,
  CASE WHEN w.status='requested' AND independent THEN 'declined' END,
  CASE WHEN w.last_action='requested' AND w.actor=viewer THEN 'withdrawn' END,
  CASE WHEN w.status='awaiting_holder' AND w.holder=viewer THEN 'acknowledged' END,
  CASE WHEN w.last_action IN ('issued','acknowledged') AND responsible THEN 'suspended' END,
  CASE WHEN w.last_action IN ('issued','acknowledged','suspended') AND responsible THEN 'closed' END
 ],NULL) FROM (
 SELECT EXISTS(SELECT 1 FROM current_permit_issuers a WHERE a.project_id=w.project_id AND a.permit_type=w.permit_type AND a.member_id=viewer)
 AND viewer<>w.holder AND viewer<>w.actor AS independent,
 (m.role='manager' OR viewer=w.issuer OR viewer=w.holder) AS responsible
 FROM members m WHERE m.project_id=w.project_id AND m.user_id=viewer AND m.revoked_at IS NULL
 ) permissions;
$$;

CREATE FUNCTION check_permit_decision() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE prior work_permit_register%ROWTYPE;
BEGIN
 PERFORM pg_advisory_xact_lock(hashtextextended(NEW.project_id::text,9));
 PERFORM 1 FROM work_permits WHERE project_id=NEW.project_id AND id=NEW.permit_id FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Unknown project permit' USING ERRCODE='23503'; END IF;
 SELECT * INTO STRICT prior FROM work_permit_register WHERE id=NEW.permit_id;
 IF prior.revision+1<>NEW.revision THEN RAISE EXCEPTION 'Refresh the permit before deciding' USING ERRCODE='P0409'; END IF;
 IF NOT coalesce(NEW.action=ANY(permit_actions(prior,NEW.actor)),false) THEN
  RAISE EXCEPTION 'This decision requires an authorized participant and an eligible permit' USING ERRCODE='P0403';
 END IF;
 IF NEW.action IN ('issued','declined') THEN
  SELECT id INTO STRICT NEW.appointment_id FROM current_permit_issuers
   WHERE project_id=NEW.project_id AND member_id=NEW.actor AND permit_type=prior.permit_type;
 END IF;
 IF NEW.action IN ('issued','acknowledged') THEN
  PERFORM permit_evidence_current(NEW.project_id,prior.document_id,prior.document_revision);
  IF NEW.action='issued' THEN PERFORM permit_evidence_current(NEW.project_id,NEW.document_id,NEW.document_revision);
  ELSE PERFORM permit_evidence_current(NEW.project_id,prior.issue_document,prior.issue_document_revision); END IF;
  IF prior.valid_until<=clock_timestamp() THEN RAISE EXCEPTION 'Permit window expired' USING ERRCODE='P0409'; END IF;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER validate_permit_decision BEFORE INSERT ON permit_decisions FOR EACH ROW EXECUTE FUNCTION check_permit_decision();
