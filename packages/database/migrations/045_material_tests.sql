CREATE VIEW material_sample_sources AS
SELECT l.project_id,l.receipt_id,l.material_id,l.batch, h.reference delivery_reference,h.delivery_on,
       d.code,d.name,d.revision,d.specification,d.number order_number,d.supplier
FROM goods_receipt_lines l JOIN goods_receipts h ON (h.project_id,h.id)=(l.project_id,l.receipt_id)
JOIN purchase_delivery_lines d ON (d.project_id,d.order_id,d.material_id)=(h.project_id,h.order_id,l.material_id);

CREATE TABLE material_samples (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), project_id uuid NOT NULL,
 receipt_id uuid NOT NULL, material_id uuid NOT NULL, batch text NOT NULL, material_revision int NOT NULL,
 reference text NOT NULL CHECK(length(trim(reference)) BETWEEN 1 AND 100), sampled_on date NOT NULL,
 method text NOT NULL, unit text NOT NULL, criteria_source text NOT NULL,
 lower_bound numeric(20,6), upper_bound numeric(20,6),
 actor text NOT NULL REFERENCES "user"(id), operation uuid NOT NULL, fingerprint text NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(), UNIQUE(project_id,id), UNIQUE(project_id,actor,operation),
 FOREIGN KEY(project_id,receipt_id,material_id,batch) REFERENCES goods_receipt_lines(project_id,receipt_id,material_id,batch),
 FOREIGN KEY(project_id,material_id,material_revision) REFERENCES material_revisions(project_id,material_id,revision),
 CHECK(lower_bound IS NOT NULL OR upper_bound IS NOT NULL), CHECK(lower_bound<=upper_bound),
 CHECK(length(trim(method)) BETWEEN 1 AND 240 AND length(trim(unit)) BETWEEN 1 AND 40 AND length(trim(criteria_source)) BETWEEN 1 AND 500)
);
CREATE UNIQUE INDEX material_sample_reference ON material_samples(project_id,upper(trim(reference)));

CREATE TABLE material_lab_results (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), project_id uuid NOT NULL, sample_id uuid NOT NULL,
 revision int NOT NULL CHECK(revision>0), measured numeric(20,6) NOT NULL, tested_on date NOT NULL,
 laboratory text NOT NULL CHECK(length(trim(laboratory)) BETWEEN 1 AND 160),
 document_id uuid NOT NULL, document_revision int NOT NULL,
 actor text NOT NULL REFERENCES "user"(id), operation uuid NOT NULL, fingerprint text NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(), UNIQUE(project_id,id), UNIQUE(project_id,sample_id,revision), UNIQUE(project_id,actor,operation),
 FOREIGN KEY(project_id,sample_id) REFERENCES material_samples(project_id,id),
 FOREIGN KEY(project_id,document_id) REFERENCES documents(project_id,id),
 FOREIGN KEY(document_id,document_revision) REFERENCES document_revisions(document_id,revision)
);
CREATE TABLE material_lab_reviews (
 project_id uuid NOT NULL, result_id uuid PRIMARY KEY, actor text NOT NULL REFERENCES "user"(id),
 decision text NOT NULL CHECK(decision IN ('recorded','returned')), reason text NOT NULL CHECK(length(trim(reason)) BETWEEN 1 AND 1000),
 reviewed_at timestamptz NOT NULL DEFAULT now(), FOREIGN KEY(project_id,result_id) REFERENCES material_lab_results(project_id,id)
);

CREATE FUNCTION validate_material_sample() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM material_sample_sources s WHERE (s.project_id,s.receipt_id,s.material_id,s.batch,s.revision)=
 (NEW.project_id,NEW.receipt_id,NEW.material_id,NEW.batch,NEW.material_revision) AND NEW.sampled_on BETWEEN s.delivery_on AND (now() AT TIME ZONE 'UTC')::date)
 THEN RAISE EXCEPTION 'Sample must use the delivered specification and a valid sample date' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
CREATE FUNCTION validate_lab_result() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM material_samples s WHERE (s.project_id,s.id)=(NEW.project_id,NEW.sample_id)
 AND NEW.tested_on BETWEEN s.sampled_on AND (now() AT TIME ZONE 'UTC')::date)
 OR NOT EXISTS(SELECT 1 FROM documents d WHERE (d.project_id,d.id)=(NEW.project_id,NEW.document_id) AND d.audience='project')
 OR (NEW.revision>1 AND NOT EXISTS(SELECT 1 FROM material_lab_results prior JOIN material_lab_reviews v ON v.result_id=prior.id
 WHERE (prior.project_id,prior.sample_id,prior.revision)=(NEW.project_id,NEW.sample_id,NEW.revision-1) AND v.decision='returned'))
 THEN RAISE EXCEPTION 'Invalid sample date, report evidence or predecessor' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
CREATE FUNCTION validate_lab_review() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM material_lab_results r JOIN members m ON m.project_id=r.project_id
 WHERE r.project_id=NEW.project_id AND r.id=NEW.result_id AND r.actor<>NEW.actor AND m.user_id=NEW.actor AND m.role='manager' AND m.revoked_at IS NULL)
 THEN RAISE EXCEPTION 'An independent project manager must review a laboratory result' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER check_material_sample BEFORE INSERT ON material_samples FOR EACH ROW EXECUTE FUNCTION validate_material_sample();
CREATE TRIGGER check_lab_result BEFORE INSERT ON material_lab_results FOR EACH ROW EXECUTE FUNCTION validate_lab_result();
CREATE TRIGGER check_lab_review BEFORE INSERT ON material_lab_reviews FOR EACH ROW EXECUTE FUNCTION validate_lab_review();
CREATE TRIGGER immutable_material_samples BEFORE UPDATE OR DELETE ON material_samples FOR EACH ROW EXECUTE FUNCTION deny_change();
CREATE TRIGGER immutable_lab_results BEFORE UPDATE OR DELETE ON material_lab_results FOR EACH ROW EXECUTE FUNCTION deny_change();
CREATE TRIGGER immutable_lab_reviews BEFORE UPDATE OR DELETE ON material_lab_reviews FOR EACH ROW EXECUTE FUNCTION deny_change();
CREATE VIEW material_lab_findings AS
SELECT r.*, CASE WHEN r.measured<s.lower_bound OR r.measured>s.upper_bound THEN 'outside' ELSE 'within' END finding
FROM material_lab_results r JOIN material_samples s ON (s.project_id,s.id)=(r.project_id,r.sample_id);
