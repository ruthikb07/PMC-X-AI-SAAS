CREATE TABLE budget_review_limits (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),project_id uuid NOT NULL,
 reviewer text NOT NULL,currency text NOT NULL CHECK(currency IN ('INR','AED','USD','GBP','EUR')),
 revision integer NOT NULL CHECK(revision>0),ceiling numeric(32,2) NOT NULL CHECK(ceiling>=0),
 reason text NOT NULL CHECK(length(trim(reason)) BETWEEN 1 AND 800),
 actor text NOT NULL,operation uuid NOT NULL,fingerprint text NOT NULL,recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 UNIQUE(project_id,id),UNIQUE(project_id,actor,operation),UNIQUE(project_id,reviewer,currency,revision),
 FOREIGN KEY(project_id,actor) REFERENCES members,FOREIGN KEY(project_id,reviewer) REFERENCES members
);
CREATE TABLE project_budget_proposals (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),project_id uuid NOT NULL,
 revision integer NOT NULL CHECK(revision>0),currency text NOT NULL CHECK(currency IN ('INR','AED','USD','GBP','EUR')),
 basis text NOT NULL CHECK(length(trim(basis)) BETWEEN 1 AND 1600),
 lines jsonb NOT NULL CHECK(jsonb_typeof(lines)='array' AND jsonb_array_length(lines) BETWEEN 1 AND 500),
 total numeric(32,2) NOT NULL CHECK(total>=0),actor text NOT NULL,operation uuid NOT NULL,fingerprint text NOT NULL,
 recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 UNIQUE(project_id,id),UNIQUE(project_id,revision),UNIQUE(project_id,actor,operation),FOREIGN KEY(project_id,actor) REFERENCES members
);
CREATE TABLE project_budget_reviews (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),project_id uuid NOT NULL,proposal_id uuid NOT NULL UNIQUE,
 decision text NOT NULL CHECK(decision IN ('approved','returned')),reason text NOT NULL CHECK(length(trim(reason)) BETWEEN 1 AND 800),
 limit_id uuid,actor text NOT NULL,operation uuid NOT NULL,fingerprint text NOT NULL,recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 UNIQUE(project_id,actor,operation),FOREIGN KEY(project_id,actor) REFERENCES members,
 FOREIGN KEY(project_id,proposal_id) REFERENCES project_budget_proposals(project_id,id),
 FOREIGN KEY(project_id,limit_id) REFERENCES budget_review_limits(project_id,id)
);
CREATE FUNCTION validate_project_budget_write() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE prior project_budget_proposals%ROWTYPE; authority budget_review_limits%ROWTYPE; approved project_budget_proposals%ROWTYPE;
DECLARE last_revision integer;
BEGIN
 PERFORM pg_advisory_xact_lock(hashtextextended(NEW.project_id::text,720));
 PERFORM 1 FROM members WHERE project_id=NEW.project_id AND user_id=NEW.actor AND role='manager' AND revoked_at IS NULL FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Project manager required' USING ERRCODE='P0403'; END IF;
 IF TG_TABLE_NAME='budget_review_limits' THEN
   IF NOT EXISTS(SELECT 1 FROM projects p JOIN companies c ON c.id=p.company_id WHERE p.id=NEW.project_id AND c.owner_id=NEW.actor)
   THEN RAISE EXCEPTION 'Company owner required for budget authority' USING ERRCODE='P0403'; END IF;
   PERFORM 1 FROM members WHERE project_id=NEW.project_id AND user_id=NEW.reviewer AND role='manager' AND revoked_at IS NULL FOR SHARE;
   IF NOT FOUND THEN RAISE EXCEPTION 'Select a current project manager' USING ERRCODE='23514'; END IF;
   SELECT max(revision) INTO last_revision FROM budget_review_limits WHERE project_id=NEW.project_id AND reviewer=NEW.reviewer AND currency=NEW.currency;
   IF NEW.revision<>coalesce(last_revision,0)+1 THEN RAISE EXCEPTION 'Refresh the current budget limit' USING ERRCODE='P0409'; END IF;
 ELSIF TG_TABLE_NAME='project_budget_proposals' THEN
   SELECT * INTO prior FROM project_budget_proposals WHERE project_id=NEW.project_id ORDER BY revision DESC LIMIT 1;
   IF NEW.revision<>coalesce(prior.revision,0)+1 OR (prior.id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM project_budget_reviews WHERE proposal_id=prior.id))
   THEN RAISE EXCEPTION 'Refresh or review the outstanding budget first' USING ERRCODE='P0409'; END IF;
   SELECT p.* INTO approved FROM project_budget_proposals p JOIN project_budget_reviews r ON r.proposal_id=p.id
     WHERE p.project_id=NEW.project_id AND r.decision='approved' ORDER BY p.revision DESC LIMIT 1;
   IF approved.currency IS NOT NULL AND NEW.currency<>approved.currency THEN RAISE EXCEPTION 'Keep the approved budget currency' USING ERRCODE='P0409'; END IF;
   PERFORM pg_advisory_xact_lock(hashtextextended(NEW.project_id::text,71));
   IF EXISTS(SELECT 1 FROM jsonb_array_elements(NEW.lines) l WHERE
      jsonb_typeof(l) IS DISTINCT FROM 'object' OR jsonb_typeof(l->'amount') IS DISTINCT FROM 'string'
      OR (l->>'amount') !~ '^[0-9]{1,24}([.][0-9]{1,2})?$'
      OR jsonb_typeof(l->'revision') IS DISTINCT FROM 'number' OR (l->>'revision') !~ '^[1-9][0-9]{0,9}$'
      OR jsonb_typeof(l->'code') IS DISTINCT FROM 'string')
   THEN RAISE EXCEPTION 'Invalid budget line' USING ERRCODE='23514'; END IF;
   IF (SELECT count(DISTINCT l->>'code') FROM jsonb_array_elements(NEW.lines) l)<>jsonb_array_length(NEW.lines)
   THEN RAISE EXCEPTION 'Use a cost code once per budget' USING ERRCODE='23514'; END IF;
   IF EXISTS(SELECT 1 FROM jsonb_array_elements(NEW.lines) l WHERE
       NOT EXISTS(SELECT 1 FROM cost_code_revisions c WHERE c.project_id=NEW.project_id AND c.code=l->>'code'
         AND c.revision=(l->>'revision')::bigint AND c.active AND NOT EXISTS(SELECT 1 FROM cost_code_revisions newer
           WHERE (newer.project_id,newer.code)=(c.project_id,c.code) AND newer.revision>c.revision))
       AND NOT EXISTS(SELECT 1 FROM jsonb_array_elements(approved.lines) a WHERE a->>'code'=l->>'code' AND a->>'revision'=l->>'revision'
         AND (a->>'amount')::numeric=(l->>'amount')::numeric))
   THEN RAISE EXCEPTION 'Select the active cost-code revision or retain its approved allowance' USING ERRCODE='P0409'; END IF;
   SELECT sum((l->>'amount')::numeric) INTO NEW.total FROM jsonb_array_elements(NEW.lines) l;
 ELSE
   SELECT * INTO prior FROM project_budget_proposals WHERE id=NEW.proposal_id AND project_id=NEW.project_id;
   IF NOT FOUND THEN RAISE EXCEPTION 'Unknown budget proposal' USING ERRCODE='23503'; END IF;
   IF prior.actor=NEW.actor THEN RAISE EXCEPTION 'A different manager must review the budget' USING ERRCODE='P0403'; END IF;
   IF NEW.decision='approved' THEN
     SELECT * INTO authority FROM budget_review_limits WHERE project_id=NEW.project_id AND reviewer=NEW.actor AND currency=prior.currency ORDER BY revision DESC LIMIT 1;
     IF authority.id IS NULL OR authority.ceiling<=0 OR prior.total>authority.ceiling
     THEN RAISE EXCEPTION 'This budget exceeds your current approval authority' USING ERRCODE='P0403'; END IF;
     NEW.limit_id=authority.id;
   ELSE NEW.limit_id=NULL; END IF;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER validate_budget_limit BEFORE INSERT ON budget_review_limits FOR EACH ROW EXECUTE FUNCTION validate_project_budget_write();
CREATE TRIGGER validate_budget_proposal BEFORE INSERT ON project_budget_proposals FOR EACH ROW EXECUTE FUNCTION validate_project_budget_write();
CREATE TRIGGER validate_budget_review BEFORE INSERT ON project_budget_reviews FOR EACH ROW EXECUTE FUNCTION validate_project_budget_write();
CREATE TRIGGER immutable_budget_limits BEFORE UPDATE OR DELETE ON budget_review_limits FOR EACH ROW EXECUTE FUNCTION deny_change();
CREATE TRIGGER immutable_budget_proposals BEFORE UPDATE OR DELETE ON project_budget_proposals FOR EACH ROW EXECUTE FUNCTION deny_change();
CREATE TRIGGER immutable_budget_reviews BEFORE UPDATE OR DELETE ON project_budget_reviews FOR EACH ROW EXECUTE FUNCTION deny_change();
