CREATE TABLE expenditure_entries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id uuid NOT NULL REFERENCES projects(id),
  reference text NOT NULL CHECK(length(trim(reference)) BETWEEN 1 AND 140),
  incurred_on date NOT NULL,
  currency text NOT NULL CHECK(currency IN ('AED','EUR','GBP','INR','USD')),
  amount numeric(32,2) NOT NULL CHECK(amount>0),
  code text NOT NULL, code_revision integer NOT NULL,
  document_id uuid NOT NULL, document_revision integer NOT NULL,
  invoice_id uuid, bill_id uuid, source_reference text,
  basis text NOT NULL CHECK(length(trim(basis)) BETWEEN 1 AND 1600),
  actor text NOT NULL, operation uuid NOT NULL, fingerprint text NOT NULL,
  recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CHECK(num_nonnulls(invoice_id,bill_id)<=1),
  UNIQUE(project_id,id), UNIQUE(project_id,actor,operation),
  FOREIGN KEY(project_id,actor) REFERENCES members(project_id,user_id),
  FOREIGN KEY(project_id,code,code_revision) REFERENCES cost_code_revisions(project_id,code,revision),
  FOREIGN KEY(project_id,document_id) REFERENCES documents(project_id,id),
  FOREIGN KEY(document_id,document_revision) REFERENCES document_revisions(document_id,revision),
  FOREIGN KEY(project_id,invoice_id) REFERENCES supplier_invoices(project_id,id),
  FOREIGN KEY(project_id,bill_id) REFERENCES contractor_bills(project_id,id)
);
CREATE INDEX expenditure_reference ON expenditure_entries(project_id,upper(trim(reference)));
CREATE INDEX expenditure_invoice ON expenditure_entries(project_id,invoice_id) WHERE invoice_id IS NOT NULL;
CREATE INDEX expenditure_bill ON expenditure_entries(project_id,bill_id) WHERE bill_id IS NOT NULL;

CREATE TABLE expenditure_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id uuid NOT NULL, entry_id uuid NOT NULL,
  version integer NOT NULL CHECK(version>0),
  action text NOT NULL CHECK(action IN ('post','return','request_reversal','reverse','decline_reversal')),
  reason text NOT NULL CHECK(length(trim(reason)) BETWEEN 1 AND 1600),
  actor text NOT NULL, operation uuid NOT NULL, fingerprint text NOT NULL,
  recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE(project_id,entry_id,version), UNIQUE(project_id,actor,operation),
  FOREIGN KEY(project_id,actor) REFERENCES members(project_id,user_id),
  FOREIGN KEY(project_id,entry_id) REFERENCES expenditure_entries(project_id,id)
);
CREATE VIEW expenditure_register AS
  SELECT e.*,coalesce(v.version,0) AS version,v.actor AS last_actor,
    CASE v.action WHEN 'post' THEN 'posted' WHEN 'return' THEN 'returned'
      WHEN 'request_reversal' THEN 'reversal_requested' WHEN 'reverse' THEN 'reversed'
      WHEN 'decline_reversal' THEN 'posted' ELSE 'submitted' END AS status
  FROM expenditure_entries e LEFT JOIN LATERAL (
    SELECT version,actor,action FROM expenditure_events
    WHERE project_id=e.project_id AND entry_id=e.id ORDER BY version DESC LIMIT 1
  ) v ON true;

CREATE VIEW eligible_expenditure_sources AS
  SELECT i.project_id,'supplier_invoice'::text AS kind,i.id,i.reference,i.currency,
     i.stated_total AS amount,i.document_id,i.document_revision
  FROM supplier_invoices i JOIN supplier_invoice_reviews r
    ON (r.project_id,r.invoice_id)=(i.project_id,i.id)
  WHERE r.decision='matched' AND i.stated_total>0
  UNION ALL
  SELECT b.project_id,'contractor_bill',b.id,b.reference,v.currency,b.current_gross,NULL::uuid,NULL::int
  FROM contractor_bills b JOIN effective_contractor_bill_reviews r
    ON (r.project_id,r.bill_id)=(b.project_id,b.id)
  JOIN work_orders w ON (w.project_id,w.id)=(b.project_id,b.order_id)
  JOIN boq_versions v ON (v.project_id,v.revision)=(b.project_id,w.boq_revision)
  WHERE b.current_gross>0 AND NOT EXISTS (
    SELECT 1 FROM contractor_bill_allocations a
    JOIN measurements m ON (m.project_id,m.id)=(a.project_id,a.measurement_id)
    JOIN replacements x ON x.previous_id=m.report_id
    WHERE (a.project_id,a.bill_id)=(b.project_id,b.id)
  );

CREATE FUNCTION validate_expenditure_basis(e expenditure_entries) RETURNS text LANGUAGE plpgsql AS $$
DECLARE src eligible_expenditure_sources%ROWTYPE;
BEGIN
  -- Bill reconciliation and progress correction take lock 5. Serialize with those writers.
  IF e.bill_id IS NOT NULL THEN PERFORM pg_advisory_xact_lock(hashtextextended(e.project_id::text,5)); END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(e.project_id::text,71));
  IF NOT EXISTS(SELECT 1 FROM cost_code_revisions c WHERE (c.project_id,c.code,c.revision)=(e.project_id,e.code,e.code_revision)
       AND c.active AND NOT EXISTS(SELECT 1 FROM cost_code_revisions n WHERE n.project_id=c.project_id AND n.code=c.code AND n.revision>c.revision))
  THEN RAISE EXCEPTION 'Select the current active cost-code revision' USING ERRCODE='P0409'; END IF;
  PERFORM 1 FROM documents WHERE project_id=e.project_id AND id=e.document_id FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Evidence document unavailable' USING ERRCODE='P0409'; END IF;
  IF e.invoice_id IS NOT NULL OR e.bill_id IS NOT NULL THEN
    SELECT * INTO src FROM eligible_expenditure_sources WHERE project_id=e.project_id AND id=coalesce(e.invoice_id,e.bill_id)
      AND kind=CASE WHEN e.invoice_id IS NULL THEN 'contractor_bill' ELSE 'supplier_invoice' END;
    IF NOT FOUND OR src.currency<>e.currency OR src.amount<>e.amount THEN
      RAISE EXCEPTION 'Select a current matched invoice or accepted bill at its full source amount and currency' USING ERRCODE='P0409';
    END IF;
  END IF;
  IF e.invoice_id IS NOT NULL THEN
    IF (src.document_id,src.document_revision) IS DISTINCT FROM (e.document_id,e.document_revision)
    THEN RAISE EXCEPTION 'Use the original matched invoice evidence' USING ERRCODE='P0409'; END IF;
  ELSIF e.document_revision IS DISTINCT FROM (SELECT max(revision) FROM document_revisions WHERE document_id=e.document_id)
  THEN RAISE EXCEPTION 'Select the current issued evidence revision' USING ERRCODE='P0409'; END IF;
  RETURN src.reference;
END $$;

CREATE FUNCTION validate_expenditure_write() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE prior expenditure_register%ROWTYPE; entry expenditure_entries%ROWTYPE;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended(NEW.project_id::text,73));
  PERFORM 1 FROM members WHERE project_id=NEW.project_id AND user_id=NEW.actor AND role='manager' AND revoked_at IS NULL FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Project manager required' USING ERRCODE='P0403'; END IF;
  IF TG_TABLE_NAME='expenditure_entries' THEN
    IF NEW.incurred_on>(now() AT TIME ZONE 'UTC')::date THEN RAISE EXCEPTION 'Expenditure date is in the future' USING ERRCODE='23514'; END IF;
    IF EXISTS(SELECT 1 FROM expenditure_register e WHERE e.project_id=NEW.project_id AND e.status NOT IN ('returned','reversed')
       AND (upper(trim(e.reference))=upper(trim(NEW.reference)) OR e.invoice_id=NEW.invoice_id OR e.bill_id=NEW.bill_id))
    THEN RAISE EXCEPTION 'This reference or source already has an active expenditure' USING ERRCODE='P0409'; END IF;
    NEW.source_reference=validate_expenditure_basis(NEW);
  ELSE
    SELECT * INTO prior FROM expenditure_register WHERE project_id=NEW.project_id AND id=NEW.entry_id;
    IF NOT FOUND THEN RAISE EXCEPTION 'Expenditure unavailable' USING ERRCODE='P0409'; END IF;
    IF prior.version+1<>NEW.version THEN RAISE EXCEPTION 'Refresh the expenditure before deciding' USING ERRCODE='P0409'; END IF;
    IF NEW.action IN ('post','return') AND prior.status='submitted' THEN
      IF prior.actor=NEW.actor THEN RAISE EXCEPTION 'A different manager must review this expenditure' USING ERRCODE='P0403'; END IF;
      IF NEW.action='post' THEN
        SELECT * INTO entry FROM expenditure_entries WHERE id=prior.id;
        PERFORM validate_expenditure_basis(entry);
      END IF;
    ELSIF NEW.action='request_reversal' AND prior.status='posted' THEN
      NULL;
    ELSIF NEW.action IN ('reverse','decline_reversal') AND prior.status='reversal_requested' THEN
      IF prior.last_actor=NEW.actor THEN RAISE EXCEPTION 'A different manager must review this reversal' USING ERRCODE='P0403'; END IF;
    ELSE RAISE EXCEPTION 'This expenditure decision is no longer available' USING ERRCODE='P0409';
    END IF;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER expenditure_entry_check BEFORE INSERT ON expenditure_entries FOR EACH ROW EXECUTE FUNCTION validate_expenditure_write();
CREATE TRIGGER expenditure_event_check BEFORE INSERT ON expenditure_events FOR EACH ROW EXECUTE FUNCTION validate_expenditure_write();
CREATE TRIGGER immutable_expenditure_entries BEFORE UPDATE OR DELETE ON expenditure_entries FOR EACH ROW EXECUTE FUNCTION deny_change();
CREATE TRIGGER immutable_expenditure_events BEFORE UPDATE OR DELETE ON expenditure_events FOR EACH ROW EXECUTE FUNCTION deny_change();
