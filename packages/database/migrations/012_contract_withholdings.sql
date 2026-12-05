ALTER TABLE work_orders
  ADD COLUMN retention_percent numeric(6,3) CHECK (retention_percent BETWEEN 0 AND 100),
  ADD COLUMN retention_cap numeric(20,2) CHECK (retention_cap >= 0),
  ADD COLUMN deduction_percent numeric(6,3) CHECK (deduction_percent BETWEEN 0 AND 100),
  ADD COLUMN deduction_basis text,
  ADD CONSTRAINT contract_withholding_terms CHECK (
    (retention_percent IS NULL AND retention_cap IS NULL AND deduction_percent IS NULL AND deduction_basis IS NULL)
    OR (retention_percent IS NOT NULL AND deduction_percent IS NOT NULL AND deduction_basis IS NOT NULL
      AND length(trim(deduction_basis)) BETWEEN 1 AND 1000)
  );

-- Immutable issued terms and gross amounts reproduce the original net valuation.
-- Slice the cumulative schedule so splitting a claim cannot change total rounding.
CREATE FUNCTION contract_withholdings_v1(o work_orders, previous numeric, current_amount numeric)
RETURNS TABLE (retained numeric, deducted numeric, net numeric)
LANGUAGE sql IMMUTABLE AS $$
  WITH periods AS (
    SELECT amount, sign, least(round(amount * o.retention_percent / 100, 2), o.retention_cap) hold
    FROM (VALUES (previous,-1),(previous+current_amount,1)) p(amount,sign)
  ), charges AS (
    SELECT amount,sign,hold,round((amount-hold)*o.deduction_percent/100,2) deduction FROM periods
  )
  SELECT sum(sign*hold)::numeric(32,2),sum(sign*deduction)::numeric(32,2),
    sum(sign*(amount-hold-deduction))::numeric(32,2)
  FROM charges WHERE o.retention_percent IS NOT NULL
$$;
CREATE VIEW contractor_bill_withholdings AS
  SELECT b.id bill_id,b.project_id,b.order_id,w.*
  FROM contractor_bills b JOIN work_orders o ON (o.project_id,o.id)=(b.project_id,b.order_id)
  CROSS JOIN LATERAL contract_withholdings_v1(o,b.previous_gross,b.current_gross) w;
