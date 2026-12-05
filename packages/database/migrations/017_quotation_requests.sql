CREATE TABLE quotation_requests (
  id uuid PRIMARY KEY, project_id uuid NOT NULL REFERENCES projects(id),
  number integer NOT NULL CHECK(number > 0), requisition_id uuid NOT NULL,
  closing_date date NOT NULL, instructions text NOT NULL CHECK(length(trim(instructions)) BETWEEN 1 AND 3000),
  issuer text NOT NULL REFERENCES "user"(id), issued_at timestamptz NOT NULL DEFAULT now(),
  operation uuid NOT NULL, fingerprint text NOT NULL,
  UNIQUE(project_id,id), UNIQUE(project_id,number), UNIQUE(project_id,issuer,operation),
  FOREIGN KEY(project_id,requisition_id) REFERENCES material_requisitions(project_id,id)
);
CREATE TABLE quotation_recipients (
  project_id uuid NOT NULL, enquiry_id uuid NOT NULL, supplier_id uuid NOT NULL,
  supplier_revision integer NOT NULL,
  PRIMARY KEY(project_id,enquiry_id,supplier_id),
  FOREIGN KEY(project_id,enquiry_id) REFERENCES quotation_requests(project_id,id) DEFERRABLE INITIALLY DEFERRED,
  FOREIGN KEY(project_id,supplier_id,supplier_revision) REFERENCES supplier_revisions(project_id,supplier_id,revision)
);
CREATE FUNCTION seal_quotation_request() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_TABLE_NAME='quotation_recipients' THEN
    IF EXISTS(SELECT 1 FROM quotation_requests WHERE id=NEW.enquiry_id) THEN
      RAISE EXCEPTION 'Issued supplier list is sealed' USING ERRCODE='23514';
    END IF;
  ELSE
    IF NOT EXISTS(SELECT 1 FROM quotation_recipients WHERE project_id=NEW.project_id AND enquiry_id=NEW.id)
      OR NOT EXISTS(SELECT 1 FROM requisition_reviews WHERE project_id=NEW.project_id AND requisition_id=NEW.requisition_id AND decision='approved') THEN
      RAISE EXCEPTION 'An enquiry requires recipients and approved demand' USING ERRCODE='23514';
    END IF;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER seal_quotation_recipients BEFORE INSERT ON quotation_recipients FOR EACH ROW EXECUTE FUNCTION seal_quotation_request();
CREATE TRIGGER validate_quotation_request BEFORE INSERT ON quotation_requests FOR EACH ROW EXECUTE FUNCTION seal_quotation_request();
CREATE TRIGGER immutable_quotation_request BEFORE UPDATE OR DELETE ON quotation_requests FOR EACH ROW EXECUTE FUNCTION deny_change();
CREATE TRIGGER immutable_quotation_recipient BEFORE UPDATE OR DELETE ON quotation_recipients FOR EACH ROW EXECUTE FUNCTION deny_change();
