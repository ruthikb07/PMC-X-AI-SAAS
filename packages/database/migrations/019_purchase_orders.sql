CREATE TABLE purchase_approval_limits (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), project_id uuid NOT NULL REFERENCES projects(id),
  currency text NOT NULL CHECK(currency IN ('AED','EUR','GBP','INR','USD')),
  revision int NOT NULL CHECK(revision>0), ceiling numeric(24,2) NOT NULL CHECK(ceiling>=0),
  actor text NOT NULL REFERENCES "user"(id), reason text NOT NULL CHECK(length(trim(reason))>0),
  operation uuid NOT NULL, fingerprint text NOT NULL, recorded_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(project_id,actor,operation), UNIQUE(project_id,currency,revision), UNIQUE(project_id,id)
);
CREATE TABLE purchase_orders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), project_id uuid NOT NULL REFERENCES projects(id),
  number int NOT NULL CHECK(number>0), offer_id uuid NOT NULL, delivery_on date NOT NULL,
  destination text NOT NULL CHECK(length(trim(destination))>0), basis text NOT NULL CHECK(length(trim(basis))>0),
  author text NOT NULL REFERENCES "user"(id), operation uuid NOT NULL,fingerprint text NOT NULL,
  submitted_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(project_id,id), UNIQUE(project_id,id,author), UNIQUE(project_id,number), UNIQUE(project_id,author,operation),
  FOREIGN KEY(project_id,offer_id) REFERENCES supplier_offers(project_id,id)
);
CREATE TABLE purchase_order_decisions (
  project_id uuid NOT NULL, order_id uuid PRIMARY KEY, author text NOT NULL, reviewer text NOT NULL REFERENCES "user"(id),
  decision text NOT NULL CHECK(decision IN ('issued','returned')), reason text NOT NULL CHECK(length(trim(reason))>0),
  limit_id uuid, reviewed_at timestamptz NOT NULL DEFAULT now(), CHECK(author<>reviewer),
  CHECK((decision='issued')=(limit_id IS NOT NULL)),
  FOREIGN KEY(project_id,order_id,author) REFERENCES purchase_orders(project_id,id,author),
  FOREIGN KEY(project_id,limit_id) REFERENCES purchase_approval_limits(project_id,id)
);
CREATE TRIGGER immutable_purchase_limits BEFORE UPDATE OR DELETE ON purchase_approval_limits FOR EACH ROW EXECUTE FUNCTION deny_change();
CREATE TRIGGER immutable_purchase_orders BEFORE UPDATE OR DELETE ON purchase_orders FOR EACH ROW EXECUTE FUNCTION deny_change();
CREATE TRIGGER immutable_purchase_decisions BEFORE UPDATE OR DELETE ON purchase_order_decisions FOR EACH ROW EXECUTE FUNCTION deny_change();

CREATE VIEW purchase_offer_terms AS
SELECT o.project_id,o.id offer,o.enquiry_id,e.number rfq_number,e.requisition_id,o.supplier_id,s.code supplier_code,
       sr.name supplier,sr.contact_email,o.reference,o.revision,o.currency,o.valid_until,o.terms,o.document_id,o.document_revision,
       o.freight,o.tax,sum(l.amount) goods,sum(l.amount)+o.freight+o.tax total,
       k.name package,mr.required_by, mr.number demand_number,
       jsonb_agg(jsonb_build_object('material',m.id,'code',m.code,'name',r.name,'specification',r.specification,
       'revision',r.revision,'unit',m.unit,'quantity',l.quantity::text,'rate',l.rate::text,'amount',l.amount::text) ORDER BY m.code) lines
FROM supplier_offers o JOIN quotation_requests e ON e.id=o.enquiry_id
JOIN quotation_recipients c ON (c.project_id,c.enquiry_id,c.supplier_id)=(o.project_id,o.enquiry_id,o.supplier_id)
JOIN suppliers s ON s.id=c.supplier_id JOIN supplier_revisions sr ON (sr.project_id,sr.supplier_id,sr.revision)=(c.project_id,c.supplier_id,c.supplier_revision)
JOIN material_requisitions mr ON mr.id=e.requisition_id JOIN packages k ON k.id=mr.package_id
JOIN supplier_offer_lines l ON l.offer_id=o.id JOIN materials m ON m.id=l.material_id
JOIN requisition_lines q ON (q.requisition_id,q.material_id)=(e.requisition_id,l.material_id)
JOIN material_revisions r ON (r.project_id,r.material_id,r.revision)=(q.project_id,q.material_id,q.material_revision)
GROUP BY o.id,e.id,s.id,sr.name,sr.contact_email,k.name,mr.id;

CREATE VIEW issued_purchase_quantities AS
SELECT p.project_id,e.requisition_id,l.material_id,sum(l.quantity) quantity
FROM purchase_orders p JOIN purchase_order_decisions d ON d.order_id=p.id AND d.decision='issued'
JOIN supplier_offers o ON o.id=p.offer_id JOIN quotation_requests e ON e.id=o.enquiry_id
JOIN supplier_offer_lines l ON l.offer_id=o.id GROUP BY p.project_id,e.requisition_id,l.material_id;

CREATE VIEW eligible_purchase_offers AS
SELECT t.* FROM purchase_offer_terms t JOIN quotation_recipients c ON (c.project_id,c.enquiry_id,c.supplier_id)=(t.project_id,t.enquiry_id,t.supplier_id)
WHERE t.valid_until >= (now() AT TIME ZONE 'UTC')::date
AND NOT EXISTS(SELECT 1 FROM supplier_offers n WHERE (n.enquiry_id,n.supplier_id)=(t.enquiry_id,t.supplier_id) AND n.revision>t.revision)
AND EXISTS(SELECT 1 FROM supplier_revisions r WHERE (r.project_id,r.supplier_id,r.revision)=(t.project_id,t.supplier_id,c.supplier_revision) AND r.active)
AND NOT EXISTS(SELECT 1 FROM supplier_revisions r WHERE r.supplier_id=t.supplier_id AND r.revision>c.supplier_revision)
AND NOT EXISTS(SELECT 1 FROM document_revisions r WHERE r.document_id=t.document_id AND r.revision>t.document_revision)
AND NOT EXISTS(SELECT 1 FROM purchase_orders p JOIN purchase_order_decisions d ON d.order_id=p.id AND d.decision='issued' WHERE p.offer_id=t.offer)
AND NOT EXISTS(SELECT 1 FROM supplier_offer_lines l JOIN requisition_lines q ON q.material_id=l.material_id AND q.requisition_id=t.requisition_id
  JOIN current_project_materials m ON m.id=l.material_id LEFT JOIN issued_purchase_quantities used ON (used.requisition_id,used.material_id)=(q.requisition_id,q.material_id)
  WHERE l.offer_id=t.offer AND (NOT m.active OR m.revision<>q.material_revision OR l.quantity>q.quantity-coalesce(used.quantity,0)));
CREATE FUNCTION check_purchase_issue() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE order_currency text; order_total numeric; authority purchase_approval_limits%ROWTYPE;
BEGIN
  IF NEW.decision='issued' THEN
    PERFORM pg_advisory_xact_lock(hashtextextended(NEW.project_id::text,19));
    SELECT t.currency,t.total INTO order_currency,order_total FROM eligible_purchase_offers t JOIN purchase_orders o ON o.offer_id=t.offer
      WHERE o.project_id=NEW.project_id AND o.id=NEW.order_id AND o.delivery_on >= (now() AT TIME ZONE 'UTC')::date;
    IF order_currency IS NULL THEN RAISE EXCEPTION 'Order terms are no longer available' USING ERRCODE='23514'; END IF;
    SELECT * INTO authority FROM purchase_approval_limits WHERE project_id=NEW.project_id AND currency=order_currency ORDER BY revision DESC LIMIT 1;
    IF authority.id IS DISTINCT FROM NEW.limit_id OR authority.ceiling<=0 OR authority.ceiling<order_total THEN
      RAISE EXCEPTION 'Current purchasing authority does not cover the order' USING ERRCODE='23514';
    END IF;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER verify_purchase_issue BEFORE INSERT ON purchase_order_decisions FOR EACH ROW EXECUTE FUNCTION check_purchase_issue();
