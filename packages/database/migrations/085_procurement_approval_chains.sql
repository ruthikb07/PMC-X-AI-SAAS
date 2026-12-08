CREATE TABLE purchase_approval_policies (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id uuid NOT NULL REFERENCES projects(id),
  currency text NOT NULL CHECK (currency IN ('AED','EUR','GBP','INR','USD')),
  revision integer NOT NULL CHECK (revision > 0),
  single_step_ceiling numeric(24,2) NOT NULL CHECK (single_step_ceiling >= 0),
  escalated_ceiling numeric(24,2) NOT NULL CHECK (escalated_ceiling >= single_step_ceiling),
  require_two_step_always boolean NOT NULL DEFAULT false,
  step2_owner_only boolean NOT NULL DEFAULT false,
  actor text NOT NULL REFERENCES "user"(id),
  reason text NOT NULL CHECK (length(trim(reason)) BETWEEN 1 AND 1500),
  operation uuid NOT NULL,
  fingerprint text NOT NULL,
  recorded_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (project_id, currency, revision),
  UNIQUE (project_id, actor, operation),
  UNIQUE (project_id, id)
);

CREATE TABLE purchase_policy_limit_links (
  policy_id uuid PRIMARY KEY,
  project_id uuid NOT NULL,
  limit_id uuid NOT NULL UNIQUE,
  FOREIGN KEY (project_id, policy_id) REFERENCES purchase_approval_policies(project_id, id),
  FOREIGN KEY (project_id, limit_id) REFERENCES purchase_approval_limits(project_id, id)
);

ALTER TABLE purchase_orders
  ADD COLUMN IF NOT EXISTS revision integer NOT NULL DEFAULT 1 CHECK (revision > 0),
  ADD COLUMN IF NOT EXISTS replaces uuid UNIQUE;

ALTER TABLE purchase_orders
  DROP CONSTRAINT IF EXISTS purchase_orders_project_id_number_key;

ALTER TABLE purchase_orders
  ADD CONSTRAINT purchase_orders_project_id_number_revision_key UNIQUE (project_id, number, revision),
  ADD CONSTRAINT purchase_orders_replaces_fkey FOREIGN KEY (project_id, replaces) REFERENCES purchase_orders(project_id, id),
  ADD CONSTRAINT purchase_orders_revision_replaces_check CHECK ((replaces IS NULL) = (revision = 1));

CREATE TABLE purchase_order_approval_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id uuid NOT NULL,
  order_id uuid NOT NULL,
  event_type text NOT NULL CHECK (event_type IN ('step1_approved')),
  policy_id uuid,
  actor text NOT NULL REFERENCES "user"(id),
  reason text NOT NULL CHECK (length(trim(reason)) BETWEEN 1 AND 1500),
  operation uuid NOT NULL,
  fingerprint text NOT NULL,
  recorded_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (project_id, order_id, event_type),
  UNIQUE (project_id, actor, operation),
  FOREIGN KEY (project_id, order_id) REFERENCES purchase_orders(project_id, id),
  FOREIGN KEY (project_id, policy_id) REFERENCES purchase_approval_policies(project_id, id)
);

CREATE TABLE supplier_offer_awards (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id uuid NOT NULL,
  enquiry_id uuid NOT NULL,
  offer_id uuid NOT NULL,
  revision integer NOT NULL CHECK (revision > 0),
  actor text NOT NULL REFERENCES "user"(id),
  basis text NOT NULL CHECK (length(trim(basis)) BETWEEN 1 AND 1500),
  operation uuid NOT NULL,
  fingerprint text NOT NULL,
  recorded_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (project_id, enquiry_id, revision),
  UNIQUE (project_id, actor, operation),
  FOREIGN KEY (project_id, enquiry_id) REFERENCES quotation_requests(project_id, id),
  FOREIGN KEY (project_id, offer_id) REFERENCES supplier_offers(project_id, id)
);

CREATE FUNCTION validate_purchase_approval_event() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  po purchase_orders%ROWTYPE;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended(NEW.project_id::text, 19));
  PERFORM pg_advisory_xact_lock(hashtextextended(NEW.project_id::text, 85));
  SELECT * INTO STRICT po FROM purchase_orders WHERE project_id = NEW.project_id AND id = NEW.order_id;
  IF po.author = NEW.actor THEN
    RAISE EXCEPTION 'Order author cannot verify Step 1' USING ERRCODE = '23514';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM members WHERE project_id = NEW.project_id AND user_id = NEW.actor AND role = 'manager' AND revoked_at IS NULL
  ) THEN
    RAISE EXCEPTION 'Active project manager required for Step 1 verification' USING ERRCODE = '23514';
  END IF;
  IF EXISTS (
    SELECT 1 FROM purchase_order_decisions WHERE project_id = NEW.project_id AND order_id = NEW.order_id
  ) THEN
    RAISE EXCEPTION 'Order already has a final decision' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;

CREATE FUNCTION validate_supplier_offer_award() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM supplier_offers WHERE project_id = NEW.project_id AND id = NEW.offer_id AND enquiry_id = NEW.enquiry_id
  ) THEN
    RAISE EXCEPTION 'Offer does not belong to this enquiry' USING ERRCODE = '23514';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM members WHERE project_id = NEW.project_id AND user_id = NEW.actor AND role = 'manager' AND revoked_at IS NULL
  ) THEN
    RAISE EXCEPTION 'Active project manager required to recommend an award' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION check_purchase_issue() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  order_currency text;
  order_total numeric;
  authority purchase_approval_limits%ROWTYPE;
  policy purchase_approval_policies%ROWTYPE;
  step1 purchase_order_approval_events%ROWTYPE;
  project_owner text;
  need_two_step boolean := false;
BEGIN
  IF NEW.decision = 'issued' THEN
    PERFORM pg_advisory_xact_lock(hashtextextended(NEW.project_id::text, 19));
    PERFORM pg_advisory_xact_lock(hashtextextended(NEW.project_id::text, 85));
    SELECT t.currency, t.total INTO order_currency, order_total
    FROM eligible_purchase_offers t
    JOIN purchase_orders o ON o.offer_id = t.offer
    WHERE o.project_id = NEW.project_id
      AND o.id = NEW.order_id
      AND o.delivery_on >= (now() AT TIME ZONE 'UTC')::date;
    IF order_currency IS NULL THEN
      RAISE EXCEPTION 'Order terms are no longer available' USING ERRCODE = '23514';
    END IF;
    SELECT * INTO authority
    FROM purchase_approval_limits
    WHERE project_id = NEW.project_id AND currency = order_currency
    ORDER BY revision DESC
    LIMIT 1;
    IF authority.id IS DISTINCT FROM NEW.limit_id OR authority.ceiling <= 0 THEN
      RAISE EXCEPTION 'Current purchasing authority does not cover the order' USING ERRCODE = '23514';
    END IF;
    SELECT p.* INTO policy
    FROM purchase_policy_limit_links l
    JOIN purchase_approval_policies p ON (p.project_id, p.id) = (l.project_id, l.policy_id)
    WHERE l.project_id = NEW.project_id AND l.limit_id = authority.id;
    IF policy.id IS NOT NULL THEN
      need_two_step := policy.require_two_step_always OR order_total > policy.single_step_ceiling OR policy.single_step_ceiling <= 0;
      IF order_total > policy.escalated_ceiling THEN
        RAISE EXCEPTION 'Current purchasing authority does not cover the order' USING ERRCODE = '23514';
      END IF;
      SELECT * INTO step1
      FROM purchase_order_approval_events
      WHERE project_id = NEW.project_id AND order_id = NEW.order_id AND event_type = 'step1_approved';
      IF need_two_step THEN
        IF step1.id IS NULL THEN
          RAISE EXCEPTION 'Two-step procurement approval requires Step 1 verification first' USING ERRCODE = '23514';
        END IF;
        IF step1.actor = NEW.reviewer THEN
          RAISE EXCEPTION 'Step 2 approver must differ from Step 1 reviewer' USING ERRCODE = '23514';
        END IF;
        IF NOT EXISTS (
          SELECT 1 FROM members WHERE project_id = NEW.project_id AND user_id = step1.actor AND role = 'manager' AND revoked_at IS NULL
        ) THEN
          RAISE EXCEPTION 'Step 1 approver no longer holds active manager authority' USING ERRCODE = '23514';
        END IF;
        IF policy.step2_owner_only THEN
          SELECT c.owner_id INTO project_owner
          FROM projects pr JOIN companies c ON c.id = pr.company_id
          WHERE pr.id = NEW.project_id;
          IF project_owner IS DISTINCT FROM NEW.reviewer THEN
            RAISE EXCEPTION 'Project owner required for final Step 2 procurement approval' USING ERRCODE = '23514';
          END IF;
        END IF;
      ELSIF step1.id IS NOT NULL AND step1.actor = NEW.reviewer THEN
        RAISE EXCEPTION 'Step 2 approver must differ from Step 1 reviewer' USING ERRCODE = '23514';
      END IF;
    ELSE
      IF authority.ceiling < order_total THEN
        RAISE EXCEPTION 'Current purchasing authority does not cover the order' USING ERRCODE = '23514';
      END IF;
    END IF;
  END IF;
  RETURN NEW;
END $$;

CREATE TRIGGER check_purchase_approval_event BEFORE INSERT ON purchase_order_approval_events FOR EACH ROW EXECUTE FUNCTION validate_purchase_approval_event();
CREATE TRIGGER check_supplier_offer_award BEFORE INSERT ON supplier_offer_awards FOR EACH ROW EXECUTE FUNCTION validate_supplier_offer_award();
CREATE TRIGGER immutable_purchase_approval_policies BEFORE UPDATE OR DELETE ON purchase_approval_policies FOR EACH ROW EXECUTE FUNCTION deny_change();
CREATE TRIGGER immutable_purchase_policy_limit_links BEFORE UPDATE OR DELETE ON purchase_policy_limit_links FOR EACH ROW EXECUTE FUNCTION deny_change();
CREATE TRIGGER immutable_purchase_order_approval_events BEFORE UPDATE OR DELETE ON purchase_order_approval_events FOR EACH ROW EXECUTE FUNCTION deny_change();
CREATE TRIGGER immutable_supplier_offer_awards BEFORE UPDATE OR DELETE ON supplier_offer_awards FOR EACH ROW EXECUTE FUNCTION deny_change();
