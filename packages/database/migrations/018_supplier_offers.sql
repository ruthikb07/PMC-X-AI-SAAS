ALTER TABLE documents ADD COLUMN audience text NOT NULL DEFAULT 'project' CHECK(audience IN ('project','procurement'));
ALTER TABLE documents DROP CONSTRAINT documents_project_id_name_key;
ALTER TABLE documents ADD UNIQUE(project_id,name,audience);
CREATE TRIGGER immutable_document_audience BEFORE UPDATE OF audience ON documents FOR EACH ROW WHEN (OLD.audience IS DISTINCT FROM NEW.audience) EXECUTE FUNCTION deny_change();

CREATE TABLE supplier_offers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), project_id uuid NOT NULL,
  enquiry_id uuid NOT NULL, supplier_id uuid NOT NULL, revision int NOT NULL CHECK(revision>0),
  reference text NOT NULL CHECK(length(trim(reference)) BETWEEN 1 AND 140),
  currency text NOT NULL CHECK(currency IN ('AED','EUR','GBP','INR','USD')),
  received_on date NOT NULL, valid_until date NOT NULL CHECK(valid_until>=received_on),
  freight numeric(15,2) NOT NULL CHECK(freight>=0), tax numeric(15,2) NOT NULL CHECK(tax>=0),
  terms text NOT NULL CHECK(length(trim(terms)) BETWEEN 1 AND 3000),
  document_id uuid NOT NULL, document_revision int NOT NULL,
  actor text NOT NULL REFERENCES "user"(id), recorded_at timestamptz NOT NULL DEFAULT now(),
  operation uuid NOT NULL, fingerprint text NOT NULL,
  UNIQUE(project_id,id), UNIQUE(project_id,actor,operation), UNIQUE(project_id,enquiry_id,supplier_id,revision),
  FOREIGN KEY(project_id,enquiry_id,supplier_id) REFERENCES quotation_recipients(project_id,enquiry_id,supplier_id),
  FOREIGN KEY(project_id,document_id) REFERENCES documents(project_id,id),
  FOREIGN KEY(document_id,document_revision) REFERENCES document_revisions(document_id,revision)
);
CREATE TABLE supplier_offer_lines (
  project_id uuid NOT NULL, offer_id uuid NOT NULL, material_id uuid NOT NULL,
  quantity numeric(15,3) NOT NULL CHECK(quantity>0), rate numeric(16,4) NOT NULL CHECK(rate>=0),
  amount numeric GENERATED ALWAYS AS (round(quantity*rate,2)) STORED,
  PRIMARY KEY(project_id,offer_id,material_id),
  FOREIGN KEY(project_id,offer_id) REFERENCES supplier_offers(project_id,id) DEFERRABLE INITIALLY DEFERRED,
  FOREIGN KEY(project_id,material_id) REFERENCES materials(project_id,id)
);
CREATE FUNCTION seal_supplier_offer() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_TABLE_NAME='supplier_offer_lines' THEN
    IF EXISTS(SELECT 1 FROM supplier_offers WHERE id=NEW.offer_id) THEN
      RAISE EXCEPTION 'Recorded offer lines are immutable' USING ERRCODE='23514';
    END IF;
  ELSE
    IF NOT EXISTS(SELECT 1 FROM documents WHERE project_id=NEW.project_id AND id=NEW.document_id AND audience='procurement')
    OR NOT EXISTS(SELECT 1 FROM supplier_offer_lines WHERE project_id=NEW.project_id AND offer_id=NEW.id)
    OR EXISTS(SELECT 1 FROM supplier_offer_lines l
      LEFT JOIN quotation_requests e ON e.project_id=l.project_id AND e.id=NEW.enquiry_id
      LEFT JOIN requisition_lines q ON (q.project_id,q.requisition_id,q.material_id)=(l.project_id,e.requisition_id,l.material_id)
      WHERE l.offer_id=NEW.id AND (q.material_id IS NULL OR l.quantity>q.quantity)) THEN
      RAISE EXCEPTION 'An offer must price issued quantities within demand' USING ERRCODE='23514';
    END IF;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER validate_offer BEFORE INSERT ON supplier_offers FOR EACH ROW EXECUTE FUNCTION seal_supplier_offer();
CREATE TRIGGER seal_offer_lines BEFORE INSERT ON supplier_offer_lines FOR EACH ROW EXECUTE FUNCTION seal_supplier_offer();
CREATE TRIGGER immutable_offer BEFORE UPDATE OR DELETE ON supplier_offers FOR EACH ROW EXECUTE FUNCTION deny_change();
CREATE TRIGGER immutable_offer_lines BEFORE UPDATE OR DELETE ON supplier_offer_lines FOR EACH ROW EXECUTE FUNCTION deny_change();
