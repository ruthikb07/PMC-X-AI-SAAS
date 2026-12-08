CREATE TABLE payment_disbursements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id uuid NOT NULL REFERENCES projects(id),
  certificate_id uuid NOT NULL,
  tranche_number integer NOT NULL CHECK(tranche_number > 0),
  disbursed_on date NOT NULL,
  due_date date CHECK(due_date IS NULL OR due_date >= disbursed_on),
  payment_mode text NOT NULL CHECK(payment_mode IN ('NEFT','RTGS','IMPS','UPI','CHEQUE','DD','BANK_TRANSFER')),
  instrument_reference text NOT NULL CHECK(length(trim(instrument_reference)) BETWEEN 1 AND 120),
  currency text NOT NULL CHECK(currency IN ('AED','EUR','GBP','INR','USD')),
  amount numeric(32,2) NOT NULL CHECK(amount > 0),
  account_note text NOT NULL CHECK(length(trim(account_note)) BETWEEN 1 AND 800),
  document_id uuid NOT NULL,
  document_revision integer NOT NULL,
  actor text NOT NULL,
  operation uuid NOT NULL,
  fingerprint text NOT NULL,
  recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE(project_id,id),
  UNIQUE(project_id,certificate_id,tranche_number),
  UNIQUE(project_id,actor,operation),
  FOREIGN KEY(project_id,certificate_id) REFERENCES payment_certificates(project_id,id),
  FOREIGN KEY(project_id,document_id) REFERENCES documents(project_id,id),
  FOREIGN KEY(document_id,document_revision) REFERENCES document_revisions(document_id,revision),
  FOREIGN KEY(project_id,actor) REFERENCES members(project_id,user_id)
);
CREATE INDEX payment_disbursement_cert_idx ON payment_disbursements(project_id,certificate_id);
CREATE INDEX payment_disbursement_ref_idx ON payment_disbursements(project_id,payment_mode,upper(trim(instrument_reference)));

CREATE TABLE payment_disbursement_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id uuid NOT NULL,
  disbursement_id uuid NOT NULL,
  version integer NOT NULL CHECK(version > 0),
  action text NOT NULL CHECK(action IN ('clear','return','request_void','void','decline_void')),
  settled_on date CHECK(action = 'clear' OR settled_on IS NULL),
  reason text NOT NULL CHECK(length(trim(reason)) BETWEEN 1 AND 1600),
  actor text NOT NULL,
  operation uuid NOT NULL,
  fingerprint text NOT NULL,
  recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE(project_id,id),
  UNIQUE(project_id,disbursement_id,version),
  UNIQUE(project_id,actor,operation),
  FOREIGN KEY(project_id,disbursement_id) REFERENCES payment_disbursements(project_id,id),
  FOREIGN KEY(project_id,actor) REFERENCES members(project_id,user_id),
  CHECK(action <> 'clear' OR settled_on IS NOT NULL)
);

CREATE VIEW payment_disbursement_register AS
  SELECT d.*,
    coalesce(v.version,0) AS version,
    v.actor AS last_actor,
    CASE v.action
      WHEN 'clear' THEN 'cleared'
      WHEN 'return' THEN 'returned'
      WHEN 'request_void' THEN 'void_requested'
      WHEN 'void' THEN 'voided'
      WHEN 'decline_void' THEN 'cleared'
      ELSE 'recorded'
    END AS status,
    clr.settled_on,
    clr.actor AS cleared_by,
    clr.recorded_at AS cleared_at
  FROM payment_disbursements d
  LEFT JOIN LATERAL (
    SELECT version,actor,action
    FROM payment_disbursement_events
    WHERE project_id = d.project_id AND disbursement_id = d.id
    ORDER BY version DESC LIMIT 1
  ) v ON true
  LEFT JOIN LATERAL (
    SELECT settled_on,actor,recorded_at
    FROM payment_disbursement_events
    WHERE project_id = d.project_id AND disbursement_id = d.id AND action = 'clear'
    ORDER BY version DESC LIMIT 1
  ) clr ON true;

CREATE VIEW certified_payment_balances AS
  SELECT c.project_id,
    c.id AS certificate_id,
    c.order_id,
    o.reference AS order_reference,
    cr.name AS contractor,
    c.bill_id,
    b.reference AS bill_reference,
    c.certificate_number,
    c.reference AS certificate_reference,
    c.period_from,
    c.period_to,
    c.currency,
    c.gross_certified,
    c.tax_amount,
    c.gross_including_tax,
    c.total_recoveries,
    c.withheld_amount,
    c.net_payable AS certified_payable,
    c.status AS certificate_status,
    c.certified_at,
    coalesce(sum(d.amount) FILTER (WHERE d.status = 'recorded'),0)::numeric(32,2) AS pending_disbursement,
    coalesce(sum(d.amount) FILTER (WHERE d.status IN ('cleared','void_requested')),0)::numeric(32,2) AS cleared_paid,
    coalesce(sum(d.amount) FILTER (WHERE d.status IN ('recorded','cleared','void_requested')),0)::numeric(32,2) AS active_disbursed,
    (c.net_payable - coalesce(sum(d.amount) FILTER (WHERE d.status IN ('recorded','cleared','void_requested')),0))::numeric(32,2) AS outstanding_payable,
    (c.net_payable - coalesce(sum(d.amount) FILTER (WHERE d.status IN ('cleared','void_requested')),0))::numeric(32,2) AS settled_outstanding,
    coalesce(sum(d.amount) FILTER (WHERE d.status = 'recorded' AND d.due_date IS NOT NULL AND d.due_date < (now() AT TIME ZONE 'UTC')::date),0)::numeric(32,2) AS past_due_in_flight
  FROM payment_certificate_register c
  JOIN work_orders o ON (o.project_id,o.id) = (c.project_id,c.order_id)
  JOIN contractor_revisions cr ON (cr.project_id,cr.contractor_id,cr.revision) = (o.project_id,o.contractor_id,o.contractor_revision)
  JOIN contractor_bills b ON (b.project_id,b.id) = (c.project_id,c.bill_id)
  LEFT JOIN payment_disbursement_register d ON (d.project_id,d.certificate_id) = (c.project_id,c.id)
  WHERE c.status IN ('certified','void_requested')
  GROUP BY c.project_id,c.id,c.order_id,o.reference,cr.name,c.bill_id,b.reference,c.certificate_number,c.reference,
    c.period_from,c.period_to,c.currency,c.gross_certified,c.tax_amount,c.gross_including_tax,
    c.total_recoveries,c.withheld_amount,c.net_payable,c.status,c.certified_at;

CREATE FUNCTION validate_payment_disbursement_write() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  cert payment_certificate_register%ROWTYPE;
  prior payment_disbursement_register%ROWTYPE;
  next_tranche integer;
  active_total numeric(32,2);
  doc_rev integer;
  max_local_date date;
BEGIN
  -- Always take lock 5 -> 76 -> 77 to avoid any lock-order inversion deadlock.
  PERFORM pg_advisory_xact_lock(hashtextextended(NEW.project_id::text,5));
  PERFORM pg_advisory_xact_lock(hashtextextended(NEW.project_id::text,76));
  PERFORM pg_advisory_xact_lock(hashtextextended(NEW.project_id::text,77));

  PERFORM 1 FROM members WHERE project_id = NEW.project_id AND user_id = NEW.actor AND role = 'manager' AND revoked_at IS NULL FOR SHARE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Project manager required' USING ERRCODE = 'P0403';
  END IF;

  max_local_date := ((now() AT TIME ZONE 'UTC') + interval '14 hours')::date;

  IF TG_TABLE_NAME = 'payment_disbursements' THEN
    IF NEW.disbursed_on > max_local_date THEN
      RAISE EXCEPTION 'Disbursement date cannot be in the future' USING ERRCODE = '23514';
    END IF;
    PERFORM 1 FROM documents WHERE project_id = NEW.project_id AND id = NEW.document_id FOR SHARE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Payment advice document unavailable' USING ERRCODE = 'P0409';
    END IF;
    SELECT max(revision) INTO doc_rev FROM document_revisions WHERE project_id = NEW.project_id AND document_id = NEW.document_id;
    IF doc_rev IS DISTINCT FROM NEW.document_revision THEN
      RAISE EXCEPTION 'Select the current issued payment advice document revision' USING ERRCODE = 'P0409';
    END IF;
    SELECT * INTO cert FROM payment_certificate_register
      WHERE project_id = NEW.project_id AND id = NEW.certificate_id;
    IF NOT FOUND OR cert.status <> 'certified' THEN
      RAISE EXCEPTION 'Select an active certified payment certificate' USING ERRCODE = 'P0409';
    END IF;
    IF NEW.currency <> cert.currency THEN
      RAISE EXCEPTION 'Disbursement currency must match the certified certificate currency' USING ERRCODE = 'P0409';
    END IF;
    SELECT coalesce(max(tranche_number),0) + 1 INTO next_tranche
      FROM payment_disbursements WHERE project_id = NEW.project_id AND certificate_id = NEW.certificate_id;
    IF NEW.tranche_number <> next_tranche THEN
      RAISE EXCEPTION 'Refresh the payment certificate tranches before recording' USING ERRCODE = 'P0409';
    END IF;
    IF EXISTS (
      SELECT 1 FROM payment_disbursement_register d
      WHERE d.project_id = NEW.project_id
        AND d.payment_mode = NEW.payment_mode
        AND upper(trim(d.instrument_reference)) = upper(trim(NEW.instrument_reference))
        AND d.status NOT IN ('returned','voided')
    ) THEN
      RAISE EXCEPTION 'An active disbursement with this payment mode and reference already exists' USING ERRCODE = 'P0409';
    END IF;
    SELECT coalesce(sum(amount),0)::numeric(32,2) INTO active_total
      FROM payment_disbursement_register
      WHERE project_id = NEW.project_id AND certificate_id = NEW.certificate_id AND status NOT IN ('returned','voided');
    IF active_total + NEW.amount > cert.net_payable THEN
      RAISE EXCEPTION 'Disbursement exceeds remaining certified net payable balance' USING ERRCODE = 'P0409';
    END IF;

  ELSE
    SELECT * INTO prior FROM payment_disbursement_register
      WHERE project_id = NEW.project_id AND id = NEW.disbursement_id;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Payment disbursement unavailable' USING ERRCODE = 'P0409';
    END IF;
    IF prior.version + 1 <> NEW.version THEN
      RAISE EXCEPTION 'Refresh the payment disbursement before deciding' USING ERRCODE = 'P0409';
    END IF;
    IF NEW.action IN ('clear','return') AND prior.status = 'recorded' THEN
      IF prior.actor = NEW.actor THEN
        RAISE EXCEPTION 'A different project manager must verify or return this disbursement' USING ERRCODE = 'P0403';
      END IF;
      IF NEW.action = 'clear' THEN
        IF NEW.settled_on IS NULL OR NEW.settled_on < prior.disbursed_on OR NEW.settled_on > max_local_date THEN
          RAISE EXCEPTION 'Bank settlement date must be on or after the disbursement date and not in the future' USING ERRCODE = '23514';
        END IF;
        SELECT * INTO cert FROM payment_certificate_register
          WHERE project_id = NEW.project_id AND id = prior.certificate_id;
        IF NOT FOUND OR cert.status <> 'certified' THEN
          RAISE EXCEPTION 'Underlying payment certificate is no longer certified' USING ERRCODE = 'P0409';
        END IF;
      END IF;
    ELSIF NEW.action = 'request_void' AND prior.status = 'cleared' THEN
      NULL;
    ELSIF NEW.action IN ('void','decline_void') AND prior.status = 'void_requested' THEN
      IF prior.last_actor = NEW.actor THEN
        RAISE EXCEPTION 'A different project manager must decide this disbursement void request' USING ERRCODE = 'P0403';
      END IF;
    ELSE
      RAISE EXCEPTION 'This disbursement action is no longer available' USING ERRCODE = 'P0409';
    END IF;
  END IF;
  RETURN NEW;
END $$;

-- Runs alphabetically AFTER validate_payment_certificate_event on payment_certificate_events,
-- which has already acquired locks 5 -> 76; acquire 77 to maintain 5 -> 76 -> 77 ordering.
CREATE FUNCTION guard_certificate_disbursements_on_void() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.action IN ('request_void','void') THEN
    PERFORM pg_advisory_xact_lock(hashtextextended(NEW.project_id::text,5));
    PERFORM pg_advisory_xact_lock(hashtextextended(NEW.project_id::text,76));
    PERFORM pg_advisory_xact_lock(hashtextextended(NEW.project_id::text,77));
    IF EXISTS (
      SELECT 1 FROM payment_disbursement_register d
      WHERE d.project_id = NEW.project_id AND d.certificate_id = NEW.certificate_id
        AND d.status NOT IN ('returned','voided')
    ) THEN
      RAISE EXCEPTION 'Return or void all active payment disbursements on this certificate first' USING ERRCODE = 'P0409';
    END IF;
  END IF;
  RETURN NEW;
END $$;

CREATE TRIGGER validate_payment_disbursement BEFORE INSERT ON payment_disbursements FOR EACH ROW EXECUTE FUNCTION validate_payment_disbursement_write();
CREATE TRIGGER validate_payment_disbursement_event BEFORE INSERT ON payment_disbursement_events FOR EACH ROW EXECUTE FUNCTION validate_payment_disbursement_write();
CREATE TRIGGER zz_guard_certificate_disbursement_void BEFORE INSERT ON payment_certificate_events FOR EACH ROW EXECUTE FUNCTION guard_certificate_disbursements_on_void();
CREATE TRIGGER immutable_payment_disbursements BEFORE UPDATE OR DELETE ON payment_disbursements FOR EACH ROW EXECUTE FUNCTION deny_change();
CREATE TRIGGER immutable_payment_disbursement_events BEFORE UPDATE OR DELETE ON payment_disbursement_events FOR EACH ROW EXECUTE FUNCTION deny_change();
