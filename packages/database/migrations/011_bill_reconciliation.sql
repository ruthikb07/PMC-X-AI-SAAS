ALTER TABLE contractor_bills ADD COLUMN history_token text;
CREATE TABLE contractor_bill_reversals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id uuid NOT NULL, bill_id uuid NOT NULL, reason text NOT NULL CHECK(length(trim(reason))>0),
  requester text NOT NULL REFERENCES "user"(id), operation uuid NOT NULL,
  requested_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(project_id,requester,operation), UNIQUE(project_id,bill_id,id,requester),
  FOREIGN KEY(project_id,bill_id) REFERENCES contractor_bill_reviews(project_id,bill_id)
);
CREATE TABLE contractor_reversal_reviews (
  project_id uuid NOT NULL, bill_id uuid NOT NULL, reversal_id uuid PRIMARY KEY,
  requester text NOT NULL, reviewer text NOT NULL REFERENCES "user"(id), CHECK(reviewer<>requester),
  decision text NOT NULL CHECK(decision IN ('reversed','declined')),
  reason text NOT NULL CHECK(length(trim(reason))>0), reviewed_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY(project_id,bill_id,reversal_id,requester) REFERENCES contractor_bill_reversals(project_id,bill_id,id,requester)
);
CREATE UNIQUE INDEX reverse_bill_once ON contractor_reversal_reviews(project_id,bill_id) WHERE decision='reversed';
CREATE INDEX reversal_by_bill ON contractor_bill_reversals(project_id,bill_id);
CREATE VIEW effective_contractor_bill_reviews AS
  SELECT v.* FROM contractor_bill_reviews v WHERE v.decision='accepted'
  AND NOT EXISTS(SELECT 1 FROM contractor_reversal_reviews rr WHERE rr.project_id=v.project_id AND rr.bill_id=v.bill_id AND rr.decision='reversed');
CREATE TRIGGER immutable_bill_reversals BEFORE UPDATE OR DELETE ON contractor_bill_reversals FOR EACH ROW EXECUTE FUNCTION deny_change();
CREATE TRIGGER immutable_reversal_reviews BEFORE UPDATE OR DELETE ON contractor_reversal_reviews FOR EACH ROW EXECUTE FUNCTION deny_change();
