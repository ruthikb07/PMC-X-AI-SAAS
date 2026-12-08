-- Migration 087: Document repository (L01), controlled distribution (L11),
-- superseded work-instruction protection (L12), and configurable workflow engine (M01-M08).

-- 1. Document Repository Folders & Revisioned Filing (L01)
CREATE TABLE document_folders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id uuid NOT NULL REFERENCES projects(id),
  parent_folder_id uuid,
  code text NOT NULL CHECK (length(trim(code)) BETWEEN 1 AND 32),
  name text NOT NULL CHECK (length(trim(name)) BETWEEN 1 AND 120),
  classification text NOT NULL CHECK (classification IN ('general','drawing','work_instruction','specification','submittal','commercial')),
  audience text NOT NULL CHECK (audience IN ('project','procurement')),
  actor text NOT NULL,
  operation uuid NOT NULL,
  fingerprint text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE (project_id, id),
  UNIQUE (project_id, actor, operation),
  FOREIGN KEY (project_id, actor) REFERENCES members(project_id, user_id),
  FOREIGN KEY (project_id, parent_folder_id) REFERENCES document_folders(project_id, id)
);

CREATE UNIQUE INDEX document_folders_project_code
  ON document_folders (project_id, lower(trim(code)));

CREATE FUNCTION validate_document_folder() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  parent_row document_folders%ROWTYPE;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended(NEW.project_id::text, 87));
  PERFORM meeting_member_name(NEW.project_id, NEW.actor, true);
  IF NEW.parent_folder_id IS NOT NULL THEN
    SELECT * INTO STRICT parent_row
      FROM document_folders
      WHERE project_id = NEW.project_id AND id = NEW.parent_folder_id;
    IF parent_row.audience <> NEW.audience THEN
      RAISE EXCEPTION 'Subfolder audience must match parent folder' USING ERRCODE = '23514';
    END IF;
  END IF;
  RETURN NEW;
END $$;

CREATE TRIGGER validate_document_folder_insert
  BEFORE INSERT ON document_folders
  FOR EACH ROW EXECUTE FUNCTION validate_document_folder();

CREATE TRIGGER immutable_document_folders
  BEFORE UPDATE OR DELETE ON document_folders
  FOR EACH ROW EXECUTE FUNCTION deny_change();

CREATE TABLE document_filings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id uuid NOT NULL,
  document_id uuid NOT NULL,
  revision integer NOT NULL CHECK (revision > 0),
  folder_id uuid NOT NULL,
  classification text NOT NULL CHECK (classification IN ('general','drawing','work_instruction','specification','submittal','commercial')),
  discipline text NOT NULL CHECK (length(trim(discipline)) BETWEEN 1 AND 64),
  tags text[] NOT NULL DEFAULT '{}'::text[] CHECK (cardinality(tags) <= 20),
  managers_only boolean NOT NULL DEFAULT false,
  note text NOT NULL CHECK (length(trim(note)) BETWEEN 1 AND 1000),
  actor text NOT NULL,
  operation uuid NOT NULL,
  fingerprint text NOT NULL,
  recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE (project_id, document_id, revision),
  UNIQUE (project_id, actor, operation),
  FOREIGN KEY (project_id, document_id) REFERENCES documents(project_id, id),
  FOREIGN KEY (project_id, folder_id) REFERENCES document_folders(project_id, id),
  FOREIGN KEY (project_id, actor) REFERENCES members(project_id, user_id)
);

CREATE FUNCTION validate_document_filing() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  doc documents%ROWTYPE;
  fld document_folders%ROWTYPE;
  expected_rev integer;
  tag_item text;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended(NEW.project_id::text, 87));
  PERFORM meeting_member_name(NEW.project_id, NEW.actor, true);
  SELECT * INTO STRICT doc FROM documents WHERE project_id = NEW.project_id AND id = NEW.document_id;
  SELECT * INTO STRICT fld FROM document_folders WHERE project_id = NEW.project_id AND id = NEW.folder_id;
  IF doc.audience <> fld.audience THEN
    RAISE EXCEPTION 'Folder audience does not match document audience' USING ERRCODE = '23514';
  END IF;
  IF doc.audience = 'procurement' AND NOT NEW.managers_only THEN
    NEW.managers_only := true;
  END IF;
  FOREACH tag_item IN ARRAY NEW.tags LOOP
    IF tag_item IS NULL OR length(trim(tag_item)) NOT BETWEEN 1 AND 40 THEN
      RAISE EXCEPTION 'Invalid document tag' USING ERRCODE = '23514';
    END IF;
  END LOOP;
  SELECT COALESCE(max(revision), 0) + 1 INTO expected_rev
    FROM document_filings WHERE project_id = NEW.project_id AND document_id = NEW.document_id;
  IF NEW.revision <> expected_rev THEN
    RAISE EXCEPTION 'Refresh document filing before saving' USING ERRCODE = 'P0409';
  END IF;
  RETURN NEW;
END $$;

CREATE TRIGGER validate_document_filing_insert
  BEFORE INSERT ON document_filings
  FOR EACH ROW EXECUTE FUNCTION validate_document_filing();

CREATE TRIGGER immutable_document_filings
  BEFORE UPDATE OR DELETE ON document_filings
  FOR EACH ROW EXECUTE FUNCTION deny_change();

CREATE VIEW current_document_filings AS
  SELECT DISTINCT ON (f.document_id)
    f.id, f.project_id, f.document_id, f.revision, f.folder_id,
    fld.code AS folder_code, fld.name AS folder_name,
    f.classification, f.discipline, f.tags, f.managers_only, f.note, f.actor, f.recorded_at
  FROM document_filings f
  JOIN document_folders fld ON fld.id = f.folder_id AND fld.project_id = f.project_id
  ORDER BY f.document_id, f.revision DESC;

-- 2. Controlled Document Distribution & Read Receipts (L11 & L12)
CREATE TABLE controlled_distributions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id uuid NOT NULL REFERENCES projects(id),
  document_id uuid NOT NULL,
  document_revision integer NOT NULL,
  copy_series text NOT NULL CHECK (length(trim(copy_series)) BETWEEN 1 AND 48),
  purpose text NOT NULL CHECK (purpose IN ('construction','work_instruction','inspection','record')),
  instruction text NOT NULL CHECK (length(trim(instruction)) BETWEEN 1 AND 2000),
  acknowledge_by date NOT NULL,
  recipient_count integer NOT NULL CHECK (recipient_count BETWEEN 1 AND 100),
  actor text NOT NULL,
  operation uuid NOT NULL,
  fingerprint text NOT NULL,
  issued_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE (project_id, id),
  UNIQUE (project_id, actor, operation),
  FOREIGN KEY (project_id, actor) REFERENCES members(project_id, user_id),
  FOREIGN KEY (project_id, document_id) REFERENCES documents(project_id, id),
  FOREIGN KEY (document_id, document_revision) REFERENCES document_revisions(document_id, revision)
);

CREATE UNIQUE INDEX controlled_distribution_series
  ON controlled_distributions (project_id, lower(trim(copy_series)));

CREATE TABLE controlled_distribution_recipients (
  project_id uuid NOT NULL,
  distribution_id uuid NOT NULL,
  member_id text NOT NULL,
  copy_label text NOT NULL CHECK (length(trim(copy_label)) BETWEEN 1 AND 32),
  PRIMARY KEY (distribution_id, member_id),
  FOREIGN KEY (project_id, distribution_id) REFERENCES controlled_distributions(project_id, id),
  FOREIGN KEY (project_id, member_id) REFERENCES members(project_id, user_id)
);

CREATE TABLE controlled_distribution_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id uuid NOT NULL,
  distribution_id uuid NOT NULL,
  actor text NOT NULL,
  action text NOT NULL CHECK (action IN ('read_receipt','withdrawn')),
  note text NOT NULL CHECK (length(trim(note)) BETWEEN 1 AND 2000),
  verified_digest text CHECK (verified_digest IS NULL OR verified_digest ~ '^[0-9a-f]{64}$'),
  operation uuid NOT NULL,
  fingerprint text NOT NULL,
  recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE (project_id, actor, operation),
  UNIQUE (distribution_id, actor, action),
  FOREIGN KEY (project_id, distribution_id) REFERENCES controlled_distributions(project_id, id),
  FOREIGN KEY (project_id, actor) REFERENCES members(project_id, user_id)
);

CREATE UNIQUE INDEX single_controlled_withdrawal
  ON controlled_distribution_events (distribution_id)
  WHERE action = 'withdrawn';

CREATE FUNCTION check_controlled_distribution_insert() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  PERFORM meeting_member_name(NEW.project_id, NEW.actor, true);
  PERFORM require_current_project_document(NEW.project_id, NEW.document_id, NEW.document_revision);
  RETURN NEW;
END $$;

CREATE TRIGGER validate_controlled_distribution_insert
  BEFORE INSERT ON controlled_distributions
  FOR EACH ROW EXECUTE FUNCTION check_controlled_distribution_insert();

CREATE FUNCTION check_controlled_recipient() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  dist controlled_distributions%ROWTYPE;
BEGIN
  SELECT * INTO STRICT dist FROM controlled_distributions WHERE project_id = NEW.project_id AND id = NEW.distribution_id FOR UPDATE;
  IF (SELECT count(*) FROM controlled_distribution_recipients WHERE distribution_id = dist.id) >= dist.recipient_count THEN
    RAISE EXCEPTION 'Controlled recipient list is sealed' USING ERRCODE = '23514';
  END IF;
  PERFORM meeting_member_name(NEW.project_id, NEW.member_id, false);
  RETURN NEW;
END $$;

CREATE TRIGGER validate_controlled_recipient
  BEFORE INSERT ON controlled_distribution_recipients
  FOR EACH ROW EXECUTE FUNCTION check_controlled_recipient();

CREATE FUNCTION seal_controlled_distribution() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.recipient_count <> (SELECT count(*) FROM controlled_distribution_recipients WHERE distribution_id = NEW.id) THEN
    RAISE EXCEPTION 'Controlled distribution requires its complete recipient list' USING ERRCODE = '23514';
  END IF;
  RETURN NULL;
END $$;

CREATE CONSTRAINT TRIGGER seal_controlled_distribution_recipients
  AFTER INSERT ON controlled_distributions DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION seal_controlled_distribution();

CREATE FUNCTION check_controlled_distribution_event() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  dist controlled_distributions%ROWTYPE;
  doc_rev document_revisions%ROWTYPE;
  member_role text;
BEGIN
  SELECT * INTO dist FROM controlled_distributions WHERE project_id = NEW.project_id AND id = NEW.distribution_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Unknown controlled distribution' USING ERRCODE = '23503';
  END IF;
  SELECT role INTO member_role FROM members
    WHERE project_id = NEW.project_id AND user_id = NEW.actor AND revoked_at IS NULL FOR SHARE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Active project membership required' USING ERRCODE = 'P0403';
  END IF;
  IF EXISTS (
    SELECT 1 FROM controlled_distribution_events
    WHERE distribution_id = NEW.distribution_id AND action = 'withdrawn'
  ) THEN
    RAISE EXCEPTION 'This controlled copy distribution has been withdrawn' USING ERRCODE = 'P0409';
  END IF;
  IF NEW.action = 'withdrawn' THEN
    IF member_role <> 'manager' THEN
      RAISE EXCEPTION 'Project manager required to withdraw a controlled copy' USING ERRCODE = 'P0403';
    END IF;
  ELSE
    IF NOT EXISTS (
      SELECT 1 FROM controlled_distribution_recipients
      WHERE distribution_id = NEW.distribution_id AND member_id = NEW.actor
    ) THEN
      RAISE EXCEPTION 'Only an addressed holder can confirm read receipt' USING ERRCODE = 'P0403';
    END IF;
    PERFORM require_current_project_document(NEW.project_id, dist.document_id, dist.document_revision);
    IF NEW.verified_digest IS NOT NULL THEN
      SELECT * INTO STRICT doc_rev FROM document_revisions
        WHERE document_id = dist.document_id AND revision = dist.document_revision;
      IF lower(trim(NEW.verified_digest)) <> doc_rev.digest THEN
        RAISE EXCEPTION 'Controlled copy digest does not match issued revision' USING ERRCODE = '23514';
      END IF;
    END IF;
  END IF;
  RETURN NEW;
END $$;

CREATE TRIGGER validate_controlled_distribution_event
  BEFORE INSERT ON controlled_distribution_events
  FOR EACH ROW EXECUTE FUNCTION check_controlled_distribution_event();

CREATE TRIGGER immutable_controlled_distributions
  BEFORE UPDATE OR DELETE ON controlled_distributions
  FOR EACH ROW EXECUTE FUNCTION deny_change();
CREATE TRIGGER immutable_controlled_distribution_recipients
  BEFORE UPDATE OR DELETE ON controlled_distribution_recipients
  FOR EACH ROW EXECUTE FUNCTION deny_change();
CREATE TRIGGER immutable_controlled_distribution_events
  BEFORE UPDATE OR DELETE ON controlled_distribution_events
  FOR EACH ROW EXECUTE FUNCTION deny_change();

CREATE VIEW controlled_distribution_register AS
  SELECT
    cd.*,
    d.name AS document_name,
    dr.digest AS document_digest,
    dr.media_type AS document_media_type,
    (
      SELECT COALESCE(max(r2.revision), cd.document_revision)
      FROM document_revisions r2
      WHERE r2.document_id = cd.document_id
    ) AS current_revision,
    EXISTS (
      SELECT 1 FROM document_revisions r2
      WHERE r2.document_id = cd.document_id AND r2.revision > cd.document_revision
    ) AS superseded,
    w.recorded_at AS withdrawn_at,
    w.actor AS withdrawn_by,
    w.note AS withdrawal_reason,
    (
      SELECT count(*)::integer FROM controlled_distribution_events e
      WHERE e.distribution_id = cd.id AND e.action = 'read_receipt'
    ) AS acknowledged_count
  FROM controlled_distributions cd
  JOIN documents d ON d.id = cd.document_id
  JOIN document_revisions dr ON dr.document_id = cd.document_id AND dr.revision = cd.document_revision
  LEFT JOIN controlled_distribution_events w ON w.distribution_id = cd.id AND w.action = 'withdrawn';

-- Optional field-report work instruction reference with strict superseded-document block (L12)
ALTER TABLE reports
  ADD COLUMN IF NOT EXISTS work_instruction_id uuid,
  ADD COLUMN IF NOT EXISTS work_instruction_revision integer;

ALTER TABLE reports
  ADD CONSTRAINT reports_work_instruction_fkey
    FOREIGN KEY (work_instruction_id, work_instruction_revision)
    REFERENCES document_revisions(document_id, revision),
  ADD CONSTRAINT reports_work_instruction_pair_check
    CHECK ((work_instruction_id IS NULL) = (work_instruction_revision IS NULL));

CREATE FUNCTION check_report_work_instruction() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.work_instruction_id IS NOT NULL THEN
    PERFORM require_current_project_document(NEW.project_id, NEW.work_instruction_id, NEW.work_instruction_revision);
  END IF;
  RETURN NEW;
END $$;

CREATE TRIGGER validate_report_work_instruction
  BEFORE INSERT ON reports
  FOR EACH ROW EXECUTE FUNCTION check_report_work_instruction();

-- 3. Configurable Workflow Engine Extensions (M01-M08)
CREATE TABLE workflow_actor_authorities (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id uuid NOT NULL REFERENCES projects(id),
  member_id text NOT NULL,
  currency char(3) NOT NULL CHECK (currency IN ('AED','EUR','GBP','INR','USD')),
  max_amount numeric(18,2) NOT NULL CHECK (max_amount >= 0),
  revision integer NOT NULL CHECK (revision > 0),
  active boolean NOT NULL DEFAULT true,
  reason text NOT NULL CHECK (length(trim(reason)) BETWEEN 1 AND 1000),
  actor text NOT NULL,
  operation uuid NOT NULL,
  fingerprint text NOT NULL,
  recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE (project_id, member_id, currency, revision),
  UNIQUE (project_id, actor, operation),
  FOREIGN KEY (project_id, member_id) REFERENCES members(project_id, user_id),
  FOREIGN KEY (project_id, actor) REFERENCES members(project_id, user_id)
);

CREATE FUNCTION validate_workflow_authority() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  expected_rev integer;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended(NEW.project_id::text, 87));
  PERFORM meeting_member_name(NEW.project_id, NEW.actor, true);
  IF NOT EXISTS (
    SELECT 1 FROM projects p JOIN companies c ON c.id = p.company_id
    WHERE p.id = NEW.project_id AND c.owner_id = NEW.actor
  ) THEN
    RAISE EXCEPTION 'Only the organization owner can configure workflow approval limits' USING ERRCODE = 'P0403';
  END IF;
  IF NEW.active THEN
    PERFORM meeting_member_name(NEW.project_id, NEW.member_id, true);
  END IF;
  SELECT COALESCE(max(revision), 0) + 1 INTO expected_rev
    FROM workflow_actor_authorities
    WHERE project_id = NEW.project_id AND member_id = NEW.member_id AND currency = NEW.currency;
  IF NEW.revision <> expected_rev THEN
    RAISE EXCEPTION 'Refresh the workflow authority revision before saving' USING ERRCODE = 'P0409';
  END IF;
  RETURN NEW;
END $$;

CREATE TRIGGER validate_workflow_authority_insert
  BEFORE INSERT ON workflow_actor_authorities
  FOR EACH ROW EXECUTE FUNCTION validate_workflow_authority();

CREATE TRIGGER immutable_workflow_actor_authorities
  BEFORE UPDATE OR DELETE ON workflow_actor_authorities
  FOR EACH ROW EXECUTE FUNCTION deny_change();

CREATE VIEW current_workflow_authorities AS
  SELECT DISTINCT ON (a.project_id, a.member_id, a.currency)
    a.*
  FROM workflow_actor_authorities a
  ORDER BY a.project_id, a.member_id, a.currency, a.revision DESC;

ALTER TABLE document_review_chains
  ADD COLUMN IF NOT EXISTS workflow_name text NOT NULL DEFAULT 'Standard approval chain' CHECK (length(trim(workflow_name)) BETWEEN 1 AND 120),
  ADD COLUMN IF NOT EXISTS step_count integer NOT NULL DEFAULT 0 CHECK (step_count BETWEEN 0 AND 12),
  ADD COLUMN IF NOT EXISTS condition_type text NOT NULL DEFAULT 'always' CHECK (condition_type IN ('always','min_amount','classification')),
  ADD COLUMN IF NOT EXISTS condition_amount numeric(18,2) CHECK (condition_amount IS NULL OR condition_amount >= 0),
  ADD COLUMN IF NOT EXISTS condition_currency char(3) CHECK (condition_currency IS NULL OR condition_currency IN ('AED','EUR','GBP','INR','USD')),
  ADD COLUMN IF NOT EXISTS condition_classification text CHECK (condition_classification IS NULL OR condition_classification IN ('general','drawing','work_instruction','specification','submittal','commercial')),
  ADD CONSTRAINT document_review_chains_condition_consistency CHECK (
    (condition_type = 'always' AND condition_amount IS NULL AND condition_currency IS NULL AND condition_classification IS NULL)
    OR (condition_type = 'min_amount' AND condition_amount IS NOT NULL AND condition_currency IS NOT NULL AND condition_classification IS NULL)
    OR (condition_type = 'classification' AND condition_classification IS NOT NULL AND condition_amount IS NULL AND condition_currency IS NULL)
  );

CREATE TABLE document_review_chain_steps (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id uuid NOT NULL,
  chain_id uuid NOT NULL,
  step_order integer NOT NULL CHECK (step_order BETWEEN 1 AND 12),
  step_label text NOT NULL CHECK (length(trim(step_label)) BETWEEN 1 AND 80),
  reviewer_id text NOT NULL,
  required_role text NOT NULL DEFAULT 'manager' CHECK (required_role IN ('manager','owner')),
  max_amount numeric(18,2) CHECK (max_amount IS NULL OR max_amount > 0),
  currency char(3) CHECK (currency IS NULL OR currency IN ('AED','EUR','GBP','INR','USD')),
  require_evidence boolean NOT NULL DEFAULT false,
  condition_type text NOT NULL DEFAULT 'always' CHECK (condition_type IN ('always','min_amount','classification')),
  condition_amount numeric(18,2) CHECK (condition_amount IS NULL OR condition_amount >= 0),
  condition_currency char(3) CHECK (condition_currency IS NULL OR condition_currency IN ('AED','EUR','GBP','INR','USD')),
  condition_classification text CHECK (condition_classification IS NULL OR condition_classification IN ('general','drawing','work_instruction','specification','submittal','commercial')),
  deadline_minutes integer CHECK (deadline_minutes IS NULL OR deadline_minutes BETWEEN 1 AND 525600),
  escalation_recipient text,
  UNIQUE (chain_id, step_order),
  UNIQUE (chain_id, reviewer_id),
  FOREIGN KEY (project_id, chain_id) REFERENCES document_review_chains(project_id, id),
  FOREIGN KEY (project_id, reviewer_id) REFERENCES members(project_id, user_id),
  FOREIGN KEY (project_id, escalation_recipient) REFERENCES members(project_id, user_id),
  CHECK ((max_amount IS NULL) = (currency IS NULL)),
  CHECK ((deadline_minutes IS NULL) = (escalation_recipient IS NULL)),
  CHECK (
    (condition_type = 'always' AND condition_amount IS NULL AND condition_currency IS NULL AND condition_classification IS NULL)
    OR (condition_type = 'min_amount' AND condition_amount IS NOT NULL AND condition_currency IS NOT NULL AND condition_classification IS NULL)
    OR (condition_type = 'classification' AND condition_classification IS NOT NULL AND condition_amount IS NULL AND condition_currency IS NULL)
  )
);

CREATE TRIGGER immutable_document_review_chain_steps
  BEFORE UPDATE OR DELETE ON document_review_chain_steps
  FOR EACH ROW EXECUTE FUNCTION deny_change();

CREATE FUNCTION validate_chain_step_insert() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  chain_row document_review_chains%ROWTYPE;
BEGIN
  SELECT * INTO STRICT chain_row FROM document_review_chains WHERE project_id = NEW.project_id AND id = NEW.chain_id FOR UPDATE;
  IF chain_row.step_count = 0 OR NEW.step_order > chain_row.step_count THEN
    RAISE EXCEPTION 'Step order exceeds configured workflow step count' USING ERRCODE = '23514';
  END IF;
  IF NEW.step_order <= cardinality(chain_row.reviewers) AND chain_row.reviewers[NEW.step_order] <> NEW.reviewer_id THEN
    RAISE EXCEPTION 'Step reviewer does not match chain sequence' USING ERRCODE = '23514';
  END IF;
  PERFORM meeting_member_name(NEW.project_id, NEW.reviewer_id, true);
  IF NEW.required_role = 'owner' AND NOT EXISTS (
    SELECT 1 FROM projects p JOIN companies c ON c.id = p.company_id
    WHERE p.id = NEW.project_id AND c.owner_id = NEW.reviewer_id
  ) THEN
    RAISE EXCEPTION 'Owner approval step must assign the organization owner' USING ERRCODE = '23514';
  END IF;
  IF NEW.escalation_recipient IS NOT NULL THEN
    PERFORM meeting_member_name(NEW.project_id, NEW.escalation_recipient, true);
  END IF;
  RETURN NEW;
END $$;

CREATE TRIGGER validate_chain_step_before_insert
  BEFORE INSERT ON document_review_chain_steps
  FOR EACH ROW EXECUTE FUNCTION validate_chain_step_insert();

CREATE FUNCTION seal_chain_steps() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.step_count > 0 THEN
    IF NEW.step_count <> cardinality(NEW.reviewers)
       OR NEW.step_count <> (SELECT count(*) FROM document_review_chain_steps WHERE chain_id = NEW.id) THEN
      RAISE EXCEPTION 'Workflow policy steps are incomplete' USING ERRCODE = '23514';
    END IF;
    IF NOT EXISTS (
      SELECT 1 FROM document_review_chain_steps WHERE chain_id = NEW.id AND condition_type = 'always'
    ) THEN
      RAISE EXCEPTION 'Workflow policy requires at least one unconditional step' USING ERRCODE = '23514';
    END IF;
  END IF;
  RETURN NULL;
END $$;

CREATE CONSTRAINT TRIGGER seal_document_review_chain_steps
  AFTER INSERT ON document_review_chains DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION seal_chain_steps();

ALTER TABLE document_candidates
  ADD COLUMN IF NOT EXISTS folder_id uuid,
  ADD COLUMN IF NOT EXISTS classification text NOT NULL DEFAULT 'general' CHECK (classification IN ('general','drawing','work_instruction','specification','submittal','commercial')),
  ADD COLUMN IF NOT EXISTS amount numeric(18,2) CHECK (amount IS NULL OR amount >= 0),
  ADD COLUMN IF NOT EXISTS currency char(3) CHECK (currency IS NULL OR currency IN ('AED','EUR','GBP','INR','USD')),
  ADD COLUMN IF NOT EXISTS pinned_steps jsonb,
  ADD CONSTRAINT document_candidates_folder_fkey FOREIGN KEY (project_id, folder_id) REFERENCES document_folders(project_id, id),
  ADD CONSTRAINT document_candidates_amount_pair CHECK ((amount IS NULL) = (currency IS NULL));

ALTER TABLE document_candidate_reviews
  ADD COLUMN IF NOT EXISTS evidence_object_key text,
  ADD COLUMN IF NOT EXISTS evidence_digest text CHECK (evidence_digest IS NULL OR evidence_digest ~ '^[0-9a-f]{64}$'),
  ADD COLUMN IF NOT EXISTS evidence_media_type text CHECK (evidence_media_type IS NULL OR evidence_media_type IN ('image/jpeg','image/png','application/pdf')),
  ADD CONSTRAINT document_candidate_reviews_evidence_tuple CHECK (
    (evidence_object_key IS NULL) = (evidence_digest IS NULL)
    AND (evidence_object_key IS NULL) = (evidence_media_type IS NULL)
  );

CREATE OR REPLACE VIEW document_review_progress AS
  SELECT
    c.id,
    c.project_id,
    policy.revision AS policy_revision,
    route.reviewers,
    COALESCE(last_review.step, 0) AS reviewed_steps,
    last_review.reason,
    last_review.reviewed_at,
    CASE
      WHEN last_review.outcome IN ('revise','reject') OR last_review.step = cardinality(route.reviewers)
        THEN last_review.outcome
    END AS final_outcome,
    CASE
      WHEN last_review.outcome IS NULL OR last_review.outcome = 'approve'
        THEN route.reviewers[COALESCE(last_review.step, 0) + 1]
    END AS next_reviewer
  FROM document_candidates c
  LEFT JOIN document_review_chains policy ON policy.id = c.chain_id
  CROSS JOIN LATERAL (
    SELECT CASE
      WHEN c.pinned_steps IS NOT NULL AND jsonb_typeof(c.pinned_steps) = 'array' AND jsonb_array_length(c.pinned_steps) > 0
        THEN ARRAY(
          SELECT elem->>'reviewer'
          FROM jsonb_array_elements(c.pinned_steps) WITH ORDINALITY AS t(elem, ord)
          ORDER BY t.ord
        )
      ELSE COALESCE(policy.reviewers, ARRAY[c.reviewer])
    END AS reviewers
  ) route
  LEFT JOIN LATERAL (
    SELECT step, outcome, reason, reviewed_at
    FROM document_candidate_reviews
    WHERE candidate_id = c.id
    ORDER BY step DESC
    LIMIT 1
  ) last_review ON true;

CREATE OR REPLACE FUNCTION validate_document_candidate() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  previous document_candidates%ROWTYPE;
  issued document_revisions%ROWTYPE;
  policy document_review_chains%ROWTYPE;
  fld document_folders%ROWTYPE;
  person text;
  pinned_reviewers text[];
BEGIN
  PERFORM meeting_member_name(NEW.project_id, NEW.actor, true);
  PERFORM pg_advisory_xact_lock_shared(hashtextextended(NEW.project_id::text || NEW.audience, 61));
  PERFORM pg_advisory_xact_lock(hashtextextended(NEW.project_id::text || NEW.name, 1));
  IF NEW.folder_id IS NOT NULL THEN
    SELECT * INTO STRICT fld FROM document_folders WHERE project_id = NEW.project_id AND id = NEW.folder_id;
    IF fld.audience <> NEW.audience THEN
      RAISE EXCEPTION 'Candidate folder audience does not match submission audience' USING ERRCODE = '23514';
    END IF;
  END IF;
  SELECT * INTO previous
    FROM document_candidates
    WHERE project_id = NEW.project_id AND name = NEW.name AND audience = NEW.audience
    ORDER BY attempt DESC LIMIT 1;
  IF NEW.attempt <> COALESCE(previous.attempt, 0) + 1 THEN
    RAISE EXCEPTION 'Refresh the candidate history' USING ERRCODE = 'P0409';
  END IF;
  IF EXISTS (
    SELECT 1 FROM document_review_progress s
    JOIN members m ON m.project_id = s.project_id AND m.user_id = s.next_reviewer
    WHERE s.id = previous.id AND s.final_outcome IS NULL AND m.role = 'manager' AND m.revoked_at IS NULL
  ) THEN
    RAISE EXCEPTION 'The outstanding candidate is awaiting review' USING ERRCODE = 'P0409';
  END IF;
  SELECT r.* INTO issued
    FROM document_revisions r JOIN documents d ON d.id = r.document_id
    WHERE d.project_id = NEW.project_id AND d.name = NEW.name AND d.audience = NEW.audience
    ORDER BY r.revision DESC LIMIT 1;
  IF COALESCE(issued.revision, 0) <> NEW.base_revision
     OR (issued.revision IS NOT NULL AND (issued.media_type = 'application/pdf') <> (NEW.media_type = 'application/pdf')) THEN
    RAISE EXCEPTION 'Issued revision or document format has changed' USING ERRCODE = 'P0409';
  END IF;
  SELECT * INTO policy FROM effective_document_route(NEW.project_id, NEW.audience, COALESCE(issued.revision, 0));
  IF cardinality(policy.reviewers) > 0 THEN
    IF policy.id IS DISTINCT FROM NEW.chain_id THEN
      RAISE EXCEPTION 'Submit against the current approval chain' USING ERRCODE = 'P0409';
    END IF;
    IF NEW.pinned_steps IS NOT NULL AND jsonb_typeof(NEW.pinned_steps) = 'array' AND jsonb_array_length(NEW.pinned_steps) > 0 THEN
      pinned_reviewers := ARRAY(
        SELECT elem->>'reviewer'
        FROM jsonb_array_elements(NEW.pinned_steps) WITH ORDINALITY AS t(elem, ord)
        ORDER BY t.ord
      );
      IF NEW.actor = ANY(pinned_reviewers) THEN
        RAISE EXCEPTION 'The submitter cannot review their own document' USING ERRCODE = 'P0403';
      END IF;
      FOREACH person IN ARRAY pinned_reviewers LOOP
        PERFORM meeting_member_name(NEW.project_id, person, true);
      END LOOP;
      NEW.reviewer := pinned_reviewers[cardinality(pinned_reviewers)];
    ELSE
      IF NEW.actor = ANY(policy.reviewers) THEN
        RAISE EXCEPTION 'The submitter cannot review their own document' USING ERRCODE = 'P0403';
      END IF;
      FOREACH person IN ARRAY policy.reviewers LOOP
        PERFORM meeting_member_name(NEW.project_id, person, true);
      END LOOP;
      NEW.reviewer := policy.reviewers[cardinality(policy.reviewers)];
    END IF;
  ELSE
    IF NEW.chain_id IS NOT NULL THEN
      RAISE EXCEPTION 'Refresh the document approval policy' USING ERRCODE = 'P0409';
    END IF;
    PERFORM meeting_member_name(NEW.project_id, NEW.reviewer, true);
  END IF;
  RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION validate_document_review_step() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  candidate document_candidates%ROWTYPE;
  progress document_review_progress%ROWTYPE;
  pinned jsonb;
  step_meta jsonb;
  step_req_role text;
  step_req_ev boolean := false;
  step_max_amt numeric(18,2);
  step_curr text;
  actor_auth current_workflow_authorities%ROWTYPE;
BEGIN
  SELECT * INTO STRICT candidate
    FROM document_candidates
    WHERE id = NEW.candidate_id AND project_id = NEW.project_id
    FOR UPDATE;
  PERFORM pg_advisory_xact_lock(hashtextextended(candidate.project_id::text || candidate.name, 1));
  PERFORM meeting_member_name(NEW.project_id, NEW.actor, true);
  SELECT * INTO STRICT progress FROM document_review_progress WHERE id = candidate.id;
  IF progress.final_outcome IS NOT NULL OR EXISTS (
    SELECT 1 FROM document_candidates
    WHERE project_id = NEW.project_id AND name = candidate.name AND audience = candidate.audience AND attempt > candidate.attempt
  ) THEN
    RAISE EXCEPTION 'This submission is closed or superseded' USING ERRCODE = 'P0409';
  END IF;
  IF progress.next_reviewer IS DISTINCT FROM NEW.actor THEN
    RAISE EXCEPTION 'The current assigned reviewer must decide' USING ERRCODE = 'P0403';
  END IF;
  NEW.step := progress.reviewed_steps + 1;

  IF candidate.pinned_steps IS NOT NULL AND jsonb_typeof(candidate.pinned_steps) = 'array' AND jsonb_array_length(candidate.pinned_steps) >= NEW.step THEN
    step_meta := candidate.pinned_steps -> (NEW.step - 1);
    step_req_role := COALESCE(step_meta->>'requiredRole', 'manager');
    step_req_ev := COALESCE((step_meta->>'requireEvidence')::boolean, false);
    IF NULLIF(step_meta->>'maxAmount', '') IS NOT NULL THEN
      step_max_amt := (step_meta->>'maxAmount')::numeric(18,2);
      step_curr := step_meta->>'currency';
    END IF;
  ELSIF candidate.chain_id IS NOT NULL THEN
    SELECT required_role, require_evidence, max_amount, currency
      INTO step_req_role, step_req_ev, step_max_amt, step_curr
      FROM document_review_chain_steps
      WHERE chain_id = candidate.chain_id AND reviewer_id = NEW.actor;
    step_req_role := COALESCE(step_req_role, 'manager');
    step_req_ev := COALESCE(step_req_ev, false);
  ELSE
    step_req_role := 'manager';
  END IF;

  IF step_req_role = 'owner' AND NOT EXISTS (
    SELECT 1 FROM projects p JOIN companies c ON c.id = p.company_id
    WHERE p.id = NEW.project_id AND c.owner_id = NEW.actor
  ) THEN
    RAISE EXCEPTION 'Organization owner role required at decision time' USING ERRCODE = 'P0403';
  END IF;

  IF NEW.outcome = 'approve' THEN
    IF step_req_ev AND NEW.evidence_object_key IS NULL THEN
      RAISE EXCEPTION 'Mandatory supporting evidence is required to approve this step' USING ERRCODE = '23514';
    END IF;
    IF candidate.amount IS NOT NULL AND candidate.currency IS NOT NULL THEN
      IF step_max_amt IS NOT NULL AND step_curr = candidate.currency AND candidate.amount > step_max_amt THEN
        RAISE EXCEPTION 'Submission amount exceeds step approval ceiling' USING ERRCODE = 'P0403';
      END IF;
      SELECT * INTO actor_auth
        FROM current_workflow_authorities
        WHERE project_id = NEW.project_id AND member_id = NEW.actor AND currency = candidate.currency;
      IF FOUND AND (NOT actor_auth.active OR candidate.amount > actor_auth.max_amount) THEN
        RAISE EXCEPTION 'Current reviewer approval authority limit exceeded or revoked' USING ERRCODE = 'P0403';
      END IF;
    END IF;
  END IF;

  RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION stamp_review_deadline() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  cand document_candidates%ROWTYPE;
  step_meta jsonb;
  step_mins integer;
BEGIN
  IF NEW.event = 'assigned' THEN
    SELECT * INTO cand FROM document_candidates WHERE id = NEW.candidate_id AND project_id = NEW.project_id;
    IF cand.pinned_steps IS NOT NULL AND jsonb_typeof(cand.pinned_steps) = 'array' AND jsonb_array_length(cand.pinned_steps) >= NEW.step THEN
      step_meta := cand.pinned_steps -> (NEW.step - 1);
      IF NULLIF(step_meta->>'deadlineMinutes', '') IS NOT NULL THEN
        step_mins := (step_meta->>'deadlineMinutes')::integer;
      END IF;
    END IF;
    IF step_mins IS NULL THEN
      SELECT p.deadline_minutes INTO step_mins
        FROM document_review_chains p
        WHERE p.id = cand.chain_id AND p.project_id = NEW.project_id;
    END IF;
    IF step_mins IS NOT NULL THEN
      NEW.due_at := NEW.delivered_at + make_interval(mins => step_mins);
    END IF;
  END IF;
  RETURN NEW;
END $$;

CREATE OR REPLACE VIEW pending_document_escalations AS
  SELECT
    n.id,
    n.project_id,
    n.candidate_id,
    n.step,
    n.due_at,
    COALESCE(step_esc.esc_recipient, p.escalation_recipient) AS escalation_recipient
  FROM document_review_notifications n
  JOIN document_candidates c ON c.id = n.candidate_id
  JOIN document_review_chains p ON p.id = c.chain_id
  CROSS JOIN LATERAL (
    SELECT CASE
      WHEN c.pinned_steps IS NOT NULL AND jsonb_typeof(c.pinned_steps) = 'array' AND jsonb_array_length(c.pinned_steps) >= n.step
        THEN NULLIF((c.pinned_steps -> (n.step - 1))->>'escalationRecipient', '')
      ELSE NULL
    END AS esc_recipient
  ) step_esc
  JOIN members recipient ON recipient.project_id = n.project_id
    AND recipient.user_id = COALESCE(step_esc.esc_recipient, p.escalation_recipient)
  JOIN document_review_progress s ON s.id = c.id
  WHERE n.event = 'assigned'
    AND n.due_at IS NOT NULL
    AND recipient.role = 'manager'
    AND recipient.revoked_at IS NULL
    AND s.next_reviewer = n.recipient
    AND s.reviewed_steps + 1 = n.step
    AND s.final_outcome IS NULL
    AND NOT EXISTS (
      SELECT 1 FROM document_candidates newer
      WHERE newer.project_id = c.project_id AND newer.name = c.name AND newer.audience = c.audience AND newer.attempt > c.attempt
    )
    AND NOT EXISTS (
      SELECT 1 FROM document_review_notifications old
      WHERE old.candidate_id = c.id AND old.step = n.step AND old.event = 'overdue'
    );
