CREATE TABLE retention_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), project_id uuid NOT NULL, bill_id uuid NOT NULL,
  restores uuid, amount numeric(32,2) NOT NULL CHECK(amount>0),
  document_id uuid NOT NULL, revision integer NOT NULL,
  reason text NOT NULL CHECK(length(trim(reason)) BETWEEN 1 AND 1000),
  requester text NOT NULL REFERENCES "user"(id), operation uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(project_id,requester,operation), UNIQUE(project_id,bill_id,id), UNIQUE(project_id,id,requester),
  FOREIGN KEY(project_id,bill_id) REFERENCES contractor_bills(project_id,id),
  FOREIGN KEY(project_id,bill_id,restores) REFERENCES retention_requests(project_id,bill_id,id),
  FOREIGN KEY(project_id,document_id) REFERENCES documents(project_id,id),
  FOREIGN KEY(document_id,revision) REFERENCES document_revisions(document_id,revision),
  CHECK(restores IS DISTINCT FROM id)
);
CREATE TABLE retention_reviews (
  request_id uuid PRIMARY KEY, project_id uuid NOT NULL, requester text NOT NULL,
  reviewer text NOT NULL REFERENCES "user"(id), decision text NOT NULL CHECK(decision IN ('approved','declined')),
  reason text NOT NULL CHECK(length(trim(reason)) BETWEEN 1 AND 1000), reviewed_at timestamptz NOT NULL DEFAULT now(),
  CHECK(reviewer<>requester), FOREIGN KEY(project_id,request_id,requester) REFERENCES retention_requests(project_id,id,requester)
);
CREATE INDEX retention_by_bill ON retention_requests(project_id,bill_id);
CREATE VIEW approved_retention_movements AS
  SELECT r.*, CASE WHEN r.restores IS NULL THEN r.amount ELSE -r.amount END released
  FROM retention_requests r JOIN retention_reviews v ON v.request_id=r.id WHERE v.decision='approved';
CREATE TRIGGER protect_retention_requests BEFORE UPDATE OR DELETE ON retention_requests FOR EACH ROW EXECUTE FUNCTION deny_change();
CREATE TRIGGER protect_retention_reviews BEFORE UPDATE OR DELETE ON retention_reviews FOR EACH ROW EXECUTE FUNCTION deny_change();
