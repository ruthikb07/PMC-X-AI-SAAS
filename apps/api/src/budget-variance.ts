import type { PoolClient } from "pg";

export const varianceSql = `WITH approved AS (
      SELECT DISTINCT ON (b.currency) b.currency,b.revision,b.lines,b.total
      FROM project_budget_proposals b JOIN project_budget_reviews r
        ON (r.project_id,r.proposal_id)=(b.project_id,b.id)
      WHERE b.project_id=$1 AND r.decision='approved' ORDER BY b.currency,b.revision DESC
    ), allowances AS (
      SELECT a.currency,c.code,c.name,(l->>'amount')::numeric(32,2) AS allowance
      FROM approved a CROSS JOIN LATERAL jsonb_array_elements(a.lines) l
      JOIN cost_code_revisions c ON c.project_id=$1 AND c.code=l->>'code'
        AND c.revision=(l->>'revision')::int
    ), expenses AS (
      SELECT e.currency,e.code,sum(e.amount) AS spent,
        (array_agg(c.name ORDER BY e.code_revision DESC))[1] AS name,
        jsonb_agg(jsonb_build_object('id',e.id,'reference',e.reference,'incurredOn',e.incurred_on,
          'amount',e.amount::text,'codeRevision',e.code_revision,'codeName',c.name,
          'document',e.document_id,'documentRevision',e.document_revision)
          ORDER BY e.incurred_on DESC,e.recorded_at DESC,e.id) AS entries
      FROM expenditure_register e JOIN cost_code_revisions c
        ON (c.project_id,c.code,c.revision)=(e.project_id,e.code,e.code_revision)
      WHERE e.project_id=$1 AND e.status IN ('posted','reversal_requested')
      GROUP BY e.currency,e.code
    ), lines AS (
      SELECT currency,code,coalesce(a.name,e.name) AS name,a.allowance,
        coalesce(e.spent,0.00) AS spent,coalesce(e.entries,'[]'::jsonb) AS entries
      FROM allowances a FULL JOIN expenses e USING(currency,code)
    ), currencies AS (
      SELECT l.currency,a.revision AS "budgetRevision",a.total::text AS budget,
        sum(l.spent)::text AS actual,(a.total-sum(l.spent))::text AS variance,
        jsonb_agg(jsonb_build_object('code',l.code,'name',l.name,'budget',l.allowance::text,
          'actual',l.spent::text,'variance',(l.allowance-l.spent)::text,'entries',l.entries)
          ORDER BY l.code) AS lines
      FROM lines l LEFT JOIN approved a USING(currency) GROUP BY l.currency,a.revision,a.total
    )
    SELECT transaction_timestamp() AS "asOf",
      coalesce(jsonb_agg(to_jsonb(c) ORDER BY c.currency),'[]'::jsonb) AS currencies FROM currencies c`;

export async function budgetVariance(db: PoolClient, project: string) {
  const { rows } = await db.query(varianceSql, [project]);
  return rows[0];
}
