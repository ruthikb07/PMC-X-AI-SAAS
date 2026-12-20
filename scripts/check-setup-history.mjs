import { Pool } from "pg";
import assert from "node:assert/strict";
import { writeFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
const address = new URL(process.env.DATABASE_URL);
assert.ok(
  ["127.0.0.1", "localhost"].includes(address.hostname),
  "Use a local database.",
);
const pool = new Pool({ connectionString: address.href, max: 1 });
const client = await pool.connect();
try {
  await client.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
  await client.query("SET LOCAL statement_timeout='30s'");
  const checks = {
    duplicate_company_names:
      "SELECT array_agg(id) ids FROM companies GROUP BY owner_id,lower(trim(name)) HAVING count(*)>1",
    duplicate_project_names:
      "SELECT array_agg(id) ids FROM projects GROUP BY company_id,lower(trim(name)) HAVING count(*)>1",
    over_limit: `SELECT p.company_id, count(*) AS active, ent.max_active_projects FROM projects p JOIN current_organization_entitlements ent ON ent.company_id=p.company_id LEFT JOIN current_project_archive_state a ON a.project_id=p.id WHERE NOT coalesce(a.archived,false) GROUP BY p.company_id,ent.max_active_projects HAVING count(*)>ent.max_active_projects`,
    diary_default_pattern: `SELECT project_id,id FROM daily_work_logs WHERE shift='day' AND ((lower(weather)='clear' AND crew_count=6 AND equipment_count=1) OR (lower(weather)='clear / dry' AND crew_count=12 AND equipment_count=3))`,
    threshold_candidates: `SELECT DISTINCT c.project_id,c.id FROM document_candidates c JOIN document_review_chain_steps s ON s.project_id=c.project_id AND c.chain_id=s.chain_id AND s.condition_type='min_amount' AND s.condition_currency=c.currency WHERE abs(c.amount-s.condition_amount)<=0.01`,
    pinned_reviewers_differ_from_current_exact_rules: `
      SELECT c.project_id,c.id FROM document_candidates c
      WHERE c.chain_id IS NOT NULL AND jsonb_typeof(c.pinned_steps)='array'
        AND EXISTS (SELECT 1 FROM document_review_chain_steps s
                    WHERE s.project_id=c.project_id AND s.chain_id=c.chain_id)
        AND ARRAY(SELECT e->>'reviewer' FROM jsonb_array_elements(c.pinned_steps) WITH ORDINALITY p(e,n) ORDER BY n)
         IS DISTINCT FROM ARRAY(SELECT s.reviewer_id::text FROM document_review_chain_steps s
                WHERE s.project_id=c.project_id AND s.chain_id=c.chain_id AND
                (s.condition_type='always' OR
                 (s.condition_type='min_amount' AND s.condition_currency=c.currency AND c.amount>=s.condition_amount) OR
                 (s.condition_type='classification' AND s.condition_classification=c.classification))
                ORDER BY s.step_order)`,
    self_review: `SELECT r.project_id,r.id FROM reports r JOIN reviews v ON v.report_id=r.id WHERE r.actor=v.actor`,
  };
  const findings = {};
  for (const [key, sql] of Object.entries(checks)) {
    findings[key] = (await client.query(sql)).rows;
    console.log(key, findings[key].length);
    if (findings[key].length) {
      const ids = findings[key].flatMap(
        (row) => row.ids ?? [row.id ?? row.company_id],
      );
      const {
        rows: [info],
      } = await client.query(
        `SELECT count(*)::int n, count(*) filter (where lower(u.email) like '%@example.test')::int fixture_owners
       FROM companies co JOIN "user" u ON u.id=co.owner_id
       WHERE co.id=ANY($1::uuid[]) OR co.id IN
       (SELECT company_id FROM projects WHERE id=ANY($1::uuid[]) OR id IN
       (SELECT project_id FROM daily_work_logs WHERE id=ANY($1::uuid[])
        UNION SELECT project_id FROM document_candidates WHERE id=ANY($1::uuid[])
        UNION SELECT project_id FROM reports WHERE id=ANY($1::uuid[])))`,
        [ids],
      );
      console.log(
        "Companies owned by example.test fixtures",
        info.fixture_owners,
        "of",
        info.n,
      );
    }
  }
  if (
    process.argv.includes("--local-ids") &&
    Object.values(findings).some((list) => list.length)
  ) {
    const file = ".local/setup-review-" + randomUUID() + ".json";
    await writeFile(file, JSON.stringify(findings, null, 2), {
      flag: "wx",
      mode: 0o600,
    });
    console.log("Local record IDs for manual review", file);
  }
  console.log(
    "Read-only screening. Matching names, amounts and diary values require human confirmation.",
  );
} finally {
  await client.query("ROLLBACK");
  client.release();
  await pool.end();
}
