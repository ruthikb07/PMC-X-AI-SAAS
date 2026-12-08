-- 1. Supplier invoice bank settlements (E14 / E16)
CREATE TABLE supplier_payments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id uuid NOT NULL REFERENCES projects(id),
  invoice_id uuid NOT NULL,
  tranche_number integer NOT NULL CHECK(tranche_number > 0),
  paid_on date NOT NULL,
  due_date date CHECK(due_date IS NULL OR due_date >= paid_on),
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
  UNIQUE(project_id,invoice_id,tranche_number),
  UNIQUE(project_id,actor,operation),
  FOREIGN KEY(project_id,invoice_id) REFERENCES supplier_invoices(project_id,id),
  FOREIGN KEY(project_id,document_id) REFERENCES documents(project_id,id),
  FOREIGN KEY(document_id,document_revision) REFERENCES document_revisions(document_id,revision),
  FOREIGN KEY(project_id,actor) REFERENCES members(project_id,user_id)
);
CREATE INDEX supplier_payment_invoice_idx ON supplier_payments(project_id,invoice_id);
CREATE INDEX supplier_payment_ref_idx ON supplier_payments(project_id,payment_mode,upper(trim(instrument_reference)));

CREATE TABLE supplier_payment_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id uuid NOT NULL,
  payment_id uuid NOT NULL,
  version integer NOT NULL CHECK(version > 0),
  action text NOT NULL CHECK(action IN ('clear','return','request_void','void','decline_void')),
  settled_on date CHECK(action = 'clear' OR settled_on IS NULL),
  reason text NOT NULL CHECK(length(trim(reason)) BETWEEN 1 AND 1600),
  actor text NOT NULL,
  operation uuid NOT NULL,
  fingerprint text NOT NULL,
  recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE(project_id,id),
  UNIQUE(project_id,payment_id,version),
  UNIQUE(project_id,actor,operation),
  FOREIGN KEY(project_id,payment_id) REFERENCES supplier_payments(project_id,id),
  FOREIGN KEY(project_id,actor) REFERENCES members(project_id,user_id),
  CHECK(action <> 'clear' OR settled_on IS NOT NULL)
);

CREATE VIEW supplier_payment_register AS
  SELECT p.*,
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
  FROM supplier_payments p
  LEFT JOIN LATERAL (
    SELECT version, actor, action FROM supplier_payment_events
    WHERE project_id = p.project_id AND payment_id = p.id
    ORDER BY version DESC LIMIT 1
  ) v ON true
  LEFT JOIN LATERAL (
    SELECT settled_on, actor, recorded_at FROM supplier_payment_events
    WHERE project_id = p.project_id AND payment_id = p.id AND action = 'clear'
    ORDER BY version DESC LIMIT 1
  ) clr ON true;

CREATE VIEW supplier_invoice_balances AS
  SELECT i.project_id,
    i.id AS invoice_id,
    i.order_id,
    po.number AS order_number,
    i.supplier_id,
    s.name AS supplier,
    i.reference AS invoice_reference,
    i.revision,
    i.issued_on,
    i.currency,
    i.tax,
    i.freight,
    i.stated_total::numeric(32,2) AS stated_total,
    i.document_id,
    i.document_revision,
    coalesce(sum(p.amount) FILTER (WHERE p.status = 'recorded'),0)::numeric(32,2) AS pending_payment,
    coalesce(sum(p.amount) FILTER (WHERE p.status IN ('cleared','void_requested')),0)::numeric(32,2) AS cleared_paid,
    coalesce(sum(p.amount) FILTER (WHERE p.status IN ('recorded','cleared','void_requested')),0)::numeric(32,2) AS active_paid,
    (i.stated_total::numeric(32,2) - coalesce(sum(p.amount) FILTER (WHERE p.status IN ('recorded','cleared','void_requested')),0))::numeric(32,2) AS outstanding_payable,
    (i.stated_total::numeric(32,2) - coalesce(sum(p.amount) FILTER (WHERE p.status IN ('cleared','void_requested')),0))::numeric(32,2) AS settled_outstanding
  FROM supplier_invoices i
  JOIN supplier_invoice_reviews r ON (r.project_id,r.invoice_id) = (i.project_id,i.id) AND r.decision = 'matched'
  JOIN purchase_orders po ON (po.project_id,po.id) = (i.project_id,i.order_id)
  JOIN LATERAL (
    SELECT cr.name FROM supplier_revisions cr
    WHERE cr.project_id = i.project_id AND cr.supplier_id = i.supplier_id
    ORDER BY cr.revision DESC LIMIT 1
  ) s ON true
  LEFT JOIN supplier_payment_register p ON (p.project_id,p.invoice_id) = (i.project_id,i.id)
  WHERE i.stated_total > 0
  GROUP BY i.project_id,i.id,i.order_id,po.number,i.supplier_id,s.name,i.reference,i.revision,
    i.issued_on,i.currency,i.tax,i.freight,i.stated_total,i.document_id,i.document_revision;

CREATE FUNCTION validate_supplier_payment_write() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  inv supplier_invoice_balances%ROWTYPE;
  prior supplier_payment_register%ROWTYPE;
  next_tranche integer;
  active_total numeric(32,2);
  doc_rev integer;
  max_local_date date;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended(NEW.project_id::text,27));
  PERFORM pg_advisory_xact_lock(hashtextextended(NEW.project_id::text,83));
  PERFORM 1 FROM members WHERE project_id = NEW.project_id AND user_id = NEW.actor AND role = 'manager' AND revoked_at IS NULL FOR SHARE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Project manager required' USING ERRCODE = 'P0403';
  END IF;

  max_local_date := ((now() AT TIME ZONE 'UTC') + interval '14 hours')::date;

  IF TG_TABLE_NAME = 'supplier_payments' THEN
    IF NEW.paid_on > max_local_date THEN
      RAISE EXCEPTION 'Supplier payment date cannot be in the future' USING ERRCODE = '23514';
    END IF;
    PERFORM 1 FROM documents WHERE project_id = NEW.project_id AND id = NEW.document_id FOR SHARE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Payment advice document unavailable' USING ERRCODE = 'P0409';
    END IF;
    SELECT max(revision) INTO doc_rev FROM document_revisions WHERE project_id = NEW.project_id AND document_id = NEW.document_id;
    IF doc_rev IS DISTINCT FROM NEW.document_revision THEN
      RAISE EXCEPTION 'Select the current issued payment advice document revision' USING ERRCODE = 'P0409';
    END IF;
    SELECT * INTO inv FROM supplier_invoice_balances WHERE project_id = NEW.project_id AND invoice_id = NEW.invoice_id;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Select a matched supplier invoice with positive payable amount' USING ERRCODE = 'P0409';
    END IF;
    IF NEW.currency <> inv.currency THEN
      RAISE EXCEPTION 'Supplier payment currency must match the matched invoice currency' USING ERRCODE = 'P0409';
    END IF;
    SELECT coalesce(max(tranche_number),0) + 1 INTO next_tranche
      FROM supplier_payments WHERE project_id = NEW.project_id AND invoice_id = NEW.invoice_id;
    IF NEW.tranche_number <> next_tranche THEN
      RAISE EXCEPTION 'Refresh the supplier invoice tranches before recording' USING ERRCODE = 'P0409';
    END IF;
    IF EXISTS (
      SELECT 1 FROM supplier_payment_register d
      WHERE d.project_id = NEW.project_id AND d.payment_mode = NEW.payment_mode
        AND upper(trim(d.instrument_reference)) = upper(trim(NEW.instrument_reference))
        AND d.status NOT IN ('returned','voided')
    ) THEN
      RAISE EXCEPTION 'An active supplier payment with this mode and reference already exists' USING ERRCODE = 'P0409';
    END IF;
    SELECT coalesce(sum(amount),0)::numeric(32,2) INTO active_total
      FROM supplier_payment_register
      WHERE project_id = NEW.project_id AND invoice_id = NEW.invoice_id AND status NOT IN ('returned','voided');
    IF active_total + NEW.amount > inv.stated_total THEN
      RAISE EXCEPTION 'Payment exceeds remaining matched supplier invoice balance' USING ERRCODE = 'P0409';
    END IF;

  ELSE
    SELECT * INTO prior FROM supplier_payment_register WHERE project_id = NEW.project_id AND id = NEW.payment_id;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Supplier payment unavailable' USING ERRCODE = 'P0409';
    END IF;
    IF prior.version + 1 <> NEW.version THEN
      RAISE EXCEPTION 'Refresh the supplier payment before deciding' USING ERRCODE = 'P0409';
    END IF;
    IF NEW.action IN ('clear','return') AND prior.status = 'recorded' THEN
      IF prior.actor = NEW.actor THEN
        RAISE EXCEPTION 'A different project manager must clear or return this supplier payment' USING ERRCODE = 'P0403';
      END IF;
      IF NEW.action = 'clear' THEN
        IF NEW.settled_on IS NULL OR NEW.settled_on < prior.paid_on OR NEW.settled_on > max_local_date THEN
          RAISE EXCEPTION 'Settlement date must be on or after the payment date and not in the future' USING ERRCODE = '23514';
        END IF;
      END IF;
    ELSIF NEW.action = 'request_void' AND prior.status = 'cleared' THEN
      NULL;
    ELSIF NEW.action IN ('void','decline_void') AND prior.status = 'void_requested' THEN
      IF prior.last_actor = NEW.actor THEN
        RAISE EXCEPTION 'A different project manager must decide this void request' USING ERRCODE = 'P0403';
      END IF;
    ELSE
      RAISE EXCEPTION 'This supplier payment action is no longer available' USING ERRCODE = 'P0409';
    END IF;
  END IF;
  RETURN NEW;
END $$;

CREATE TRIGGER validate_supplier_payment BEFORE INSERT ON supplier_payments FOR EACH ROW EXECUTE FUNCTION validate_supplier_payment_write();
CREATE TRIGGER validate_supplier_payment_event BEFORE INSERT ON supplier_payment_events FOR EACH ROW EXECUTE FUNCTION validate_supplier_payment_write();
CREATE TRIGGER immutable_supplier_payments BEFORE UPDATE OR DELETE ON supplier_payments FOR EACH ROW EXECUTE FUNCTION deny_change();
CREATE TRIGGER immutable_supplier_payment_events BEFORE UPDATE OR DELETE ON supplier_payment_events FOR EACH ROW EXECUTE FUNCTION deny_change();

-- 2. Retention cash payouts and full withholding/deduction ledger (E13 / E14)
CREATE TABLE retention_payouts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id uuid NOT NULL REFERENCES projects(id),
  bill_id uuid NOT NULL,
  tranche_number integer NOT NULL CHECK(tranche_number > 0),
  paid_on date NOT NULL,
  due_date date CHECK(due_date IS NULL OR due_date >= paid_on),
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
  UNIQUE(project_id,bill_id,tranche_number),
  UNIQUE(project_id,actor,operation),
  FOREIGN KEY(project_id,bill_id) REFERENCES contractor_bills(project_id,id),
  FOREIGN KEY(project_id,document_id) REFERENCES documents(project_id,id),
  FOREIGN KEY(document_id,document_revision) REFERENCES document_revisions(document_id,revision),
  FOREIGN KEY(project_id,actor) REFERENCES members(project_id,user_id)
);
CREATE INDEX retention_payout_bill_idx ON retention_payouts(project_id,bill_id);
CREATE INDEX retention_payout_ref_idx ON retention_payouts(project_id,payment_mode,upper(trim(instrument_reference)));

CREATE TABLE retention_payout_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id uuid NOT NULL,
  payout_id uuid NOT NULL,
  version integer NOT NULL CHECK(version > 0),
  action text NOT NULL CHECK(action IN ('clear','return','request_void','void','decline_void')),
  settled_on date CHECK(action = 'clear' OR settled_on IS NULL),
  reason text NOT NULL CHECK(length(trim(reason)) BETWEEN 1 AND 1600),
  actor text NOT NULL,
  operation uuid NOT NULL,
  fingerprint text NOT NULL,
  recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE(project_id,id),
  UNIQUE(project_id,payout_id,version),
  UNIQUE(project_id,actor,operation),
  FOREIGN KEY(project_id,payout_id) REFERENCES retention_payouts(project_id,id),
  FOREIGN KEY(project_id,actor) REFERENCES members(project_id,user_id),
  CHECK(action <> 'clear' OR settled_on IS NOT NULL)
);

CREATE VIEW retention_payout_register AS
  SELECT p.*,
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
  FROM retention_payouts p
  LEFT JOIN LATERAL (
    SELECT version, actor, action FROM retention_payout_events
    WHERE project_id = p.project_id AND payout_id = p.id
    ORDER BY version DESC LIMIT 1
  ) v ON true
  LEFT JOIN LATERAL (
    SELECT settled_on, actor, recorded_at FROM retention_payout_events
    WHERE project_id = p.project_id AND payout_id = p.id AND action = 'clear'
    ORDER BY version DESC LIMIT 1
  ) clr ON true;

CREATE VIEW contractor_retention_balances AS
  WITH rel AS (
    SELECT m.project_id, m.bill_id,
      coalesce(sum(m.released),0)::numeric(32,2) AS approved_released,
      max(m.document_id::text)::uuid AS release_document_id,
      max(m.revision) AS release_document_revision
    FROM approved_retention_movements m
    GROUP BY m.project_id, m.bill_id
  ), payouts AS (
    SELECT project_id, bill_id,
      coalesce(sum(amount) FILTER (WHERE status = 'recorded'),0)::numeric(32,2) AS pending_payout,
      coalesce(sum(amount) FILTER (WHERE status IN ('cleared','void_requested')),0)::numeric(32,2) AS cleared_payout,
      coalesce(sum(amount) FILTER (WHERE status IN ('recorded','cleared','void_requested')),0)::numeric(32,2) AS active_payout
    FROM retention_payout_register
    GROUP BY project_id, bill_id
  )
  SELECT b.project_id,
    b.id AS bill_id,
    b.reference AS bill_reference,
    o.id AS order_id,
    o.reference AS work_order,
    bo.currency,
    w.retained::numeric(32,2) AS retained,
    coalesce(r.approved_released, 0)::numeric(32,2) AS approved_released,
    (w.retained - coalesce(r.approved_released, 0))::numeric(32,2) AS remaining_held,
    coalesce(p.pending_payout, 0)::numeric(32,2) AS pending_payout,
    coalesce(p.cleared_payout, 0)::numeric(32,2) AS cleared_payout,
    coalesce(p.active_payout, 0)::numeric(32,2) AS active_payout,
    greatest(0, coalesce(r.approved_released, 0) - coalesce(p.active_payout, 0))::numeric(32,2) AS payable_released_balance,
    greatest(0, coalesce(r.approved_released, 0) - coalesce(p.cleared_payout, 0))::numeric(32,2) AS unsettled_released_balance,
    r.release_document_id,
    r.release_document_revision
  FROM contractor_bills b
  JOIN work_orders o ON (o.project_id,o.id) = (b.project_id,b.order_id)
  JOIN boq_versions bo ON (bo.project_id,bo.revision) = (o.project_id,o.boq_revision)
  JOIN effective_contractor_bill_reviews v ON (v.project_id,v.bill_id) = (b.project_id,b.id)
  JOIN contractor_bill_withholdings w ON (w.project_id,w.bill_id) = (b.project_id,b.id)
  LEFT JOIN rel r ON (r.project_id,r.bill_id) = (b.project_id,b.id)
  LEFT JOIN payouts p ON (p.project_id,p.bill_id) = (b.project_id,b.id)
  WHERE w.retained > 0;

CREATE VIEW project_deduction_register AS
  SELECT o.project_id,
    o.id AS order_id,
    o.reference AS order_reference,
    o.contract_id,
    cr.name AS contractor,
    bo.currency,
    coalesce(sum(b.current_gross) FILTER (WHERE ev.bill_id IS NOT NULL), 0)::numeric(32,2) AS accepted_gross,
    coalesce(sum(w.retained) FILTER (WHERE ev.bill_id IS NOT NULL), 0)::numeric(32,2) AS total_retention_withheld,
    coalesce((SELECT sum(rb.approved_released) FROM contractor_retention_balances rb WHERE rb.project_id = o.project_id AND rb.order_id = o.id), 0)::numeric(32,2) AS total_retention_released,
    coalesce((SELECT sum(rb.cleared_payout) FROM contractor_retention_balances rb WHERE rb.project_id = o.project_id AND rb.order_id = o.id), 0)::numeric(32,2) AS total_retention_paid,
    coalesce(sum(w.deducted) FILTER (WHERE ev.bill_id IS NOT NULL), 0)::numeric(32,2) AS bill_agreed_deductions,
    coalesce((SELECT sum(c.contract_deduction) FROM payment_certificate_register c WHERE c.project_id = o.project_id AND c.order_id = o.id AND c.status IN ('certified','void_requested')), 0)::numeric(32,2) AS certified_contract_deduction,
    coalesce((SELECT sum(c.advance_recovery) FROM payment_certificate_register c WHERE c.project_id = o.project_id AND c.order_id = o.id AND c.status IN ('certified','void_requested')), 0)::numeric(32,2) AS certified_advance_recovery,
    coalesce((SELECT sum(c.tds_amount) FROM payment_certificate_register c WHERE c.project_id = o.project_id AND c.order_id = o.id AND c.status IN ('certified','void_requested')), 0)::numeric(32,2) AS certified_tds,
    coalesce((SELECT sum(c.gst_tds_amount) FROM payment_certificate_register c WHERE c.project_id = o.project_id AND c.order_id = o.id AND c.status IN ('certified','void_requested')), 0)::numeric(32,2) AS certified_gst_tds,
    coalesce((SELECT sum(c.labour_cess_amount) FROM payment_certificate_register c WHERE c.project_id = o.project_id AND c.order_id = o.id AND c.status IN ('certified','void_requested')), 0)::numeric(32,2) AS certified_labour_cess,
    coalesce((SELECT sum(c.withheld_amount) FROM payment_certificate_register c WHERE c.project_id = o.project_id AND c.order_id = o.id AND c.status IN ('certified','void_requested')), 0)::numeric(32,2) AS certified_withheld_holds
  FROM work_orders o
  JOIN work_order_decisions d ON (d.project_id,d.order_id) = (o.project_id,o.id) AND d.decision = 'issued'
  JOIN contractor_revisions cr ON (cr.project_id,cr.contractor_id,cr.revision) = (o.project_id,o.contractor_id,o.contractor_revision)
  JOIN boq_versions bo ON (bo.project_id,bo.revision) = (o.project_id,o.boq_revision)
  LEFT JOIN contractor_bills b ON (b.project_id,b.order_id) = (o.project_id,o.id)
  LEFT JOIN effective_contractor_bill_reviews ev ON (ev.project_id,ev.bill_id) = (b.project_id,b.id)
  LEFT JOIN contractor_bill_withholdings w ON (w.project_id,w.bill_id) = (b.project_id,b.id)
  GROUP BY o.project_id, o.id, o.reference, o.contract_id, cr.name, bo.currency;

CREATE FUNCTION validate_retention_payout_write() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  bal contractor_retention_balances%ROWTYPE;
  prior retention_payout_register%ROWTYPE;
  next_tranche integer;
  doc_rev integer;
  max_local_date date;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended(NEW.project_id::text,5));
  PERFORM pg_advisory_xact_lock(hashtextextended(NEW.project_id::text,76));
  PERFORM pg_advisory_xact_lock(hashtextextended(NEW.project_id::text,77));
  PERFORM pg_advisory_xact_lock(hashtextextended(NEW.project_id::text,84));
  PERFORM 1 FROM members WHERE project_id = NEW.project_id AND user_id = NEW.actor AND role = 'manager' AND revoked_at IS NULL FOR SHARE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Project manager required' USING ERRCODE = 'P0403';
  END IF;

  max_local_date := ((now() AT TIME ZONE 'UTC') + interval '14 hours')::date;

  IF TG_TABLE_NAME = 'retention_payouts' THEN
    IF NEW.paid_on > max_local_date THEN
      RAISE EXCEPTION 'Retention payout date cannot be in the future' USING ERRCODE = '23514';
    END IF;
    PERFORM 1 FROM documents WHERE project_id = NEW.project_id AND id = NEW.document_id FOR SHARE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Retention payout advice document unavailable' USING ERRCODE = 'P0409';
    END IF;
    SELECT max(revision) INTO doc_rev FROM document_revisions WHERE project_id = NEW.project_id AND document_id = NEW.document_id;
    IF doc_rev IS DISTINCT FROM NEW.document_revision THEN
      RAISE EXCEPTION 'Select the current issued payment advice document revision' USING ERRCODE = 'P0409';
    END IF;
    SELECT * INTO bal FROM contractor_retention_balances WHERE project_id = NEW.project_id AND bill_id = NEW.bill_id;
    IF NOT FOUND OR bal.payable_released_balance < NEW.amount THEN
      RAISE EXCEPTION 'Approved unpaid retention release balance is insufficient for this payout' USING ERRCODE = 'P0409';
    END IF;
    IF NEW.currency <> bal.currency THEN
      RAISE EXCEPTION 'Retention payout currency must match the bill currency' USING ERRCODE = 'P0409';
    END IF;
    SELECT coalesce(max(tranche_number),0) + 1 INTO next_tranche
      FROM retention_payouts WHERE project_id = NEW.project_id AND bill_id = NEW.bill_id;
    IF NEW.tranche_number <> next_tranche THEN
      RAISE EXCEPTION 'Refresh the retention release tranches before recording' USING ERRCODE = 'P0409';
    END IF;
    IF EXISTS (
      SELECT 1 FROM retention_payout_register d
      WHERE d.project_id = NEW.project_id AND d.payment_mode = NEW.payment_mode
        AND upper(trim(d.instrument_reference)) = upper(trim(NEW.instrument_reference))
        AND d.status NOT IN ('returned','voided')
    ) THEN
      RAISE EXCEPTION 'An active retention payout with this mode and reference already exists' USING ERRCODE = 'P0409';
    END IF;

  ELSE
    SELECT * INTO prior FROM retention_payout_register WHERE project_id = NEW.project_id AND id = NEW.payout_id;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Retention payout unavailable' USING ERRCODE = 'P0409';
    END IF;
    IF prior.version + 1 <> NEW.version THEN
      RAISE EXCEPTION 'Refresh the retention payout before deciding' USING ERRCODE = 'P0409';
    END IF;
    IF NEW.action IN ('clear','return') AND prior.status = 'recorded' THEN
      IF prior.actor = NEW.actor THEN
        RAISE EXCEPTION 'A different project manager must clear or return this retention payout' USING ERRCODE = 'P0403';
      END IF;
      IF NEW.action = 'clear' THEN
        IF NEW.settled_on IS NULL OR NEW.settled_on < prior.paid_on OR NEW.settled_on > max_local_date THEN
          RAISE EXCEPTION 'Settlement date must be on or after payout date and not in the future' USING ERRCODE = '23514';
        END IF;
      END IF;
    ELSIF NEW.action = 'request_void' AND prior.status = 'cleared' THEN
      NULL;
    ELSIF NEW.action IN ('void','decline_void') AND prior.status = 'void_requested' THEN
      IF prior.last_actor = NEW.actor THEN
        RAISE EXCEPTION 'A different project manager must decide this retention payout void request' USING ERRCODE = 'P0403';
      END IF;
    ELSE
      RAISE EXCEPTION 'This retention payout action is no longer available' USING ERRCODE = 'P0409';
    END IF;
  END IF;
  RETURN NEW;
END $$;

CREATE FUNCTION guard_retention_restore_against_payouts() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  unpaid_released numeric(32,2);
BEGIN
  IF NEW.restores IS NOT NULL THEN
    PERFORM pg_advisory_xact_lock(hashtextextended(NEW.project_id::text,5));
    PERFORM pg_advisory_xact_lock(hashtextextended(NEW.project_id::text,76));
    PERFORM pg_advisory_xact_lock(hashtextextended(NEW.project_id::text,77));
    PERFORM pg_advisory_xact_lock(hashtextextended(NEW.project_id::text,84));
    SELECT coalesce(payable_released_balance, 0) INTO unpaid_released
      FROM contractor_retention_balances
      WHERE project_id = NEW.project_id AND bill_id = NEW.bill_id;
    IF coalesce(unpaid_released, 0) < NEW.amount THEN
      RAISE EXCEPTION 'Void active retention payouts on this bill before restoring disbursed retention' USING ERRCODE = 'P0409';
    END IF;
  END IF;
  RETURN NEW;
END $$;

CREATE TRIGGER validate_retention_payout BEFORE INSERT ON retention_payouts FOR EACH ROW EXECUTE FUNCTION validate_retention_payout_write();
CREATE TRIGGER validate_retention_payout_event BEFORE INSERT ON retention_payout_events FOR EACH ROW EXECUTE FUNCTION validate_retention_payout_write();
CREATE TRIGGER zz_guard_retention_restore BEFORE INSERT ON retention_requests FOR EACH ROW EXECUTE FUNCTION guard_retention_restore_against_payouts();
CREATE TRIGGER immutable_retention_payouts BEFORE UPDATE OR DELETE ON retention_payouts FOR EACH ROW EXECUTE FUNCTION deny_change();
CREATE TRIGGER immutable_retention_payout_events BEFORE UPDATE OR DELETE ON retention_payout_events FOR EACH ROW EXECUTE FUNCTION deny_change();

-- 3. Contractor Final Accounts / Final Billing (H06)
CREATE TABLE contractor_final_accounts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id uuid NOT NULL REFERENCES projects(id),
  order_id uuid NOT NULL,
  reference text NOT NULL CHECK(length(trim(reference)) BETWEEN 1 AND 64),
  closeout_on date NOT NULL,
  currency text NOT NULL CHECK(currency IN ('AED','EUR','GBP','INR','USD')),
  effective_order_value numeric(32,2) NOT NULL CHECK(effective_order_value >= 0),
  accepted_bills_gross numeric(32,2) NOT NULL CHECK(accepted_bills_gross >= 0),
  certified_ipc_net numeric(32,2) NOT NULL CHECK(certified_ipc_net >= 0),
  cleared_ipc_paid numeric(32,2) NOT NULL CHECK(cleared_ipc_paid >= 0),
  retention_held numeric(32,2) NOT NULL CHECK(retention_held >= 0),
  retention_released numeric(32,2) NOT NULL CHECK(retention_released >= 0),
  final_retention_release numeric(32,2) NOT NULL CHECK(final_retention_release >= 0),
  liquidated_damages numeric(32,2) NOT NULL CHECK(liquidated_damages >= 0),
  other_adjustments numeric(32,2) NOT NULL,
  final_net_payable numeric(32,2) NOT NULL CHECK(final_net_payable >= 0),
  document_id uuid NOT NULL,
  document_revision integer NOT NULL,
  note text NOT NULL CHECK(length(trim(note)) BETWEEN 1 AND 1600),
  actor text NOT NULL,
  operation uuid NOT NULL,
  fingerprint text NOT NULL,
  submitted_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE(project_id,id),
  UNIQUE(project_id,actor,operation),
  FOREIGN KEY(project_id,order_id) REFERENCES work_orders(project_id,id),
  FOREIGN KEY(project_id,document_id) REFERENCES documents(project_id,id),
  FOREIGN KEY(document_id,document_revision) REFERENCES document_revisions(document_id,revision),
  FOREIGN KEY(project_id,actor) REFERENCES members(project_id,user_id)
);
CREATE UNIQUE INDEX contractor_final_account_ref ON contractor_final_accounts(project_id,upper(trim(reference)));

CREATE TABLE contractor_final_account_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id uuid NOT NULL,
  account_id uuid NOT NULL,
  version integer NOT NULL CHECK(version > 0),
  action text NOT NULL CHECK(action IN ('certify','return','request_void','void','decline_void')),
  reason text NOT NULL CHECK(length(trim(reason)) BETWEEN 1 AND 1600),
  actor text NOT NULL,
  operation uuid NOT NULL,
  fingerprint text NOT NULL,
  recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE(project_id,id),
  UNIQUE(project_id,account_id,version),
  UNIQUE(project_id,actor,operation),
  FOREIGN KEY(project_id,account_id) REFERENCES contractor_final_accounts(project_id,id),
  FOREIGN KEY(project_id,actor) REFERENCES members(project_id,user_id)
);

CREATE VIEW contractor_final_account_register AS
  SELECT f.*,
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
    crt.actor AS certified_by,
    crt.recorded_at AS certified_at
  FROM contractor_final_accounts f
  LEFT JOIN LATERAL (
    SELECT version, actor, action FROM contractor_final_account_events
    WHERE project_id = f.project_id AND account_id = f.id
    ORDER BY version DESC LIMIT 1
  ) v ON true
  LEFT JOIN LATERAL (
    SELECT actor, recorded_at FROM contractor_final_account_events
    WHERE project_id = f.project_id AND account_id = f.id AND action = 'certify'
    ORDER BY version DESC LIMIT 1
  ) crt ON true;

CREATE FUNCTION validate_contractor_final_account_write() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  ord work_orders%ROWTYPE;
  boq_curr text;
  prior contractor_final_account_register%ROWTYPE;
  doc_rev integer;
  calc_order numeric(32,2);
  calc_billed numeric(32,2);
  calc_cert_net numeric(32,2);
  calc_paid numeric(32,2);
  calc_ret_held numeric(32,2);
  calc_ret_rel numeric(32,2);
  calc_final_net numeric(32,2);
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended(NEW.project_id::text,5));
  PERFORM pg_advisory_xact_lock(hashtextextended(NEW.project_id::text,76));
  PERFORM pg_advisory_xact_lock(hashtextextended(NEW.project_id::text,77));
  PERFORM pg_advisory_xact_lock(hashtextextended(NEW.project_id::text,84));
  PERFORM 1 FROM members WHERE project_id = NEW.project_id AND user_id = NEW.actor AND role = 'manager' AND revoked_at IS NULL FOR SHARE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Project manager required' USING ERRCODE = 'P0403';
  END IF;

  IF TG_TABLE_NAME = 'contractor_final_accounts' THEN
    IF NEW.closeout_on > ((now() AT TIME ZONE 'UTC') + interval '14 hours')::date THEN
      RAISE EXCEPTION 'Final account closeout date cannot be in the future' USING ERRCODE = '23514';
    END IF;
    SELECT * INTO ord FROM work_orders WHERE project_id = NEW.project_id AND id = NEW.order_id;
    IF NOT FOUND OR NOT EXISTS (
      SELECT 1 FROM work_order_decisions d WHERE d.project_id = NEW.project_id AND d.order_id = NEW.order_id AND d.decision = 'issued'
    ) THEN
      RAISE EXCEPTION 'Select an issued work order for final account billing' USING ERRCODE = 'P0409';
    END IF;
    IF EXISTS (
      SELECT 1 FROM contractor_final_account_register f
      WHERE f.project_id = NEW.project_id AND f.order_id = NEW.order_id AND f.status NOT IN ('returned','voided')
    ) THEN
      RAISE EXCEPTION 'An active or certified final account already exists for this work order' USING ERRCODE = 'P0409';
    END IF;
    IF EXISTS (
      SELECT 1 FROM contractor_bills b LEFT JOIN contractor_bill_reviews r ON (r.project_id,r.bill_id) = (b.project_id,b.id)
      WHERE b.project_id = NEW.project_id AND b.order_id = NEW.order_id AND r.bill_id IS NULL
    ) THEN
      RAISE EXCEPTION 'Review all submitted RA bills on this work order before preparing the final account' USING ERRCODE = 'P0409';
    END IF;
    IF EXISTS (
      SELECT 1 FROM contractor_bill_reversals r JOIN contractor_bills b ON (b.project_id,b.id) = (r.project_id,r.bill_id)
      LEFT JOIN contractor_reversal_reviews rr ON (rr.project_id,rr.reversal_id) = (r.project_id,r.id)
      WHERE b.project_id = NEW.project_id AND b.order_id = NEW.order_id AND rr.reversal_id IS NULL
    ) THEN
      RAISE EXCEPTION 'Decide all pending RA bill reversals on this work order before final account' USING ERRCODE = 'P0409';
    END IF;
    IF EXISTS (
      SELECT 1 FROM contractor_variations v LEFT JOIN contractor_variation_reviews r ON (r.project_id,r.variation_id) = (v.project_id,v.id)
      WHERE v.project_id = NEW.project_id AND v.order_id = NEW.order_id AND r.variation_id IS NULL
    ) THEN
      RAISE EXCEPTION 'Review all pending variations on this work order before final account' USING ERRCODE = 'P0409';
    END IF;
    IF EXISTS (
      SELECT 1 FROM payment_certificate_register pc WHERE pc.project_id = NEW.project_id AND pc.order_id = NEW.order_id AND pc.status = 'submitted'
    ) THEN
      RAISE EXCEPTION 'Review all pending payment certificates on this work order before final account' USING ERRCODE = 'P0409';
    END IF;
    PERFORM 1 FROM documents WHERE project_id = NEW.project_id AND id = NEW.document_id FOR SHARE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Final account settlement document unavailable' USING ERRCODE = 'P0409';
    END IF;
    SELECT max(revision) INTO doc_rev FROM document_revisions WHERE project_id = NEW.project_id AND document_id = NEW.document_id;
    IF doc_rev IS DISTINCT FROM NEW.document_revision THEN
      RAISE EXCEPTION 'Select the current issued closeout document revision' USING ERRCODE = 'P0409';
    END IF;
    SELECT currency INTO boq_curr FROM boq_versions WHERE project_id = NEW.project_id AND revision = ord.boq_revision;
    SELECT coalesce(sum(amount),0)::numeric(32,2) INTO calc_order FROM effective_work_order_lines WHERE project_id = NEW.project_id AND order_id = NEW.order_id;
    SELECT coalesce(sum(b.current_gross),0)::numeric(32,2) INTO calc_billed
      FROM contractor_bills b JOIN effective_contractor_bill_reviews ev ON (ev.project_id,ev.bill_id) = (b.project_id,b.id)
      WHERE b.project_id = NEW.project_id AND b.order_id = NEW.order_id;
    SELECT coalesce(sum(net_payable),0)::numeric(32,2) INTO calc_cert_net
      FROM payment_certificate_register WHERE project_id = NEW.project_id AND order_id = NEW.order_id AND status IN ('certified','void_requested');
    SELECT coalesce(sum(cleared_paid),0)::numeric(32,2) INTO calc_paid
      FROM certified_payment_balances WHERE project_id = NEW.project_id AND order_id = NEW.order_id;
    SELECT coalesce(sum(retained),0)::numeric(32,2), coalesce(sum(approved_released),0)::numeric(32,2)
      INTO calc_ret_held, calc_ret_rel
      FROM contractor_retention_balances WHERE project_id = NEW.project_id AND order_id = NEW.order_id;
    IF NEW.final_retention_release > (calc_ret_held - calc_ret_rel) THEN
      RAISE EXCEPTION 'Final retention release exceeds remaining held retention balance' USING ERRCODE = 'P0409';
    END IF;
    calc_final_net := (calc_cert_net - calc_paid) + NEW.final_retention_release + NEW.other_adjustments - NEW.liquidated_damages;
    IF calc_final_net < 0 THEN
      RAISE EXCEPTION 'Liquidated damages and negative adjustments exceed remaining certified and retention balance' USING ERRCODE = '23514';
    END IF;
    IF NEW.currency <> boq_curr
      OR NEW.effective_order_value <> calc_order
      OR NEW.accepted_bills_gross <> calc_billed
      OR NEW.certified_ipc_net <> calc_cert_net
      OR NEW.cleared_ipc_paid <> calc_paid
      OR NEW.retention_held <> calc_ret_held
      OR NEW.retention_released <> calc_ret_rel
      OR NEW.final_net_payable <> calc_final_net THEN
      RAISE EXCEPTION 'Final account figures do not match authoritative server order balances' USING ERRCODE = 'P0409';
    END IF;

  ELSE
    SELECT * INTO prior FROM contractor_final_account_register WHERE project_id = NEW.project_id AND id = NEW.account_id;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Contractor final account unavailable' USING ERRCODE = 'P0409';
    END IF;
    IF prior.version + 1 <> NEW.version THEN
      RAISE EXCEPTION 'Refresh the contractor final account before deciding' USING ERRCODE = 'P0409';
    END IF;
    IF NEW.action IN ('certify','return') AND prior.status = 'submitted' THEN
      IF prior.actor = NEW.actor THEN
        RAISE EXCEPTION 'A different project manager must certify or return this final account' USING ERRCODE = 'P0403';
      END IF;
      IF NEW.action = 'certify' THEN
        SELECT max(revision) INTO doc_rev FROM document_revisions WHERE project_id = NEW.project_id AND document_id = prior.document_id;
        IF doc_rev IS DISTINCT FROM prior.document_revision THEN
          RAISE EXCEPTION 'Closeout document was superseded; return and resubmit against current revision' USING ERRCODE = 'P0409';
        END IF;
      END IF;
    ELSIF NEW.action = 'request_void' AND prior.status = 'certified' THEN
      NULL;
    ELSIF NEW.action IN ('void','decline_void') AND prior.status = 'void_requested' THEN
      IF prior.last_actor = NEW.actor THEN
        RAISE EXCEPTION 'A different project manager must decide this final account void request' USING ERRCODE = 'P0403';
      END IF;
    ELSE
      RAISE EXCEPTION 'This final account action is no longer available' USING ERRCODE = 'P0409';
    END IF;
  END IF;
  RETURN NEW;
END $$;

CREATE FUNCTION guard_finalized_order_changes() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM contractor_final_account_register f
    WHERE f.project_id = NEW.project_id AND f.order_id = NEW.order_id AND f.status IN ('submitted','certified','void_requested')
  ) THEN
    RAISE EXCEPTION 'Work order has an active or certified final account; void or return it first' USING ERRCODE = 'P0409';
  END IF;
  RETURN NEW;
END $$;

CREATE TRIGGER validate_contractor_final_account BEFORE INSERT ON contractor_final_accounts FOR EACH ROW EXECUTE FUNCTION validate_contractor_final_account_write();
CREATE TRIGGER validate_contractor_final_account_event BEFORE INSERT ON contractor_final_account_events FOR EACH ROW EXECUTE FUNCTION validate_contractor_final_account_write();
CREATE TRIGGER zz_guard_finalized_order_bills BEFORE INSERT ON contractor_bills FOR EACH ROW EXECUTE FUNCTION guard_finalized_order_changes();
CREATE TRIGGER zz_guard_finalized_order_variations BEFORE INSERT ON contractor_variations FOR EACH ROW EXECUTE FUNCTION guard_finalized_order_changes();
CREATE TRIGGER immutable_contractor_final_accounts BEFORE UPDATE OR DELETE ON contractor_final_accounts FOR EACH ROW EXECUTE FUNCTION deny_change();
CREATE TRIGGER immutable_contractor_final_account_events BEFORE UPDATE OR DELETE ON contractor_final_account_events FOR EACH ROW EXECUTE FUNCTION deny_change();
