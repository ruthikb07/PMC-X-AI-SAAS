CREATE TABLE supplier_invoices (
 id uuid PRIMARY KEY, project_id uuid NOT NULL, order_id uuid NOT NULL, supplier_id uuid NOT NULL,
 reference text NOT NULL CHECK(length(trim(reference)) BETWEEN 1 AND 140), revision integer NOT NULL CHECK(revision>0),
 issued_on date NOT NULL, currency text NOT NULL CHECK(currency IN ('AED','EUR','GBP','INR','USD')),
 tax numeric(15,2) NOT NULL CHECK(tax>=0), freight numeric(15,2) NOT NULL CHECK(freight>=0),
 stated_total numeric(30,2) NOT NULL CHECK(stated_total>=0),
 document_id uuid NOT NULL, document_revision int NOT NULL,
 author text NOT NULL REFERENCES "user"(id), operation uuid NOT NULL, fingerprint text NOT NULL,
 recorded_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(project_id,id), UNIQUE(project_id,author,operation),
 FOREIGN KEY(project_id,order_id) REFERENCES purchase_orders(project_id,id),
 FOREIGN KEY(project_id,document_id) REFERENCES documents(project_id,id),
 FOREIGN KEY(document_id,document_revision) REFERENCES document_revisions(document_id,revision)
);
CREATE UNIQUE INDEX supplier_invoice_reference ON supplier_invoices(project_id,supplier_id,upper(trim(reference)),revision);
CREATE TABLE supplier_invoice_lines (
 project_id uuid NOT NULL, invoice_id uuid NOT NULL, material_id uuid NOT NULL,
 quantity numeric(15,3) NOT NULL CHECK(quantity>0), rate numeric(16,4) NOT NULL CHECK(rate>=0),
 amount numeric GENERATED ALWAYS AS (round(quantity*rate,2)) STORED,
 PRIMARY KEY(project_id,invoice_id,material_id),
 FOREIGN KEY(project_id,invoice_id) REFERENCES supplier_invoices(project_id,id) DEFERRABLE INITIALLY DEFERRED
);
CREATE TABLE supplier_invoice_allocations (
 project_id uuid NOT NULL,invoice_id uuid NOT NULL,material_id uuid NOT NULL,receipt_id uuid NOT NULL,batch text NOT NULL,
 quantity numeric(15,3) NOT NULL CHECK(quantity>0),
 PRIMARY KEY(project_id,invoice_id,material_id,receipt_id,batch),
 FOREIGN KEY(project_id,invoice_id,material_id) REFERENCES supplier_invoice_lines(project_id,invoice_id,material_id),
 FOREIGN KEY(project_id,receipt_id,material_id,batch) REFERENCES goods_receipt_lines(project_id,receipt_id,material_id,batch)
);
CREATE TABLE supplier_invoice_reviews (
 project_id uuid NOT NULL,invoice_id uuid PRIMARY KEY,decision text NOT NULL CHECK(decision IN ('matched','returned')),
 reason text NOT NULL CHECK(length(trim(reason)) BETWEEN 1 AND 1500), reviewer text NOT NULL REFERENCES "user"(id),
 reviewed_at timestamptz NOT NULL DEFAULT now(),FOREIGN KEY(project_id,invoice_id) REFERENCES supplier_invoices(project_id,id)
);
CREATE VIEW invoice_receipt_capacity AS
 SELECT h.project_id,h.order_id,h.number,h.reference,h.warehouse_code,l.material_id,l.receipt_id,l.batch,l.accepted,l.rejected,
 l.accepted-coalesce((SELECT sum(a.quantity) FROM supplier_invoice_allocations a JOIN supplier_invoice_reviews r ON r.invoice_id=a.invoice_id AND r.decision='matched'
 WHERE (a.receipt_id,a.material_id,a.batch)=(l.receipt_id,l.material_id,l.batch)),0) available
 FROM goods_receipts h JOIN goods_receipt_lines l ON l.receipt_id=h.id WHERE l.accepted>0;
CREATE VIEW invoice_line_comparison AS
 SELECT l.*,o.rate order_rate,l.rate-o.rate rate_difference,
 l.quantity-coalesce((SELECT sum(a.quantity) FROM supplier_invoice_allocations a WHERE a.invoice_id=i.id AND a.material_id=l.material_id),0) unallocated
 FROM supplier_invoice_lines l JOIN supplier_invoices i ON i.id=l.invoice_id JOIN purchase_orders p ON p.id=i.order_id
 JOIN supplier_offer_lines o ON o.offer_id=p.offer_id AND o.material_id=l.material_id;
CREATE VIEW invoice_comparison AS
 SELECT i.*,o.currency order_currency,v.goods+ i.tax+i.freight calculated_total,i.stated_total-(v.goods+i.tax+i.freight) total_difference,
 greatest(0,i.tax+charges.tax-o.tax) excess_tax,greatest(0,i.freight+charges.freight-o.freight) excess_freight,
 v.line_variance, EXISTS(SELECT 1 FROM supplier_invoice_allocations a JOIN invoice_receipt_capacity c USING(receipt_id,material_id,batch)
 WHERE a.invoice_id=i.id AND a.quantity>c.available+CASE WHEN EXISTS(SELECT 1 FROM supplier_invoice_reviews r WHERE r.invoice_id=i.id AND r.decision='matched') THEN a.quantity ELSE 0 END) receipt_shortage
 FROM supplier_invoices i JOIN purchase_orders p ON p.id=i.order_id JOIN supplier_offers o ON o.id=p.offer_id
 CROSS JOIN LATERAL (SELECT sum(amount) goods,bool_or(rate_difference<>0 OR unallocated<>0) line_variance FROM invoice_line_comparison WHERE invoice_id=i.id) v
 CROSS JOIN LATERAL (SELECT coalesce(sum(x.tax),0) tax,coalesce(sum(x.freight),0) freight FROM supplier_invoices x JOIN supplier_invoice_reviews r ON r.invoice_id=x.id AND r.decision='matched' WHERE x.order_id=i.order_id AND x.id<>i.id) charges;
CREATE FUNCTION check_supplier_invoice() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE previous supplier_invoices%ROWTYPE;
BEGIN
 IF TG_TABLE_NAME IN ('supplier_invoice_lines','supplier_invoice_allocations') THEN
  IF EXISTS(SELECT 1 FROM supplier_invoices WHERE id=NEW.invoice_id) THEN RAISE EXCEPTION 'Submitted invoice lines are sealed' USING ERRCODE='23514'; END IF;
  RETURN NEW;
 END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(NEW.project_id::text,27));
 IF TG_TABLE_NAME='supplier_invoices' THEN
  SELECT * INTO previous FROM supplier_invoices WHERE project_id=NEW.project_id AND supplier_id=NEW.supplier_id AND upper(trim(reference))=upper(trim(NEW.reference)) ORDER BY revision DESC LIMIT 1;
  IF NEW.revision<>coalesce(previous.revision,0)+1 OR (previous.id IS NOT NULL AND (previous.order_id<>NEW.order_id OR NOT EXISTS(SELECT 1 FROM supplier_invoice_reviews WHERE invoice_id=previous.id AND decision='returned'))) THEN
   RAISE EXCEPTION 'Invoice reference has already been submitted or revised' USING ERRCODE='23505'; END IF;
  IF NOT EXISTS(SELECT 1 FROM purchase_delivery_lines WHERE project_id=NEW.project_id AND order_id=NEW.order_id AND supplier_id=NEW.supplier_id)
   OR NEW.issued_on>(now() AT TIME ZONE 'UTC')::date
   OR NOT EXISTS(SELECT 1 FROM documents WHERE project_id=NEW.project_id AND id=NEW.document_id AND audience='procurement')
   OR NOT EXISTS(SELECT 1 FROM supplier_invoice_lines WHERE invoice_id=NEW.id AND project_id=NEW.project_id)
   OR EXISTS(SELECT 1 FROM supplier_invoice_lines l WHERE l.invoice_id=NEW.id AND NOT EXISTS(SELECT 1 FROM purchase_delivery_lines q WHERE q.order_id=NEW.order_id AND q.material_id=l.material_id))
   OR EXISTS(SELECT 1 FROM supplier_invoice_allocations a WHERE a.invoice_id=NEW.id AND NOT EXISTS(SELECT 1 FROM invoice_receipt_capacity c WHERE c.order_id=NEW.order_id AND c.receipt_id=a.receipt_id AND c.material_id=a.material_id AND c.batch=a.batch))
   THEN RAISE EXCEPTION 'Invalid order, evidence, lines or receipt' USING ERRCODE='23514'; END IF;
 ELSE
  IF NOT EXISTS(SELECT 1 FROM supplier_invoices WHERE project_id=NEW.project_id AND id=NEW.invoice_id AND author<>NEW.reviewer) THEN RAISE EXCEPTION 'Independent review required' USING ERRCODE='23514'; END IF;
  IF NEW.decision='matched' AND NOT EXISTS(SELECT 1 FROM invoice_comparison WHERE id=NEW.invoice_id AND currency=order_currency AND total_difference=0 AND excess_tax=0 AND excess_freight=0 AND NOT line_variance AND NOT receipt_shortage) THEN
   RAISE EXCEPTION 'Unresolved invoice discrepancies' USING ERRCODE='23514'; END IF;
 END IF;
 RETURN NEW;
END $$;
DO $$ DECLARE t text; BEGIN
 FOREACH t IN ARRAY ARRAY['supplier_invoices','supplier_invoice_lines','supplier_invoice_allocations','supplier_invoice_reviews'] LOOP
  EXECUTE format('CREATE TRIGGER validate_invoice BEFORE INSERT ON %I FOR EACH ROW EXECUTE FUNCTION check_supplier_invoice()',t);
  EXECUTE format('CREATE TRIGGER immutable_invoice BEFORE UPDATE OR DELETE ON %I FOR EACH ROW EXECUTE FUNCTION deny_change()',t);
 END LOOP;
END $$;
CREATE INDEX supplier_invoice_order_idx ON supplier_invoices(order_id);
CREATE INDEX invoice_receipt_lookup ON supplier_invoice_allocations(receipt_id,material_id,batch);
