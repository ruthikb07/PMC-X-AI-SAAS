CREATE TABLE project_customers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), project_id uuid NOT NULL REFERENCES projects(id),
  code text NOT NULL CHECK(code ~ '^[A-Z0-9][A-Z0-9._/-]{0,39}$'),
  name text NOT NULL CHECK(length(trim(name)) BETWEEN 1 AND 200),
  actor text NOT NULL, operation uuid NOT NULL, fingerprint text NOT NULL,
  recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE(project_id,id), UNIQUE(project_id,code), UNIQUE(project_id,actor,operation),
  FOREIGN KEY(project_id,actor) REFERENCES members(project_id,user_id)
);
CREATE TABLE customer_invoices (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), project_id uuid NOT NULL REFERENCES projects(id),
  customer_id uuid NOT NULL, reference text NOT NULL CHECK(length(trim(reference)) BETWEEN 1 AND 140),
  issued_on date NOT NULL, due_on date NOT NULL CHECK(due_on >= issued_on),
  currency text NOT NULL CHECK(currency IN ('AED','EUR','GBP','INR','USD')),
  net numeric(30,2) NOT NULL CHECK(net>0), tax numeric(30,2) NOT NULL CHECK(tax>=0),
  gross numeric(31,2) GENERATED ALWAYS AS (net+tax) STORED,
  document_id uuid NOT NULL, document_revision integer NOT NULL,
  basis text NOT NULL CHECK(length(trim(basis)) BETWEEN 1 AND 1600),
  replaces uuid, root_id uuid NOT NULL, revision integer NOT NULL CHECK(revision>0),
  actor text NOT NULL, operation uuid NOT NULL, fingerprint text NOT NULL,
  recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE(project_id,id), UNIQUE(project_id,root_id,revision), UNIQUE(project_id,replaces), UNIQUE(project_id,actor,operation),
  FOREIGN KEY(project_id,customer_id) REFERENCES project_customers(project_id,id),
  FOREIGN KEY(project_id,actor) REFERENCES members(project_id,user_id),
  FOREIGN KEY(project_id,document_id) REFERENCES documents(project_id,id),
  FOREIGN KEY(document_id,document_revision) REFERENCES document_revisions(document_id,revision),
  FOREIGN KEY(project_id,replaces) REFERENCES customer_invoices(project_id,id)
);
CREATE INDEX customer_invoice_reference ON customer_invoices(project_id,upper(trim(reference)));
CREATE TABLE customer_invoice_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), project_id uuid NOT NULL, invoice_id uuid NOT NULL,
  version integer NOT NULL CHECK(version>0),
  action text NOT NULL CHECK(action IN ('post','return','request_reversal','reverse','decline_reversal')),
  reason text NOT NULL CHECK(length(trim(reason)) BETWEEN 1 AND 1600),
  actor text NOT NULL, operation uuid NOT NULL, fingerprint text NOT NULL,
  recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE(project_id,invoice_id,version), UNIQUE(project_id,actor,operation),
  FOREIGN KEY(project_id,actor) REFERENCES members(project_id,user_id),
  FOREIGN KEY(project_id,invoice_id) REFERENCES customer_invoices(project_id,id)
);
CREATE VIEW customer_invoice_register AS
SELECT i.*, coalesce(e.version,0) AS version, e.actor AS last_actor,
  CASE e.action WHEN 'post' THEN 'posted' WHEN 'return' THEN 'returned'
    WHEN 'request_reversal' THEN 'reversal_requested' WHEN 'reverse' THEN 'reversed'
    WHEN 'decline_reversal' THEN 'posted' ELSE 'submitted' END AS status
FROM customer_invoices i LEFT JOIN LATERAL (
  SELECT action,actor,version FROM customer_invoice_events WHERE project_id=i.project_id AND invoice_id=i.id
  ORDER BY version DESC LIMIT 1
) e ON true;

CREATE FUNCTION check_customer_invoice_evidence(p uuid,d uuid,r integer) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  PERFORM 1 FROM documents WHERE project_id=p AND id=d FOR SHARE;
  IF NOT FOUND OR r IS DISTINCT FROM (SELECT max(revision) FROM document_revisions WHERE project_id=p AND document_id=d)
  THEN RAISE EXCEPTION 'Select the current issued invoice evidence' USING ERRCODE='P0409'; END IF;
END $$;

CREATE FUNCTION check_customer_receivable() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE prior customer_invoice_register%ROWTYPE;
BEGIN
  PERFORM 1 FROM members WHERE project_id=NEW.project_id AND user_id=NEW.actor AND role='manager' AND revoked_at IS NULL FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Project manager required' USING ERRCODE='P0403'; END IF;
  IF TG_TABLE_NAME='project_customers' THEN RETURN NEW; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(NEW.project_id::text,79));
  IF TG_TABLE_NAME='customer_invoices' THEN
    IF NEW.issued_on>((now() AT TIME ZONE 'UTC')+interval '14 hours')::date THEN
      RAISE EXCEPTION 'Invoice issue date is in the future' USING ERRCODE='23514'; END IF;
    IF NEW.replaces IS NULL THEN
      NEW.root_id:=NEW.id; NEW.revision:=1;
    ELSE
      SELECT * INTO prior FROM customer_invoice_register WHERE project_id=NEW.project_id AND id=NEW.replaces;
      IF NOT FOUND OR prior.status NOT IN ('returned','reversed') THEN
        RAISE EXCEPTION 'Correct a returned or reversed invoice' USING ERRCODE='P0409'; END IF;
      NEW.root_id:=prior.root_id; NEW.revision:=prior.revision+1;
    END IF;
    IF EXISTS(SELECT 1 FROM customer_invoices WHERE project_id=NEW.project_id AND upper(trim(reference))=upper(trim(NEW.reference))
        AND root_id<>NEW.root_id) THEN RAISE EXCEPTION 'Invoice reference already recorded; open its history to correct it' USING ERRCODE='P0409'; END IF;
    PERFORM check_customer_invoice_evidence(NEW.project_id,NEW.document_id,NEW.document_revision);
  ELSE
    SELECT * INTO prior FROM customer_invoice_register WHERE project_id=NEW.project_id AND id=NEW.invoice_id;
    IF NOT FOUND OR NEW.version<>prior.version+1 THEN RAISE EXCEPTION 'Refresh the invoice before reviewing' USING ERRCODE='P0409'; END IF;
    IF prior.status='submitted' AND NEW.action IN ('post','return') THEN
      IF prior.actor=NEW.actor THEN RAISE EXCEPTION 'A different manager must review the invoice' USING ERRCODE='P0403'; END IF;
      IF NEW.action='post' THEN PERFORM check_customer_invoice_evidence(NEW.project_id,prior.document_id,prior.document_revision); END IF;
    ELSIF prior.status='reversal_requested' AND NEW.action IN ('reverse','decline_reversal') THEN
      IF prior.last_actor=NEW.actor THEN RAISE EXCEPTION 'A different manager must review the reversal' USING ERRCODE='P0403'; END IF;
    ELSIF prior.status<>'posted' OR NEW.action<>'request_reversal' THEN
      RAISE EXCEPTION 'Invoice decision unavailable' USING ERRCODE='P0409';
    END IF;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER customer_check BEFORE INSERT ON project_customers FOR EACH ROW EXECUTE FUNCTION check_customer_receivable();
CREATE TRIGGER customer_invoice_check BEFORE INSERT ON customer_invoices FOR EACH ROW EXECUTE FUNCTION check_customer_receivable();
CREATE TRIGGER customer_invoice_review_check BEFORE INSERT ON customer_invoice_events FOR EACH ROW EXECUTE FUNCTION check_customer_receivable();
CREATE TRIGGER immutable_project_customers BEFORE UPDATE OR DELETE ON project_customers FOR EACH ROW EXECUTE FUNCTION deny_change();
CREATE TRIGGER immutable_customer_invoices BEFORE UPDATE OR DELETE ON customer_invoices FOR EACH ROW EXECUTE FUNCTION deny_change();
CREATE TRIGGER immutable_customer_invoice_events BEFORE UPDATE OR DELETE ON customer_invoice_events FOR EACH ROW EXECUTE FUNCTION deny_change();
