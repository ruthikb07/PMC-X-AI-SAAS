CREATE VIEW purchase_line_reconciliation AS
WITH matched AS (
 SELECT i.order_id,l.material_id,sum(l.quantity) quantity,sum(l.amount) goods
 FROM supplier_invoice_reviews r JOIN supplier_invoices i ON i.id=r.invoice_id
 JOIN supplier_invoice_lines l ON l.invoice_id=i.id WHERE r.decision='matched'
 GROUP BY i.order_id,l.material_id
)
SELECT q.project_id,q.order_id,q.number,q.material_id,q.code,q.unit,q.ordered,q.accepted,q.rejected,q.remaining,
 l.rate,l.amount committed_goods,round(q.accepted*l.rate,2) accepted_goods,
 coalesce(m.quantity,0.000) matched_quantity,coalesce(m.goods,0.00) matched_goods,
 q.accepted-coalesce(m.quantity,0.000) unbilled_quantity,
 round((q.accepted-coalesce(m.quantity,0.000))*l.rate,2) unbilled_goods,
 coalesce(m.goods,0.00)-round(coalesce(m.quantity,0)*l.rate,2) rounding_difference
FROM purchase_delivery_lines q JOIN purchase_orders h ON h.id=q.order_id
JOIN supplier_offer_lines l ON l.offer_id=h.offer_id AND l.material_id=q.material_id
LEFT JOIN matched m ON m.order_id=q.order_id AND m.material_id=q.material_id;

CREATE VIEW purchase_reconciliation AS
SELECT o.project_id,o.id order_id,o.number,t.supplier,t.currency,t.goods committed_goods,t.freight committed_freight,t.tax committed_tax,t.total committed_total,
 v.accepted_goods,v.unbilled_goods,v.rounding_difference,
 s.matched_total,s.matched_freight,s.matched_tax,t.total-s.matched_total open_commitment
FROM purchase_orders o JOIN purchase_order_decisions d ON d.order_id=o.id AND d.decision='issued'
JOIN purchase_offer_terms t ON t.offer=o.offer_id
CROSS JOIN LATERAL (SELECT sum(accepted_goods) accepted_goods,sum(unbilled_goods) unbilled_goods,sum(rounding_difference) rounding_difference
 FROM purchase_line_reconciliation WHERE order_id=o.id) v
CROSS JOIN LATERAL (SELECT coalesce(sum(i.stated_total),0.00) matched_total,coalesce(sum(i.tax),0.00) matched_tax,coalesce(sum(i.freight),0.00) matched_freight
 FROM supplier_invoices i JOIN supplier_invoice_reviews r ON r.invoice_id=i.id AND r.decision='matched' WHERE i.order_id=o.id) s;

CREATE VIEW invoice_goods_overage AS
SELECT i.id invoice_id,l.material_id,greatest(0.00, q.matched_goods+
 CASE WHEN r.decision='matched' THEN 0 ELSE l.amount END-q.committed_goods) excess
FROM supplier_invoices i JOIN supplier_invoice_lines l ON l.invoice_id=i.id
JOIN purchase_line_reconciliation q ON q.order_id=i.order_id AND q.material_id=l.material_id
LEFT JOIN supplier_invoice_reviews r ON r.invoice_id=i.id;

CREATE FUNCTION check_invoice_goods_ceiling() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NEW.decision='matched' THEN
  PERFORM pg_advisory_xact_lock(hashtextextended(NEW.project_id::text,27));
  IF EXISTS(SELECT 1 FROM invoice_goods_overage WHERE invoice_id=NEW.invoice_id AND excess>0)
  THEN RAISE EXCEPTION 'Invoiced goods exceed an issued purchase line value' USING ERRCODE='23514'; END IF;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER enforce_issued_goods_value BEFORE INSERT ON supplier_invoice_reviews FOR EACH ROW EXECUTE FUNCTION check_invoice_goods_ceiling();
