CREATE TABLE customer_receipts (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), project_id uuid NOT NULL REFERENCES projects(id),
 customer_id uuid NOT NULL, currency text NOT NULL CHECK(currency IN ('AED','EUR','GBP','INR','USD')),
 reference text NOT NULL CHECK(length(trim(reference)) BETWEEN 1 AND 140),
 received_on date NOT NULL, amount numeric(31,2) NOT NULL CHECK(amount>0),
 allocations jsonb NOT NULL CHECK(jsonb_typeof(allocations)='array' AND jsonb_array_length(allocations) BETWEEN 1 AND 100),
 document_id uuid NOT NULL, document_revision integer NOT NULL, actor text NOT NULL, operation uuid NOT NULL, fingerprint text NOT NULL,
 recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 UNIQUE(project_id,id), UNIQUE(project_id,actor,operation),
 FOREIGN KEY(project_id,customer_id) REFERENCES project_customers(project_id,id),
 FOREIGN KEY(project_id,actor) REFERENCES members(project_id,user_id),
 FOREIGN KEY(project_id,document_id) REFERENCES documents(project_id,id),
 FOREIGN KEY(document_id,document_revision) REFERENCES document_revisions(document_id,revision)
);
CREATE INDEX customer_receipts_ref ON customer_receipts(project_id,upper(trim(reference)));
CREATE TABLE customer_receipt_events (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), project_id uuid NOT NULL, receipt_id uuid NOT NULL,
 version integer NOT NULL CHECK(version>0), action text NOT NULL CHECK(action IN ('clear','return','request_void','void','decline_void')),
 reason text NOT NULL CHECK(length(trim(reason)) BETWEEN 1 AND 1600),
 settled_on date, CHECK((action='clear')=(settled_on IS NOT NULL)),
 actor text NOT NULL, operation uuid NOT NULL, fingerprint text NOT NULL, recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 UNIQUE(project_id,receipt_id,version), UNIQUE(project_id,actor,operation),
 FOREIGN KEY(project_id,actor) REFERENCES members(project_id,user_id),
 FOREIGN KEY(project_id,receipt_id) REFERENCES customer_receipts(project_id,id)
);
CREATE VIEW customer_receipt_register AS
 SELECT r.*,coalesce(e.version,0) AS version,e.actor AS last_actor,
   CASE e.action WHEN 'clear' THEN 'cleared' WHEN 'return' THEN 'returned' WHEN 'request_void' THEN 'void_requested'
     WHEN 'void' THEN 'voided' WHEN 'decline_void' THEN 'cleared' ELSE 'recorded' END AS status,
   (SELECT settled_on FROM customer_receipt_events WHERE project_id=r.project_id AND receipt_id=r.id AND action='clear') AS settled_on
 FROM customer_receipts r LEFT JOIN LATERAL (SELECT version,actor,action FROM customer_receipt_events
   WHERE project_id=r.project_id AND receipt_id=r.id ORDER BY version DESC LIMIT 1) e ON true;
CREATE VIEW customer_receipt_allocations AS
 SELECT r.project_id,r.id AS receipt_id,r.status,a.invoice,a.amount FROM customer_receipt_register r
 CROSS JOIN LATERAL jsonb_to_recordset(r.allocations) a(invoice uuid,amount numeric);
CREATE VIEW customer_invoice_balances AS
 SELECT i.project_id,i.id,i.customer_id,i.reference,i.revision,i.due_on,i.currency,i.gross,i.status,i.document_id,i.document_revision,
   coalesce(s.pending,0.00) AS pending,coalesce(s.cleared,0.00) AS cleared,
   i.gross-coalesce(s.cleared,0.00) AS outstanding,
   i.gross-coalesce(s.cleared,0.00)-coalesce(s.pending,0.00) AS available
 FROM customer_invoice_register i LEFT JOIN LATERAL (SELECT sum(a.amount) FILTER(WHERE a.status='recorded') AS pending,
   sum(a.amount) FILTER(WHERE a.status IN ('cleared','void_requested')) AS cleared
   FROM customer_receipt_allocations a WHERE a.project_id=i.project_id AND a.invoice=i.id) s ON true
 WHERE i.status IN ('posted','reversal_requested');

CREATE FUNCTION check_customer_receipt() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE prior customer_receipt_register%ROWTYPE; line record; balance customer_invoice_balances%ROWTYPE;
        total numeric:=0; seen uuid[]:='{}'; today date:=((now() AT TIME ZONE 'UTC')+interval '14 hours')::date;
BEGIN
 PERFORM 1 FROM members WHERE project_id=NEW.project_id AND user_id=NEW.actor AND role='manager' AND revoked_at IS NULL FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Project manager required' USING ERRCODE='P0403'; END IF;
 -- Share the invoice posting/reversal lock so allocation and invoice cancellation serialize together.
 PERFORM pg_advisory_xact_lock(hashtextextended(NEW.project_id::text,79));
 IF TG_TABLE_NAME='customer_receipts' THEN
   IF NEW.received_on>today THEN RAISE EXCEPTION 'Receipt date is in the future' USING ERRCODE='23514'; END IF;
   IF EXISTS(SELECT 1 FROM customer_receipt_register r WHERE r.project_id=NEW.project_id AND
     upper(trim(r.reference))=upper(trim(NEW.reference)) AND r.status NOT IN ('returned','voided'))
     THEN RAISE EXCEPTION 'An active receipt already uses this bank reference' USING ERRCODE='P0409'; END IF;
   PERFORM check_customer_invoice_evidence(NEW.project_id,NEW.document_id,NEW.document_revision);
   FOR line IN SELECT * FROM jsonb_to_recordset(NEW.allocations) a(invoice uuid,amount numeric) LOOP
     IF line.invoice IS NULL OR line.invoice=ANY(seen) OR line.amount IS NULL OR line.amount<=0 OR line.amount<>round(line.amount,2) THEN
       RAISE EXCEPTION 'Use each invoice once with a positive allocation in cents' USING ERRCODE='23514'; END IF;
     SELECT * INTO balance FROM customer_invoice_balances WHERE project_id=NEW.project_id AND id=line.invoice;
     IF NOT FOUND OR balance.status<>'posted' OR balance.customer_id<>NEW.customer_id OR balance.currency<>NEW.currency OR line.amount>balance.available THEN
       RAISE EXCEPTION 'Refresh posted invoices and available balances for this customer and currency' USING ERRCODE='P0409'; END IF;
     total:=total+line.amount; seen:=array_append(seen,line.invoice);
   END LOOP;
   IF total<>NEW.amount THEN RAISE EXCEPTION 'Allocations must equal the bank receipt' USING ERRCODE='23514'; END IF;
 ELSE
   SELECT * INTO prior FROM customer_receipt_register WHERE project_id=NEW.project_id AND id=NEW.receipt_id;
   IF NOT FOUND OR NEW.version<>prior.version+1 THEN RAISE EXCEPTION 'Refresh the receipt before review' USING ERRCODE='P0409'; END IF;
   IF prior.status='recorded' AND NEW.action IN ('clear','return') THEN
     IF NEW.actor=prior.actor THEN RAISE EXCEPTION 'Independent reviewer required' USING ERRCODE='P0403'; END IF;
     IF NEW.action='clear' THEN
       IF NEW.settled_on<prior.received_on OR NEW.settled_on>today THEN RAISE EXCEPTION 'Invalid bank settlement date' USING ERRCODE='23514'; END IF;
       PERFORM check_customer_invoice_evidence(NEW.project_id,prior.document_id,prior.document_revision);
     END IF;
   ELSIF prior.status='void_requested' AND NEW.action IN ('void','decline_void') THEN
     IF NEW.actor=prior.last_actor THEN RAISE EXCEPTION 'Independent reviewer required' USING ERRCODE='P0403'; END IF;
   ELSIF prior.status<>'cleared' OR NEW.action<>'request_void' THEN
     RAISE EXCEPTION 'Receipt decision unavailable' USING ERRCODE='P0409';
   END IF;
 END IF;
 RETURN NEW;
END $$;
CREATE FUNCTION guard_allocated_invoice() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 PERFORM pg_advisory_xact_lock(hashtextextended(NEW.project_id::text,79));
 IF EXISTS(SELECT 1 FROM customer_receipt_allocations WHERE project_id=NEW.project_id AND invoice=NEW.invoice_id
   AND status IN ('recorded','cleared','void_requested')) THEN
   RAISE EXCEPTION 'Resolve the allocated receipts before reversing this invoice' USING ERRCODE='P0409'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER zz_guard_allocated_invoice BEFORE INSERT ON customer_invoice_events FOR EACH ROW
 WHEN (NEW.action IN ('request_reversal','reverse')) EXECUTE FUNCTION guard_allocated_invoice();
CREATE TRIGGER receipt_check BEFORE INSERT ON customer_receipts FOR EACH ROW EXECUTE FUNCTION check_customer_receipt();
CREATE TRIGGER receipt_review_check BEFORE INSERT ON customer_receipt_events FOR EACH ROW EXECUTE FUNCTION check_customer_receipt();
CREATE TRIGGER immutable_customer_receipts BEFORE UPDATE OR DELETE ON customer_receipts FOR EACH ROW EXECUTE FUNCTION deny_change();
CREATE TRIGGER immutable_customer_receipt_events BEFORE UPDATE OR DELETE ON customer_receipt_events FOR EACH ROW EXECUTE FUNCTION deny_change();
