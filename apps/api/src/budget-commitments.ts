import type { PoolClient } from "pg";

// The caller has authorized a project manager and opened a repeatable-read transaction.
export async function budgetCommitments(db: PoolClient, project: string) {
  const result = await db.query(
    `WITH issued AS (
      SELECT b.currency, 'work_order' AS kind, w.id, w.reference,
        c.name AS counterparty, d.decided_at AS issued_at, sum(l.amount) AS amount
      FROM work_orders w
      JOIN work_order_decisions d ON (d.project_id,d.order_id)=(w.project_id,w.id)
      JOIN work_order_lines l ON (l.project_id,l.order_id)=(w.project_id,w.id)
      JOIN boq_versions b ON (b.project_id,b.revision)=(w.project_id,w.boq_revision)
      JOIN contractor_revisions c ON (c.project_id,c.contractor_id,c.revision)=
        (w.project_id,w.contractor_id,w.contractor_revision)
      WHERE w.project_id=$1 AND d.decision='issued'
      GROUP BY w.id,b.currency,c.name,d.decided_at
      UNION ALL
      SELECT t.currency,'purchase_order',p.id,'PO-' || p.number,t.supplier,d.reviewed_at,t.total
      FROM purchase_orders p
      JOIN purchase_order_decisions d ON (d.project_id,d.order_id)=(p.project_id,p.id)
      JOIN purchase_offer_terms t ON (t.project_id,t.offer)=(p.project_id,p.offer_id)
      WHERE p.project_id=$1 AND d.decision='issued'
    ), budget AS (
      SELECT b.currency,b.total,b.revision FROM project_budget_proposals b
      JOIN project_budget_reviews r ON (r.project_id,r.proposal_id)=(b.project_id,b.id)
      WHERE b.project_id=$1 AND r.decision='approved' ORDER BY b.revision DESC LIMIT 1
    ), totals AS (
      SELECT currency,sum(amount) AS amount,
        jsonb_agg(jsonb_build_object('kind',kind,'id',id,'reference',reference,
          'counterparty',counterparty,'issuedAt',issued_at,'amount',amount::text)
          ORDER BY issued_at DESC,kind,id) AS orders
      FROM issued GROUP BY currency
    )
    SELECT currency,b.revision AS budget_revision,b.total::text AS budget,
      coalesce(t.amount,0.00)::text AS committed,
      (b.total-coalesce(t.amount,0.00))::text AS balance,coalesce(t.orders,'[]'::jsonb) AS orders
    FROM budget b FULL JOIN totals t USING(currency) ORDER BY currency`,
    [project],
  );
  return result.rows;
}
