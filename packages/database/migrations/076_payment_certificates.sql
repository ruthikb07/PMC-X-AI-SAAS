CREATE TABLE payment_certification_limits (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id uuid NOT NULL,
  reviewer text NOT NULL,
  currency text NOT NULL CHECK(currency IN ('AED','EUR','GBP','INR','USD')),
  revision integer NOT NULL CHECK(revision > 0),
  ceiling numeric(32,2) NOT NULL CHECK(ceiling >= 0),
  reason text NOT NULL CHECK(length(trim(reason)) BETWEEN 1 AND 800),
  actor text NOT NULL,
  operation uuid NOT NULL,
  fingerprint text NOT NULL,
  recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE(project_id,id),
  UNIQUE(project_id,reviewer,currency,revision),
  UNIQUE(project_id,actor,operation),
  FOREIGN KEY(project_id,reviewer) REFERENCES members(project_id,user_id),
  FOREIGN KEY(project_id,actor) REFERENCES members(project_id,user_id)
);

CREATE TABLE payment_certificates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id uuid NOT NULL REFERENCES projects(id),
  order_id uuid NOT NULL,
  bill_id uuid NOT NULL,
  supersedes_id uuid,
  certificate_number integer NOT NULL CHECK(certificate_number > 0),
  reference text NOT NULL CHECK(length(trim(reference)) BETWEEN 1 AND 64),
  period_from date NOT NULL,
  period_to date NOT NULL CHECK(period_to >= period_from),
  currency text NOT NULL CHECK(currency IN ('AED','EUR','GBP','INR','USD')),
  gross_certified numeric(32,2) NOT NULL CHECK(gross_certified > 0),
  tax_percent numeric(6,3) NOT NULL CHECK(tax_percent BETWEEN 0 AND 100),
  tax_amount numeric(32,2) NOT NULL CHECK(tax_amount >= 0),
  gross_including_tax numeric(32,2) NOT NULL CHECK(gross_including_tax >= gross_certified),
  contract_retention numeric(32,2) NOT NULL CHECK(contract_retention >= 0),
  contract_deduction numeric(32,2) NOT NULL CHECK(contract_deduction >= 0),
  advance_recovery numeric(32,2) NOT NULL CHECK(advance_recovery >= 0),
  tds_percent numeric(6,3) NOT NULL CHECK(tds_percent BETWEEN 0 AND 100),
  tds_amount numeric(32,2) NOT NULL CHECK(tds_amount >= 0),
  gst_tds_percent numeric(6,3) NOT NULL CHECK(gst_tds_percent BETWEEN 0 AND 100),
  gst_tds_amount numeric(32,2) NOT NULL CHECK(gst_tds_amount >= 0),
  labour_cess_percent numeric(6,3) NOT NULL CHECK(labour_cess_percent BETWEEN 0 AND 100),
  labour_cess_amount numeric(32,2) NOT NULL CHECK(labour_cess_amount >= 0),
  total_recoveries numeric(32,2) NOT NULL CHECK(total_recoveries >= 0),
  withheld_amount numeric(32,2) NOT NULL CHECK(withheld_amount >= 0),
  withheld_reason text CHECK(withheld_amount = 0 OR (withheld_reason IS NOT NULL AND length(trim(withheld_reason)) BETWEEN 1 AND 800)),
  net_payable numeric(32,2) NOT NULL CHECK(net_payable >= 0),
  document_id uuid NOT NULL,
  document_revision integer NOT NULL,
  note text NOT NULL CHECK(length(trim(note)) BETWEEN 1 AND 1600),
  actor text NOT NULL,
  operation uuid NOT NULL,
  fingerprint text NOT NULL,
  submitted_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE(project_id,id),
  UNIQUE(project_id,bill_id,id),
  UNIQUE(project_id,order_id,certificate_number),
  UNIQUE(project_id,actor,operation),
  FOREIGN KEY(project_id,order_id,bill_id) REFERENCES contractor_bills(project_id,order_id,id),
  FOREIGN KEY(project_id,bill_id,supersedes_id) REFERENCES payment_certificates(project_id,bill_id,id),
  FOREIGN KEY(project_id,document_id) REFERENCES documents(project_id,id),
  FOREIGN KEY(document_id,document_revision) REFERENCES document_revisions(document_id,revision),
  FOREIGN KEY(project_id,actor) REFERENCES members(project_id,user_id)
);
CREATE UNIQUE INDEX payment_certificate_reference ON payment_certificates(project_id,upper(trim(reference)));
CREATE UNIQUE INDEX payment_certificate_supersedes_once ON payment_certificates(project_id,supersedes_id) WHERE supersedes_id IS NOT NULL;
CREATE INDEX payment_certificate_bill_idx ON payment_certificates(project_id,bill_id);

CREATE TABLE payment_certificate_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id uuid NOT NULL,
  certificate_id uuid NOT NULL,
  version integer NOT NULL CHECK(version > 0),
  action text NOT NULL CHECK(action IN ('certify','return','request_void','void','decline_void')),
  reason text NOT NULL CHECK(length(trim(reason)) BETWEEN 1 AND 1600),
  limit_id uuid,
  actor text NOT NULL,
  operation uuid NOT NULL,
  fingerprint text NOT NULL,
  recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE(project_id,id),
  UNIQUE(project_id,certificate_id,version),
  UNIQUE(project_id,actor,operation),
  FOREIGN KEY(project_id,certificate_id) REFERENCES payment_certificates(project_id,id),
  FOREIGN KEY(project_id,limit_id) REFERENCES payment_certification_limits(project_id,id),
  FOREIGN KEY(project_id,actor) REFERENCES members(project_id,user_id)
);

CREATE VIEW payment_certificate_register AS
  SELECT c.*,
    coalesce(v.version,0) AS version,
    v.actor AS last_actor,
    CASE v.action
      WHEN 'certify' THEN 'certified'
      WHEN 'return' THEN 'returned'
      WHEN 'request_void' THEN 'void_requested'
      WHEN 'void' THEN 'voided'
      WHEN 'decline_void' THEN 'certified'
      ELSE 'submitted'
    END AS status,
    cert.actor AS certified_by,
    cert.recorded_at AS certified_at,
    cert.limit_id AS certified_limit_id
  FROM payment_certificates c
  LEFT JOIN LATERAL (
    SELECT version,actor,action
    FROM payment_certificate_events
    WHERE project_id = c.project_id AND certificate_id = c.id
    ORDER BY version DESC LIMIT 1
  ) v ON true
  LEFT JOIN LATERAL (
    SELECT actor,recorded_at,limit_id
    FROM payment_certificate_events
    WHERE project_id = c.project_id AND certificate_id = c.id AND action = 'certify'
    ORDER BY version DESC LIMIT 1
  ) cert ON true;

CREATE VIEW eligible_certification_bills AS
  SELECT b.project_id,
    b.id AS bill_id,
    b.order_id,
    b.reference AS bill_reference,
    o.reference AS order_reference,
    c.name AS contractor,
    bo.currency,
    b.prior_bill_count,
    b.previous_gross,
    b.current_gross,
    b.cumulative_gross,
    coalesce(w.retained,0)::numeric(32,2) AS contract_retention,
    coalesce(w.deducted,0)::numeric(32,2) AS contract_deduction,
    b.recorded_at AS bill_recorded_at
  FROM contractor_bills b
  JOIN effective_contractor_bill_reviews v ON (v.project_id,v.bill_id) = (b.project_id,b.id)
  JOIN work_orders o ON (o.project_id,o.id) = (b.project_id,b.order_id)
  JOIN contractor_revisions c ON (c.project_id,c.contractor_id,c.revision) = (o.project_id,o.contractor_id,o.contractor_revision)
  JOIN boq_versions bo ON (bo.project_id,bo.revision) = (o.project_id,o.boq_revision)
  JOIN contractor_bill_withholdings w ON (w.project_id,w.bill_id) = (b.project_id,b.id)
  WHERE b.current_gross > 0
    AND NOT EXISTS (
      SELECT 1 FROM contractor_bill_reversals r
      LEFT JOIN contractor_reversal_reviews rr ON rr.reversal_id = r.id
      WHERE r.project_id = b.project_id AND r.bill_id = b.id AND rr.reversal_id IS NULL
    )
    AND NOT EXISTS (
      SELECT 1 FROM contractor_bill_allocations a
      JOIN measurements m ON (m.project_id,m.id) = (a.project_id,a.measurement_id)
      JOIN replacements x ON x.previous_id = m.report_id
      WHERE a.project_id = b.project_id AND a.bill_id = b.id
    )
    AND NOT EXISTS (
      SELECT 1 FROM payment_certificate_register pc
      WHERE pc.project_id = b.project_id AND pc.bill_id = b.id AND pc.status NOT IN ('returned','voided')
    );

CREATE FUNCTION validate_payment_certificate_write() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  last_revision integer;
  next_seq integer;
  bill eligible_certification_bills%ROWTYPE;
  prior payment_certificate_register%ROWTYPE;
  superseded payment_certificate_register%ROWTYPE;
  authority payment_certification_limits%ROWTYPE;
  doc_rev integer;
  calc_tax numeric(32,2);
  calc_gross_tax numeric(32,2);
  calc_tds numeric(32,2);
  calc_gst_tds numeric(32,2);
  calc_cess numeric(32,2);
  calc_recoveries numeric(32,2);
  calc_net numeric(32,2);
BEGIN
  -- Always take lock 5 (contractor billing & reconciliation) before lock 76
  -- (payment certification) to prevent deadlocks with bill reversals.
  PERFORM pg_advisory_xact_lock(hashtextextended(NEW.project_id::text,5));
  PERFORM pg_advisory_xact_lock(hashtextextended(NEW.project_id::text,76));
  PERFORM 1 FROM members WHERE project_id = NEW.project_id AND user_id = NEW.actor AND role = 'manager' AND revoked_at IS NULL FOR SHARE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Project manager required' USING ERRCODE = 'P0403';
  END IF;

  IF TG_TABLE_NAME = 'payment_certification_limits' THEN
    IF NOT EXISTS (
      SELECT 1 FROM projects p JOIN companies c ON c.id = p.company_id
      WHERE p.id = NEW.project_id AND c.owner_id = NEW.actor
    ) THEN
      RAISE EXCEPTION 'Company owner required for payment certification authority' USING ERRCODE = 'P0403';
    END IF;
    PERFORM 1 FROM members WHERE project_id = NEW.project_id AND user_id = NEW.reviewer AND role = 'manager' AND revoked_at IS NULL FOR SHARE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Select a current project manager' USING ERRCODE = '23514';
    END IF;
    SELECT max(revision) INTO last_revision FROM payment_certification_limits
      WHERE project_id = NEW.project_id AND reviewer = NEW.reviewer AND currency = NEW.currency;
    IF NEW.revision <> coalesce(last_revision,0) + 1 THEN
      RAISE EXCEPTION 'Refresh the current certification limit' USING ERRCODE = 'P0409';
    END IF;

  ELSIF TG_TABLE_NAME = 'payment_certificates' THEN
    IF NEW.period_to > ((now() AT TIME ZONE 'UTC') + interval '14 hours')::date THEN
      RAISE EXCEPTION 'Certification cut-off date cannot be in the future' USING ERRCODE = '23514';
    END IF;
    PERFORM 1 FROM documents WHERE project_id = NEW.project_id AND id = NEW.document_id FOR SHARE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Supporting evidence document unavailable' USING ERRCODE = 'P0409';
    END IF;
    SELECT max(revision) INTO doc_rev FROM document_revisions WHERE project_id = NEW.project_id AND document_id = NEW.document_id;
    IF doc_rev IS DISTINCT FROM NEW.document_revision THEN
      RAISE EXCEPTION 'Select the current issued supporting document revision' USING ERRCODE = 'P0409';
    END IF;
    IF NEW.supersedes_id IS NOT NULL THEN
      SELECT * INTO superseded FROM payment_certificate_register
        WHERE project_id = NEW.project_id AND id = NEW.supersedes_id AND bill_id = NEW.bill_id;
      IF NOT FOUND OR superseded.status NOT IN ('returned','voided') THEN
        RAISE EXCEPTION 'Only a returned or voided certificate on this bill can be superseded' USING ERRCODE = 'P0409';
      END IF;
    END IF;
    SELECT * INTO bill FROM eligible_certification_bills
      WHERE project_id = NEW.project_id AND bill_id = NEW.bill_id;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Select an uncertified, current accepted contractor RA bill without pending reversals' USING ERRCODE = 'P0409';
    END IF;
    SELECT coalesce(max(certificate_number),0) + 1 INTO next_seq
      FROM payment_certificates WHERE project_id = NEW.project_id AND order_id = bill.order_id;
    IF NEW.order_id <> bill.order_id OR NEW.currency <> bill.currency OR NEW.certificate_number <> next_seq THEN
      RAISE EXCEPTION 'Refresh the work order sequence and bill terms before submitting' USING ERRCODE = 'P0409';
    END IF;
    calc_tax := round(bill.current_gross * NEW.tax_percent / 100, 2);
    calc_gross_tax := bill.current_gross + calc_tax;
    calc_tds := round(bill.current_gross * NEW.tds_percent / 100, 2);
    calc_gst_tds := round(bill.current_gross * NEW.gst_tds_percent / 100, 2);
    calc_cess := round(bill.current_gross * NEW.labour_cess_percent / 100, 2);
    calc_recoveries := bill.contract_retention + bill.contract_deduction + NEW.advance_recovery + calc_tds + calc_gst_tds + calc_cess;
    calc_net := calc_gross_tax - calc_recoveries - NEW.withheld_amount;
    IF calc_net < 0 THEN
      RAISE EXCEPTION 'Total recoveries and withheld hold exceed gross certified including tax' USING ERRCODE = '23514';
    END IF;
    IF NEW.gross_certified <> bill.current_gross
      OR NEW.tax_amount <> calc_tax
      OR NEW.gross_including_tax <> calc_gross_tax
      OR NEW.contract_retention <> bill.contract_retention
      OR NEW.contract_deduction <> bill.contract_deduction
      OR NEW.tds_amount <> calc_tds
      OR NEW.gst_tds_amount <> calc_gst_tds
      OR NEW.labour_cess_amount <> calc_cess
      OR NEW.total_recoveries <> calc_recoveries
      OR NEW.net_payable <> calc_net THEN
      RAISE EXCEPTION 'Certificate breakdown does not match authoritative server calculations' USING ERRCODE = 'P0409';
    END IF;

  ELSE
    SELECT * INTO prior FROM payment_certificate_register
      WHERE project_id = NEW.project_id AND id = NEW.certificate_id;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Payment certificate unavailable' USING ERRCODE = 'P0409';
    END IF;
    IF prior.version + 1 <> NEW.version THEN
      RAISE EXCEPTION 'Refresh the payment certificate before deciding' USING ERRCODE = 'P0409';
    END IF;
    IF NEW.action IN ('certify','return') AND prior.status = 'submitted' THEN
      IF prior.actor = NEW.actor THEN
        RAISE EXCEPTION 'A different project manager must review this payment certificate' USING ERRCODE = 'P0403';
      END IF;
      IF NEW.action = 'certify' THEN
        SELECT max(revision) INTO doc_rev FROM document_revisions
          WHERE project_id = NEW.project_id AND document_id = prior.document_id;
        IF doc_rev IS DISTINCT FROM prior.document_revision THEN
          RAISE EXCEPTION 'Supporting evidence document was superseded; return and resubmit against current revision' USING ERRCODE = 'P0409';
        END IF;
        IF NOT EXISTS (
          SELECT 1 FROM contractor_bills b
          JOIN effective_contractor_bill_reviews v ON (v.project_id,v.bill_id) = (b.project_id,b.id)
          WHERE b.project_id = NEW.project_id AND b.id = prior.bill_id AND b.current_gross = prior.gross_certified
            AND NOT EXISTS (
              SELECT 1 FROM contractor_bill_reversals r
              LEFT JOIN contractor_reversal_reviews rr ON rr.reversal_id = r.id
              WHERE r.project_id = b.project_id AND r.bill_id = b.id AND rr.reversal_id IS NULL
            )
            AND NOT EXISTS (
              SELECT 1 FROM contractor_bill_allocations a
              JOIN measurements m ON (m.project_id,m.id) = (a.project_id,a.measurement_id)
              JOIN replacements x ON x.previous_id = m.report_id
              WHERE a.project_id = b.project_id AND a.bill_id = b.id
            )
        ) THEN
          RAISE EXCEPTION 'Source bill or measurement evidence changed; return this certificate before certifying' USING ERRCODE = 'P0409';
        END IF;
        SELECT * INTO authority FROM payment_certification_limits
          WHERE project_id = NEW.project_id AND reviewer = NEW.actor AND currency = prior.currency
          ORDER BY revision DESC LIMIT 1;
        IF authority.id IS NULL OR greatest(prior.gross_including_tax, prior.net_payable) > authority.ceiling THEN
          RAISE EXCEPTION 'This payment certificate exceeds your current certification authority ceiling' USING ERRCODE = 'P0403';
        END IF;
        NEW.limit_id := authority.id;
      ELSE
        NEW.limit_id := NULL;
      END IF;
    ELSIF NEW.action = 'request_void' AND prior.status = 'certified' THEN
      NEW.limit_id := NULL;
    ELSIF NEW.action IN ('void','decline_void') AND prior.status = 'void_requested' THEN
      IF prior.last_actor = NEW.actor THEN
        RAISE EXCEPTION 'A different project manager must decide this void request' USING ERRCODE = 'P0403';
      END IF;
      NEW.limit_id := NULL;
    ELSE
      RAISE EXCEPTION 'This payment certificate action is no longer available' USING ERRCODE = 'P0409';
    END IF;
  END IF;
  RETURN NEW;
END $$;

CREATE TRIGGER validate_certification_limit BEFORE INSERT ON payment_certification_limits FOR EACH ROW EXECUTE FUNCTION validate_payment_certificate_write();
CREATE TRIGGER validate_payment_certificate BEFORE INSERT ON payment_certificates FOR EACH ROW EXECUTE FUNCTION validate_payment_certificate_write();
CREATE TRIGGER validate_payment_certificate_event BEFORE INSERT ON payment_certificate_events FOR EACH ROW EXECUTE FUNCTION validate_payment_certificate_write();
CREATE TRIGGER immutable_certification_limits BEFORE UPDATE OR DELETE ON payment_certification_limits FOR EACH ROW EXECUTE FUNCTION deny_change();
CREATE TRIGGER immutable_payment_certificates BEFORE UPDATE OR DELETE ON payment_certificates FOR EACH ROW EXECUTE FUNCTION deny_change();
CREATE TRIGGER immutable_payment_certificate_events BEFORE UPDATE OR DELETE ON payment_certificate_events FOR EACH ROW EXECUTE FUNCTION deny_change();
