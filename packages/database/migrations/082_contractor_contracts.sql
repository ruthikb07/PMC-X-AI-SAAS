CREATE TABLE contractor_contracts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id uuid NOT NULL REFERENCES projects(id),
  reference text NOT NULL CHECK(length(trim(reference)) BETWEEN 1 AND 64),
  title text NOT NULL CHECK(length(trim(title)) BETWEEN 1 AND 200),
  contractor_id uuid NOT NULL,
  contractor_revision integer NOT NULL,
  package_id uuid NOT NULL,
  currency text NOT NULL CHECK(currency IN ('AED','EUR','GBP','INR','USD')),
  contract_value numeric(32,2) NOT NULL CHECK(contract_value > 0),
  commencement_on date NOT NULL,
  completion_on date NOT NULL CHECK(completion_on >= commencement_on),
  defect_liability_days integer NOT NULL CHECK(defect_liability_days BETWEEN 0 AND 3650),
  retention_percent numeric(6,3) NOT NULL CHECK(retention_percent BETWEEN 0 AND 100),
  retention_cap numeric(32,2) NOT NULL CHECK(retention_cap >= 0),
  deduction_percent numeric(6,3) NOT NULL CHECK(deduction_percent BETWEEN 0 AND 100),
  deduction_basis text NOT NULL CHECK(length(trim(deduction_basis)) BETWEEN 1 AND 1000),
  advance_limit numeric(32,2) NOT NULL DEFAULT 0 CHECK(advance_limit >= 0),
  scope text NOT NULL CHECK(length(trim(scope)) BETWEEN 1 AND 2000),
  document_id uuid NOT NULL,
  document_revision integer NOT NULL,
  actor text NOT NULL,
  operation uuid NOT NULL,
  fingerprint text NOT NULL,
  submitted_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE(project_id,id),
  UNIQUE(project_id,actor,operation),
  FOREIGN KEY(project_id,contractor_id,contractor_revision) REFERENCES contractor_revisions(project_id,contractor_id,revision),
  FOREIGN KEY(project_id,package_id) REFERENCES packages(project_id,id),
  FOREIGN KEY(project_id,document_id) REFERENCES documents(project_id,id),
  FOREIGN KEY(document_id,document_revision) REFERENCES document_revisions(document_id,revision),
  FOREIGN KEY(project_id,actor) REFERENCES members(project_id,user_id)
);
CREATE UNIQUE INDEX contractor_contract_reference ON contractor_contracts(project_id,upper(trim(reference)));

CREATE TABLE contractor_contract_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id uuid NOT NULL,
  contract_id uuid NOT NULL,
  version integer NOT NULL CHECK(version > 0),
  action text NOT NULL CHECK(action IN ('approve','return','suspend','reinstate','close')),
  reason text NOT NULL CHECK(length(trim(reason)) BETWEEN 1 AND 1600),
  actor text NOT NULL,
  operation uuid NOT NULL,
  fingerprint text NOT NULL,
  recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE(project_id,id),
  UNIQUE(project_id,contract_id,version),
  UNIQUE(project_id,actor,operation),
  FOREIGN KEY(project_id,contract_id) REFERENCES contractor_contracts(project_id,id),
  FOREIGN KEY(project_id,actor) REFERENCES members(project_id,user_id)
);

CREATE TABLE contractor_contract_amendments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id uuid NOT NULL,
  contract_id uuid NOT NULL,
  amendment_number integer NOT NULL CHECK(amendment_number > 0),
  reference text NOT NULL CHECK(length(trim(reference)) BETWEEN 1 AND 64),
  value_delta numeric(32,2) NOT NULL,
  new_completion_on date,
  new_retention_percent numeric(6,3) CHECK(new_retention_percent IS NULL OR new_retention_percent BETWEEN 0 AND 100),
  new_retention_cap numeric(32,2) CHECK(new_retention_cap IS NULL OR new_retention_cap >= 0),
  reason text NOT NULL CHECK(length(trim(reason)) BETWEEN 1 AND 1600),
  document_id uuid NOT NULL,
  document_revision integer NOT NULL,
  actor text NOT NULL,
  operation uuid NOT NULL,
  fingerprint text NOT NULL,
  submitted_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE(project_id,id),
  UNIQUE(project_id,contract_id,amendment_number),
  UNIQUE(project_id,actor,operation),
  FOREIGN KEY(project_id,contract_id) REFERENCES contractor_contracts(project_id,id),
  FOREIGN KEY(project_id,document_id) REFERENCES documents(project_id,id),
  FOREIGN KEY(document_id,document_revision) REFERENCES document_revisions(document_id,revision),
  FOREIGN KEY(project_id,actor) REFERENCES members(project_id,user_id),
  CHECK(value_delta <> 0 OR new_completion_on IS NOT NULL OR new_retention_percent IS NOT NULL OR new_retention_cap IS NOT NULL)
);
CREATE UNIQUE INDEX contract_amendment_ref ON contractor_contract_amendments(project_id,upper(trim(reference)));

CREATE TABLE contractor_contract_amendment_reviews (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id uuid NOT NULL,
  amendment_id uuid NOT NULL UNIQUE,
  decision text NOT NULL CHECK(decision IN ('approved','returned')),
  reason text NOT NULL CHECK(length(trim(reason)) BETWEEN 1 AND 1600),
  actor text NOT NULL,
  operation uuid NOT NULL,
  fingerprint text NOT NULL,
  reviewed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE(project_id,id),
  UNIQUE(project_id,actor,operation),
  FOREIGN KEY(project_id,amendment_id) REFERENCES contractor_contract_amendments(project_id,id),
  FOREIGN KEY(project_id,actor) REFERENCES members(project_id,user_id)
);

CREATE VIEW contractor_contract_register AS
  SELECT c.*,
    coalesce(v.version, 0) AS version,
    v.actor AS last_actor,
    CASE v.action
      WHEN 'approve' THEN 'active'
      WHEN 'return' THEN 'returned'
      WHEN 'suspend' THEN 'suspended'
      WHEN 'reinstate' THEN 'active'
      WHEN 'close' THEN 'closed'
      ELSE 'submitted'
    END AS status,
    app.actor AS approved_by,
    app.recorded_at AS approved_at
  FROM contractor_contracts c
  LEFT JOIN LATERAL (
    SELECT version, actor, action FROM contractor_contract_events
    WHERE project_id = c.project_id AND contract_id = c.id
    ORDER BY version DESC LIMIT 1
  ) v ON true
  LEFT JOIN LATERAL (
    SELECT actor, recorded_at FROM contractor_contract_events
    WHERE project_id = c.project_id AND contract_id = c.id AND action = 'approve'
    ORDER BY version DESC LIMIT 1
  ) app ON true;

CREATE VIEW effective_contractor_contracts AS
  WITH approved_amds AS (
    SELECT a.project_id, a.contract_id,
      count(*)::int AS amendment_count,
      coalesce(sum(a.value_delta), 0)::numeric(32,2) AS value_delta,
      (array_agg(a.new_completion_on ORDER BY a.amendment_number DESC) FILTER (WHERE a.new_completion_on IS NOT NULL))[1] AS latest_completion_on,
      (array_agg(a.new_retention_percent ORDER BY a.amendment_number DESC) FILTER (WHERE a.new_retention_percent IS NOT NULL))[1] AS latest_retention_percent,
      (array_agg(a.new_retention_cap ORDER BY a.amendment_number DESC) FILTER (WHERE a.new_retention_cap IS NOT NULL))[1] AS latest_retention_cap
    FROM contractor_contract_amendments a
    JOIN contractor_contract_amendment_reviews r ON (r.project_id,r.amendment_id) = (a.project_id,a.id)
    WHERE r.decision = 'approved'
    GROUP BY a.project_id, a.contract_id
  )
  SELECT r.*,
    coalesce(am.amendment_count, 0) AS approved_amendments_count,
    coalesce(am.value_delta, 0)::numeric(32,2) AS approved_value_delta,
    (r.contract_value + coalesce(am.value_delta, 0))::numeric(32,2) AS effective_contract_value,
    coalesce(am.latest_completion_on, r.completion_on) AS effective_completion_on,
    coalesce(am.latest_retention_percent, r.retention_percent) AS effective_retention_percent,
    coalesce(am.latest_retention_cap, r.retention_cap) AS effective_retention_cap
  FROM contractor_contract_register r
  LEFT JOIN approved_amds am ON (am.project_id,am.contract_id) = (r.project_id,r.id);

ALTER TABLE work_orders
  ADD COLUMN contract_id uuid,
  ADD FOREIGN KEY(project_id, contract_id) REFERENCES contractor_contracts(project_id, id);

CREATE FUNCTION validate_contractor_contract_write() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  prior effective_contractor_contracts%ROWTYPE;
  amd contractor_contract_amendments%ROWTYPE;
  doc_rev integer;
  next_num integer;
  active_ct boolean;
  latest_rev integer;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended(NEW.project_id::text,5));
  PERFORM pg_advisory_xact_lock(hashtextextended(NEW.project_id::text,7));
  PERFORM pg_advisory_xact_lock(hashtextextended(NEW.project_id::text,82));

  PERFORM 1 FROM members WHERE project_id = NEW.project_id AND user_id = NEW.actor AND role = 'manager' AND revoked_at IS NULL FOR SHARE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Project manager required' USING ERRCODE = 'P0403';
  END IF;

  IF TG_TABLE_NAME = 'contractor_contracts' THEN
    SELECT revision, active INTO latest_rev, active_ct FROM contractor_revisions
      WHERE project_id = NEW.project_id AND contractor_id = NEW.contractor_id ORDER BY revision DESC LIMIT 1;
    IF NOT FOUND OR NOT active_ct OR latest_rev <> NEW.contractor_revision THEN
      RAISE EXCEPTION 'Select the current active contractor profile' USING ERRCODE = 'P0409';
    END IF;
    PERFORM 1 FROM documents WHERE project_id = NEW.project_id AND id = NEW.document_id FOR SHARE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Signed contract document unavailable' USING ERRCODE = 'P0409';
    END IF;
    SELECT max(revision) INTO doc_rev FROM document_revisions WHERE project_id = NEW.project_id AND document_id = NEW.document_id;
    IF doc_rev IS DISTINCT FROM NEW.document_revision THEN
      RAISE EXCEPTION 'Select the current issued revision of the contract agreement document' USING ERRCODE = 'P0409';
    END IF;

  ELSIF TG_TABLE_NAME = 'contractor_contract_events' THEN
    SELECT * INTO prior FROM effective_contractor_contracts WHERE project_id = NEW.project_id AND id = NEW.contract_id;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Contractor contract unavailable' USING ERRCODE = 'P0409';
    END IF;
    IF prior.version + 1 <> NEW.version THEN
      RAISE EXCEPTION 'Refresh the contract before recording this decision' USING ERRCODE = 'P0409';
    END IF;
    IF NEW.action IN ('approve','return') AND prior.status = 'submitted' THEN
      IF prior.actor = NEW.actor THEN
        RAISE EXCEPTION 'A different project manager must approve or return this contract' USING ERRCODE = 'P0403';
      END IF;
      IF NEW.action = 'approve' THEN
        SELECT max(revision) INTO doc_rev FROM document_revisions WHERE project_id = NEW.project_id AND document_id = prior.document_id;
        IF doc_rev IS DISTINCT FROM prior.document_revision THEN
          RAISE EXCEPTION 'Contract agreement document was superseded; return and resubmit against current revision' USING ERRCODE = 'P0409';
        END IF;
      END IF;
    ELSIF NEW.action IN ('suspend','close') AND prior.status = 'active' THEN
      IF NEW.action = 'close' AND EXISTS (
        SELECT 1 FROM contractor_contract_amendments a
        LEFT JOIN contractor_contract_amendment_reviews r ON (r.project_id,r.amendment_id) = (a.project_id,a.id)
        WHERE a.project_id = NEW.project_id AND a.contract_id = NEW.contract_id AND r.id IS NULL
      ) THEN
        RAISE EXCEPTION 'Review all pending contract amendments before closing this contract' USING ERRCODE = 'P0409';
      END IF;
    ELSIF NEW.action = 'reinstate' AND prior.status = 'suspended' THEN
      IF prior.last_actor = NEW.actor THEN
        RAISE EXCEPTION 'A different project manager must reinstate a suspended contract' USING ERRCODE = 'P0403';
      END IF;
    ELSE
      RAISE EXCEPTION 'This contract lifecycle action is no longer available' USING ERRCODE = 'P0409';
    END IF;

  ELSIF TG_TABLE_NAME = 'contractor_contract_amendments' THEN
    SELECT * INTO prior FROM effective_contractor_contracts WHERE project_id = NEW.project_id AND id = NEW.contract_id;
    IF NOT FOUND OR prior.status <> 'active' THEN
      RAISE EXCEPTION 'Select an active approved contract for amendments' USING ERRCODE = 'P0409';
    END IF;
    IF EXISTS (
      SELECT 1 FROM contractor_contract_amendments a
      LEFT JOIN contractor_contract_amendment_reviews r ON (r.project_id,r.amendment_id) = (a.project_id,a.id)
      WHERE a.project_id = NEW.project_id AND a.contract_id = NEW.contract_id AND r.id IS NULL
    ) THEN
      RAISE EXCEPTION 'Review the pending amendment on this contract first' USING ERRCODE = 'P0409';
    END IF;
    SELECT coalesce(max(amendment_number),0) + 1 INTO next_num
      FROM contractor_contract_amendments WHERE project_id = NEW.project_id AND contract_id = NEW.contract_id;
    IF NEW.amendment_number <> next_num THEN
      RAISE EXCEPTION 'Refresh the contract amendment sequence' USING ERRCODE = 'P0409';
    END IF;
    IF prior.effective_contract_value + NEW.value_delta <= 0 THEN
      RAISE EXCEPTION 'Contract amendment cannot reduce effective contract value to zero or below' USING ERRCODE = '23514';
    END IF;
    IF NEW.new_completion_on IS NOT NULL AND NEW.new_completion_on < prior.commencement_on THEN
      RAISE EXCEPTION 'Amended completion date cannot precede contract commencement date' USING ERRCODE = '23514';
    END IF;
    PERFORM 1 FROM documents WHERE project_id = NEW.project_id AND id = NEW.document_id FOR SHARE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Amendment document unavailable' USING ERRCODE = 'P0409';
    END IF;
    SELECT max(revision) INTO doc_rev FROM document_revisions WHERE project_id = NEW.project_id AND document_id = NEW.document_id;
    IF doc_rev IS DISTINCT FROM NEW.document_revision THEN
      RAISE EXCEPTION 'Select the current issued amendment document revision' USING ERRCODE = 'P0409';
    END IF;

  ELSE
    SELECT * INTO amd FROM contractor_contract_amendments WHERE project_id = NEW.project_id AND id = NEW.amendment_id;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Contract amendment unavailable' USING ERRCODE = 'P0409';
    END IF;
    IF amd.actor = NEW.actor THEN
      RAISE EXCEPTION 'A different project manager must review this contract amendment' USING ERRCODE = 'P0403';
    END IF;
    IF NEW.decision = 'approved' THEN
      SELECT * INTO prior FROM effective_contractor_contracts WHERE project_id = NEW.project_id AND id = amd.contract_id;
      IF prior.status <> 'active' THEN
        RAISE EXCEPTION 'Contract is no longer active for amendment approval' USING ERRCODE = 'P0409';
      END IF;
      SELECT max(revision) INTO doc_rev FROM document_revisions WHERE project_id = NEW.project_id AND document_id = amd.document_id;
      IF doc_rev IS DISTINCT FROM amd.document_revision THEN
        RAISE EXCEPTION 'Amendment document was superseded; return and resubmit against current revision' USING ERRCODE = 'P0409';
      END IF;
    END IF;
  END IF;
  RETURN NEW;
END $$;

CREATE FUNCTION validate_work_order_contract_link() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  ct effective_contractor_contracts%ROWTYPE;
  boq_curr text;
  wo work_orders%ROWTYPE;
  committed_sum numeric(32,2);
  order_sum numeric(32,2);
BEGIN
  IF TG_TABLE_NAME = 'work_orders' THEN
    IF NEW.contract_id IS NULL THEN
      RETURN NEW;
    END IF;
    PERFORM pg_advisory_xact_lock(hashtextextended(NEW.project_id::text,5));
    PERFORM pg_advisory_xact_lock(hashtextextended(NEW.project_id::text,7));
    PERFORM pg_advisory_xact_lock(hashtextextended(NEW.project_id::text,82));
    SELECT * INTO ct FROM effective_contractor_contracts WHERE project_id = NEW.project_id AND id = NEW.contract_id;
    IF NOT FOUND OR ct.status <> 'active' THEN
      RAISE EXCEPTION 'Select an active approved contractor contract' USING ERRCODE = 'P0409';
    END IF;
    SELECT currency INTO boq_curr FROM boq_versions WHERE project_id = NEW.project_id AND revision = NEW.boq_revision;
    IF ct.contractor_id <> NEW.contractor_id OR ct.package_id <> NEW.package_id OR ct.currency <> boq_curr THEN
      RAISE EXCEPTION 'Work order contractor, package and currency must match the linked contract' USING ERRCODE = 'P0409';
    END IF;
  ELSE
    IF NEW.decision <> 'issued' THEN
      RETURN NEW;
    END IF;
    SELECT * INTO wo FROM work_orders WHERE project_id = NEW.project_id AND id = NEW.order_id;
    IF wo.contract_id IS NULL THEN
      RETURN NEW;
    END IF;
    PERFORM pg_advisory_xact_lock(hashtextextended(NEW.project_id::text,5));
    PERFORM pg_advisory_xact_lock(hashtextextended(NEW.project_id::text,7));
    PERFORM pg_advisory_xact_lock(hashtextextended(NEW.project_id::text,82));
    SELECT * INTO ct FROM effective_contractor_contracts WHERE project_id = NEW.project_id AND id = wo.contract_id;
    IF NOT FOUND OR ct.status <> 'active' THEN
      RAISE EXCEPTION 'Linked contractor contract is not active for issuance' USING ERRCODE = 'P0409';
    END IF;
    SELECT coalesce(sum(l.amount),0)::numeric(32,2) INTO committed_sum
      FROM work_orders o
      JOIN work_order_decisions d ON (d.project_id,d.order_id) = (o.project_id,o.id) AND d.decision = 'issued'
      JOIN effective_work_order_lines l ON (l.project_id,l.order_id) = (o.project_id,o.id)
      WHERE o.project_id = NEW.project_id AND o.contract_id = wo.contract_id;
    SELECT coalesce(sum(amount),0)::numeric(32,2) INTO order_sum
      FROM work_order_lines WHERE project_id = NEW.project_id AND order_id = NEW.order_id;
    IF committed_sum + order_sum > ct.effective_contract_value THEN
      RAISE EXCEPTION 'Issuing this work order exceeds the effective approved contract value' USING ERRCODE = 'P0409';
    END IF;
  END IF;
  RETURN NEW;
END $$;

CREATE TRIGGER validate_contractor_contract BEFORE INSERT ON contractor_contracts FOR EACH ROW EXECUTE FUNCTION validate_contractor_contract_write();
CREATE TRIGGER validate_contractor_contract_event BEFORE INSERT ON contractor_contract_events FOR EACH ROW EXECUTE FUNCTION validate_contractor_contract_write();
CREATE TRIGGER validate_contractor_contract_amendment BEFORE INSERT ON contractor_contract_amendments FOR EACH ROW EXECUTE FUNCTION validate_contractor_contract_write();
CREATE TRIGGER validate_contractor_contract_amendment_review BEFORE INSERT ON contractor_contract_amendment_reviews FOR EACH ROW EXECUTE FUNCTION validate_contractor_contract_write();
CREATE TRIGGER validate_wo_contract_insert BEFORE INSERT ON work_orders FOR EACH ROW EXECUTE FUNCTION validate_work_order_contract_link();
CREATE TRIGGER zz_validate_wo_contract_issue BEFORE INSERT ON work_order_decisions FOR EACH ROW EXECUTE FUNCTION validate_work_order_contract_link();

CREATE TRIGGER immutable_contractor_contracts BEFORE UPDATE OR DELETE ON contractor_contracts FOR EACH ROW EXECUTE FUNCTION deny_change();
CREATE TRIGGER immutable_contractor_contract_events BEFORE UPDATE OR DELETE ON contractor_contract_events FOR EACH ROW EXECUTE FUNCTION deny_change();
CREATE TRIGGER immutable_contractor_contract_amendments BEFORE UPDATE OR DELETE ON contractor_contract_amendments FOR EACH ROW EXECUTE FUNCTION deny_change();
CREATE TRIGGER immutable_contractor_contract_amendment_reviews BEFORE UPDATE OR DELETE ON contractor_contract_amendment_reviews FOR EACH ROW EXECUTE FUNCTION deny_change();
