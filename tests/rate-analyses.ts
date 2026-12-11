import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import type { Pool } from "pg";
type Account = { id: string; email: string; token: string };
type Call = (
  path: string,
  token?: string,
  body?: unknown,
  expected?: number,
) => Promise<any>;
export async function checkRateAnalyses(
  call: Call,
  origin: string,
  company: string,
  owner: Account,
  field: Account,
  other: Account,
  approver: Account,
  db: Pool,
) {
  const project = await call(
    "/v1/companies/" + company + "/projects",
    owner.token,
    { name: "Unit rate verification" },
  );
  const base = "/v1/projects/" + project.id,
    url = base + "/rate-analyses",
    history = url + "?boqRevision=1&lineCode=RC%2F1";
  const boq = {
    operation: randomUUID(),
    expectedRevision: 0,
    currency: "AED",
    items: [
      {
        code: "RC/1",
        description: "Place concrete",
        unit: "m3",
        quantity: "25",
        rate: "200",
      },
    ],
  };
  const item = {
    kind: "material",
    name: "Concrete",
    unit: "m3",
    quantity: "1.025",
    rate: "150.00",
    source: "Supplier quotation Q1",
  };
  const body = {
    operation: randomUUID(),
    expectedRevision: 0,
    boqRevision: 1,
    lineCode: "RC/1",
    basis: "Per cubic metre placed",
    resources: [
      item,
      {
        ...item,
        kind: "labour",
        name: "Crew",
        unit: "hour",
        quantity: "0.333333",
        rate: "100.0001",
      },
      {
        ...item,
        kind: "equipment",
        name: "Pump",
        unit: "hour",
        quantity: "0.333333",
        rate: "100.0001",
      },
    ],
  };
  await call(base + "/boq", owner.token, boq);
  await call(url, owner.token, body, 409);
  const approvalGrant = await call(base + "/invitations", owner.token, {
    email: approver.email,
    role: "manager",
  });
  await call("/v1/join", approver.token, { code: approvalGrant.code });
  await call(base + "/boq/1/approve", approver.token, {});
  const fixed = await call(base + "/boq/1", owner.token);
  await call(history, other.token, undefined, 404);
  await call(url, other.token, body, 404);
  const invite = await call(base + "/invitations", owner.token, {
    email: field.email,
  });
  await call("/v1/join", field.token, { code: invite.code });
  await call(history, field.token, undefined, 403);
  await call(url, field.token, body, 403);
  await call(url, owner.token, { ...body, lineCode: "NONEXISTENT" }, 409);
  await call(
    url,
    owner.token,
    { ...body, resources: [{ ...item, quantity: "0" }] },
    400,
  );
  await call(url, owner.token, { ...body, currency: "USD" }, 400);
  const first = await call(url, owner.token, body);
  assert.deepEqual(first, await call(url, owner.token, body));
  await call(url, owner.token, { ...body, basis: "Reusing operation" }, 409);
  const [r] = await call(history, owner.token);
  assert.deepEqual(
    [
      r.revision,
      r.currency,
      r.unit,
      r.quoted_rate,
      r.analysed_rate,
      r.variance,
    ],
    [1, "AED", "m3", "200.0000", "220.4167", "20.4167"],
  );
  assert.equal(r.resources[1].cost, "33.3333333333");
  const changes = await Promise.all(
    [0, 1].map((i) =>
      fetch(origin + url, {
        method: "POST",
        headers: {
          Origin: origin,
          Authorization: "Bearer " + owner.token,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          ...body,
          expectedRevision: 1,
          operation: randomUUID(),
          basis: "Revised quote " + i,
          resources: [
            { ...item, quantity: "999999999999", rate: "999999999999.9999" },
          ],
        }),
      }),
    ),
  );
  assert.deepEqual(changes.map((r) => r.status).sort(), [201, 409]);
  const [second, original] = await call(history, owner.token);
  assert.deepEqual(original, r);
  assert.equal(second.analysed_rate, "999999999998999900000000.0001");
  await call(base + "/boq", owner.token, {
    ...boq,
    operation: randomUUID(),
    expectedRevision: 1,
    items: [{ ...boq.items[0], rate: "250" }],
  });
  await call(base + "/boq/2/approve", approver.token, {});
  assert.deepEqual(await call(base + "/boq/1", owner.token), fixed);
  assert.deepEqual(
    await call(url + "?boqRevision=2&lineCode=RC%2F1", owner.token),
    [],
  );
  assert.equal((await call(history, owner.token))[0].quoted_rate, "200.0000");
  assert.equal(
    (
      await db.query(
        "SELECT count(*) FROM audit WHERE project_id=$1 AND action='boq.rate_analysed'",
        [project.id],
      )
    ).rows[0].count,
    "2",
  );
  await assert.rejects(
    db.query("UPDATE boq_rate_analyses SET basis='overwrite' WHERE id=$1", [
      first.id,
    ]),
  );
  await assert.rejects(
    db.query("DELETE FROM boq_rate_analyses WHERE id=$1", [first.id]),
  );
  assert.equal(
    (await call(base + "/export", owner.token)).boq_rate_analyses.length,
    2,
  );
  await call(base + "/members/" + approver.id + "/revoke", owner.token, {});
  await call(base + "/members/" + field.id + "/revoke", owner.token, {});
  await call(history, field.token, undefined, 404);
}
