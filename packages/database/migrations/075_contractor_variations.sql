CREATE TABLE contractor_variations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), project_id uuid NOT NULL, order_id uuid NOT NULL,
  reference text NOT NULL CHECK(length(trim(reference)) BETWEEN 1 AND 64),
  expected_version integer NOT NULL CHECK(expected_version >= 0),
  scope text NOT NULL CHECK(length(trim(scope)) BETWEEN 1 AND 2000),
  document_id uuid NOT NULL, document_revision integer NOT NULL, actor text NOT NULL,
  operation uuid NOT NULL, fingerprint text NOT NULL, submitted_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  lines jsonb NOT NULL CHECK(jsonb_typeof(lines)='array' AND jsonb_array_length(lines) BETWEEN 1 AND 500),
  amount_delta numeric(32,2) NOT NULL,
  UNIQUE(project_id,id), UNIQUE(project_id,actor,operation),
  FOREIGN KEY(project_id,order_id) REFERENCES work_orders(project_id,id),
  FOREIGN KEY(project_id,actor) REFERENCES members(project_id,user_id),
  FOREIGN KEY(project_id,document_id) REFERENCES documents(project_id,id),
  FOREIGN KEY(document_id,document_revision) REFERENCES document_revisions(document_id,revision)
);
CREATE UNIQUE INDEX contractor_variation_reference ON contractor_variations(project_id,upper(reference));
CREATE INDEX contractor_variation_order ON contractor_variations(project_id,order_id,expected_version DESC);

CREATE TABLE variation_review_limits (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), project_id uuid NOT NULL, reviewer text NOT NULL,
  currency text NOT NULL CHECK(currency IN ('INR','USD','AED','EUR','GBP')),
  revision integer NOT NULL CHECK(revision>0), ceiling numeric(32,2) NOT NULL CHECK(ceiling>=0),
  reason text NOT NULL CHECK(length(trim(reason))>0), actor text NOT NULL,
  operation uuid NOT NULL, fingerprint text NOT NULL, recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE(project_id,id), UNIQUE(project_id,reviewer,currency,revision), UNIQUE(project_id,actor,operation),
  FOREIGN KEY(project_id,reviewer) REFERENCES members(project_id,user_id),
  FOREIGN KEY(project_id,actor) REFERENCES members(project_id,user_id)
);
CREATE TABLE contractor_variation_reviews (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), project_id uuid NOT NULL,
  variation_id uuid NOT NULL UNIQUE, decision text NOT NULL CHECK(decision IN ('approved','returned')),
  reason text NOT NULL CHECK(length(trim(reason))>0), actor text NOT NULL,
  limit_id uuid, operation uuid NOT NULL, fingerprint text NOT NULL,
  reviewed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE(project_id,actor,operation),
  FOREIGN KEY(project_id,actor) REFERENCES members(project_id,user_id),
  FOREIGN KEY(project_id,variation_id) REFERENCES contractor_variations(project_id,id),
  FOREIGN KEY(project_id,limit_id) REFERENCES variation_review_limits(project_id,id)
);
CREATE VIEW approved_variation_lines AS
  SELECT v.project_id,v.order_id,v.expected_version+1 AS version,j.line->>'code' AS code,j.line
  FROM contractor_variations v JOIN contractor_variation_reviews r ON r.variation_id=v.id
  CROSS JOIN LATERAL jsonb_array_elements(v.lines) j(line) WHERE r.decision='approved';

CREATE VIEW effective_work_order_lines AS
  WITH terms AS (
    SELECT DISTINCT ON (project_id,order_id,code) project_id,order_id,code,line
    FROM approved_variation_lines ORDER BY project_id,order_id,code,version DESC
  ), versions AS (
    SELECT v.project_id,v.order_id,max(v.expected_version)+1 AS version
    FROM contractor_variations v JOIN contractor_variation_reviews r ON r.variation_id=v.id
    WHERE r.decision='approved' GROUP BY v.project_id,v.order_id
  )
  SELECT l.project_id,l.order_id,l.code,l.description,l.unit,
   coalesce((t.line->>'newQuantity')::numeric(15,3),l.quantity) AS quantity,
   coalesce((t.line->>'newRate')::numeric(16,4),l.rate) AS rate,
   coalesce((t.line->>'newAmount')::numeric(32,2),l.amount) AS amount,
   coalesce(v.version,0) AS version
  FROM work_order_lines l LEFT JOIN terms t USING(project_id,order_id,code)
  LEFT JOIN versions v USING(project_id,order_id);

-- F(q) is the amount earned through cumulative quantity q. A revision starts at
-- its accepted quantity and cents. A reversed older bill reopens its original
-- band. Subtracting F(start) from F(end) also prices claims crossing a band.
CREATE FUNCTION contract_value_at(p uuid,o uuid,c text,q numeric) RETURNS numeric
LANGUAGE sql STABLE STRICT AS $$
 SELECT coalesce((
    SELECT (v.line->>'billedAmount')::numeric +
      round((q-(v.line->>'billedQuantity')::numeric)*(v.line->>'newRate')::numeric,2)
    FROM approved_variation_lines v
    WHERE v.project_id=p AND v.order_id=o AND v.code=c AND (v.line->>'rateDelta')::numeric<>0 AND (v.line->>'billedQuantity')::numeric<=q
    ORDER BY v.version DESC LIMIT 1
 ),round(q*l.rate,2)) FROM work_order_lines l WHERE l.project_id=p AND l.order_id=o AND l.code=c
$$;

CREATE FUNCTION variation_quote(p uuid,o uuid,expected integer,adjustments jsonb)
RETURNS TABLE(lines jsonb,amount_delta numeric) LANGUAGE plpgsql STABLE AS $$
DECLARE item jsonb; source effective_work_order_lines%ROWTYPE; dq numeric; dr numeric;
  qty numeric; price numeric; booked numeric; earned numeric; total numeric; change numeric;
  allowance numeric; committed numeric; snap jsonb; snapshots jsonb := '[]'; delta numeric := 0;
BEGIN
  IF jsonb_typeof(adjustments) IS DISTINCT FROM 'array' OR jsonb_array_length(adjustments) NOT BETWEEN 1 AND 500
    OR (SELECT count(DISTINCT entry->>'code') FROM jsonb_array_elements(adjustments) entry)<>jsonb_array_length(adjustments)
    THEN RAISE EXCEPTION 'Select distinct order lines' USING ERRCODE='P0409'; END IF;
  IF NOT EXISTS(SELECT 1 FROM work_order_decisions d WHERE d.project_id=p AND d.order_id=o AND d.decision='issued')
    THEN RAISE EXCEPTION 'Select an issued work order' USING ERRCODE='P0409'; END IF;
  FOR item IN SELECT entry FROM jsonb_array_elements(adjustments) entry ORDER BY entry->>'code' LOOP
    SELECT * INTO source FROM effective_work_order_lines l WHERE l.project_id=p AND l.order_id=o AND l.code=item->>'code';
    IF NOT FOUND OR source.version<>expected THEN RAISE EXCEPTION 'Refresh the current work order terms' USING ERRCODE='P0409'; END IF;
    dq := (item->>'quantityDelta')::numeric; dr := (item->>'rateDelta')::numeric;
    qty := source.quantity+dq; price := source.rate+dr;
    IF dq IS NULL OR dr IS NULL OR (dq=0 AND dr=0) OR qty<0 OR price<0 OR qty>=1e12 OR price>=1e12
      OR round(dq,3)<>dq OR round(dr,4)<>dr THEN
      RAISE EXCEPTION 'Invalid quantity or rate adjustment' USING ERRCODE='P0409'; END IF;
    SELECT coalesce(sum(a.quantity),0),coalesce(sum(a.amount),0) INTO booked,earned
      FROM contractor_bill_allocations a JOIN effective_contractor_bill_reviews b USING(project_id,bill_id)
      WHERE a.project_id=p AND a.order_id=o AND a.code=source.code;
    IF booked>qty THEN RAISE EXCEPTION 'Quantity is below the accepted valuation' USING ERRCODE='P0409'; END IF;
    IF dq>0 THEN
      SELECT (i->>'quantity')::numeric INTO allowance FROM boq_versions v CROSS JOIN LATERAL jsonb_array_elements(v.items) i
      JOIN work_orders w ON w.id=o AND w.project_id=p JOIN boq_versions original ON original.project_id=p AND original.revision=w.boq_revision
      WHERE v.project_id=p AND v.currency=original.currency AND v.revision=(SELECT max(revision) FROM boq_approvals WHERE project_id=p)
        AND i->>'code'=source.code AND i->>'unit'=source.unit;
      SELECT sum(l.quantity) INTO committed FROM effective_work_order_lines l JOIN work_order_decisions d USING(project_id,order_id)
        WHERE d.decision='issued' AND l.project_id=p AND l.code=source.code AND l.unit=source.unit;
      IF allowance IS NULL OR committed+dq>allowance THEN RAISE EXCEPTION 'Increase exceeds remaining approved BOQ' USING ERRCODE='P0409'; END IF;
    END IF;
    total := CASE WHEN dr=0 THEN contract_value_at(p,o,source.code,qty) ELSE earned+round((qty-booked)*price,2) END;
    change := total-source.amount;
    snap := jsonb_build_object('code',source.code,'description',source.description,'unit',source.unit,
      'oldQuantity',source.quantity::text,'newQuantity',qty::numeric(15,3)::text,'quantityDelta',dq::numeric(15,3)::text,
      'oldRate',source.rate::text,'newRate',price::numeric(16,4)::text,'rateDelta',dr::numeric(16,4)::text,
      'oldAmount',source.amount::text,'newAmount',total::numeric(32,2)::text,'amountDelta',change::numeric(32,2)::text,
      'billedQuantity',booked::numeric(15,3)::text,'billedAmount',earned::numeric(32,2)::text);
    snapshots := snapshots || jsonb_build_array(snap); delta := delta+change;
  END LOOP;
  RETURN QUERY SELECT snapshots,delta::numeric(32,2);
END $$;
CREATE FUNCTION guard_contractor_variation() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE proposal contractor_variations%ROWTYPE; quoted record; authority variation_review_limits%ROWTYPE;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended(NEW.project_id::text,5));
  IF TG_TABLE_NAME='contractor_variations' THEN
    SELECT * INTO quoted FROM variation_quote(NEW.project_id,NEW.order_id,NEW.expected_version,NEW.lines);
    IF (NEW.lines,NEW.amount_delta) IS DISTINCT FROM (quoted.lines,quoted.amount_delta) THEN
      RAISE EXCEPTION 'Variation does not match its current source terms' USING ERRCODE='P0409'; END IF;
  ELSE
    SELECT * INTO STRICT proposal FROM contractor_variations WHERE project_id=NEW.project_id AND id=NEW.variation_id;
    IF proposal.actor=NEW.actor THEN RAISE EXCEPTION 'A different manager must review the variation' USING ERRCODE='P0403'; END IF;
    IF NEW.decision='approved' THEN
      SELECT * INTO quoted FROM variation_quote(proposal.project_id,proposal.order_id,proposal.expected_version,proposal.lines);
      IF (proposal.lines,proposal.amount_delta) IS DISTINCT FROM (quoted.lines,quoted.amount_delta) THEN
        RAISE EXCEPTION 'Variation amounts or accepted bill quantities changed. Return and revise the proposal.' USING ERRCODE='P0409'; END IF;
      IF proposal.amount_delta>0 THEN
        SELECT lim.* INTO authority FROM variation_review_limits lim
        JOIN work_orders w ON w.id=proposal.order_id JOIN boq_versions v ON (v.project_id,v.revision)=(w.project_id,w.boq_revision)
        WHERE lim.project_id=NEW.project_id AND lim.reviewer=NEW.actor AND lim.currency=v.currency ORDER BY lim.revision DESC LIMIT 1;
        IF authority.id IS NULL OR authority.id IS DISTINCT FROM NEW.limit_id OR authority.ceiling<proposal.amount_delta THEN
          RAISE EXCEPTION 'Variation increase exceeds current review authority' USING ERRCODE='P0403'; END IF;
      END IF;
    END IF;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER validate_variation BEFORE INSERT ON contractor_variations FOR EACH ROW EXECUTE FUNCTION guard_contractor_variation();
CREATE TRIGGER validate_variation_review BEFORE INSERT ON contractor_variation_reviews FOR EACH ROW EXECUTE FUNCTION guard_contractor_variation();
CREATE TRIGGER freeze_variation BEFORE UPDATE OR DELETE ON contractor_variations FOR EACH ROW EXECUTE FUNCTION deny_change();
CREATE TRIGGER freeze_variation_review BEFORE UPDATE OR DELETE ON contractor_variation_reviews FOR EACH ROW EXECUTE FUNCTION deny_change();
CREATE TRIGGER freeze_variation_limit BEFORE UPDATE OR DELETE ON variation_review_limits FOR EACH ROW EXECUTE FUNCTION deny_change();

-- A bill records the exact approved terms at submission, including bills with
-- unchanged cents. Old bills were prepared at original version zero.
ALTER TABLE contractor_bills ADD COLUMN variation_version integer NOT NULL DEFAULT 0 CHECK(variation_version>=0);
ALTER TABLE contractor_bill_allocations ADD COLUMN pricing_legs jsonb
  CHECK(pricing_legs IS NULL OR (jsonb_typeof(pricing_legs)='array' AND jsonb_array_length(pricing_legs)>0));

CREATE FUNCTION contract_pricing_legs(p uuid,o uuid,c text,q_start numeric,q_end numeric)
RETURNS jsonb LANGUAGE sql STABLE STRICT AS $$
  WITH breaks AS (
    SELECT q_start AS q UNION SELECT q_end UNION
    SELECT (v.line->>'billedQuantity')::numeric FROM approved_variation_lines v
    WHERE v.project_id=p AND v.order_id=o AND v.code=c AND (v.line->>'rateDelta')::numeric<>0
      AND (v.line->>'billedQuantity')::numeric BETWEEN q_start AND q_end
  ), bands AS (
    SELECT q AS lower_q,lead(q) OVER (ORDER BY q) AS upper_q FROM breaks
  ), prices AS (
    SELECT b.*,coalesce((
      SELECT (v.line->>'newRate')::numeric FROM approved_variation_lines v
      WHERE v.project_id=p AND v.order_id=o AND v.code=c AND (v.line->>'rateDelta')::numeric<>0
        AND (v.line->>'billedQuantity')::numeric<=b.lower_q
      ORDER BY v.version DESC LIMIT 1
    ),l.rate) AS applied_rate
    FROM bands b JOIN work_order_lines l ON l.project_id=p AND l.order_id=o AND l.code=c
    WHERE b.upper_q IS NOT NULL
  )
  SELECT jsonb_agg(jsonb_build_object(
    'fromQuantity',lower_q::numeric(15,3)::text,'toQuantity',upper_q::numeric(15,3)::text,
    'quantity',(upper_q-lower_q)::numeric(15,3)::text,'rate',applied_rate::numeric(16,4)::text,
    'amount',(contract_value_at(p,o,c,upper_q)-contract_value_at(p,o,c,lower_q))::numeric(32,2)::text
  ) ORDER BY lower_q) FROM prices
$$;
