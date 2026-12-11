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
export async function checkCostCodes(
  call: Call,
  origin: string,
  company: string,
  owner: Account,
  field: Account,
  manager: Account,
  db: Pool,
) {
  const { id: p } = await call(
    "/v1/companies/" + company + "/projects",
    owner.token,
    { name: "Cost classification verification" },
  );
  const base = "/v1/projects/" + p,
    url = base + "/cost-codes",
    book = url + "/baselines/1";
  await call(url, manager.token, undefined, 404);
  for (const [a, role] of [
    [field, "engineer"],
    [manager, "manager"],
  ] as const) {
    const grant = await call(
      base + "/invitations",
      owner.token,
      role === "manager" ? { email: a.email, role } : { email: a.email },
    );
    await call("/v1/join", a.token, { code: grant.code });
  }
  const code = {
    code: "CON/01",
    name: "Concrete",
    active: true,
    description: "Structural work",
    expectedRevision: 0,
    operation: randomUUID(),
  };
  await call(url, field.token, undefined, 403);
  await call(url, field.token, code, 403);
  const first = await call(url, owner.token, code);
  assert.deepEqual(await call(url, owner.token, code), first);
  await call(url, owner.token, { ...code, name: "Retry mismatch" }, 409);
  const items = [
    {
      code: "A",
      description: "Pier",
      unit: "m3",
      quantity: "999999999999",
      rate: "999999999999.9999",
    },
    {
      code: "B",
      description: "Grout",
      unit: "kg",
      quantity: "1.375",
      rate: "100.0400",
    },
  ];
  const boq = {
    items,
    currency: "INR",
    expectedRevision: 0,
    operation: randomUUID(),
  };
  await call(base + "/boq", owner.token, boq);
  const assignment = {
    operation: randomUUID(),
    boqRevision: 1,
    expectedRevision: 0,
    lineCode: "A",
    costCode: code.code,
    costCodeRevision: 1,
    reason: "Classify pier",
  };
  await call(url + "/classifications", owner.token, assignment, 409);
  await call(book, owner.token, undefined, 404);
  await call(base + "/boq/1/approve", manager.token, {});
  const blank = await call(book, owner.token);
  assert.deepEqual(blank.totals, [{ cost_code: null, amount: blank.total }]);
  await call(
    url + "/classifications",
    owner.token,
    { ...assignment, lineCode: "ABSENT" },
    400,
  );
  const result = await call(url + "/classifications", owner.token, assignment);
  assert.deepEqual(
    await call(url + "/classifications", owner.token, assignment),
    result,
  );
  const r1 = await call(book, owner.token);
  assert.equal(r1.classified, "999999999998999900000000.00");
  assert.equal(r1.unclassified, "137.56");
  assert.equal(r1.lines[0].cost_name, "Concrete");
  assert.deepEqual(r1.totals, [
    { cost_code: code.code, amount: "999999999998999900000000.00" },
    { cost_code: null, amount: "137.56" },
  ]);
  const second = {
    ...assignment,
    expectedRevision: 1,
    lineCode: "B",
    reason: "Include grout",
  };
  const saves = await Promise.all(
    [manager, owner].map((a) =>
      fetch(origin + url + "/classifications", {
        method: "POST",
        headers: {
          Origin: origin,
          Authorization: "Bearer " + a.token,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ ...second, operation: randomUUID() }),
      }),
    ),
  );
  assert.deepEqual(saves.map((r) => r.status).sort(), [201, 409]);
  await call(url, owner.token, {
    ...code,
    expectedRevision: 1,
    name: "Retired account",
    active: false,
    operation: randomUUID(),
  });
  const r2 = await call(book, owner.token);
  assert.deepEqual(r2.totals, [{ cost_code: code.code, amount: r1.total }]);
  assert.equal(r2.lines[1].cost_name, "Concrete");
  await call(
    url + "/classifications",
    manager.token,
    {
      ...assignment,
      expectedRevision: 2,
      lineCode: "B",
      costCodeRevision: 2,
      operation: randomUUID(),
    },
    409,
  );
  await call(url + "/classifications", manager.token, {
    ...assignment,
    expectedRevision: 2,
    lineCode: "B",
    costCode: null,
    costCodeRevision: null,
    reason: "Unassign for review",
    operation: randomUUID(),
  });
  assert.deepEqual((await call(book, owner.token)).totals, r1.totals);
  assert.deepEqual(
    (await call(book + "?classification=1", owner.token)).lines,
    r1.lines,
  );
  await call(base + "/boq", owner.token, {
    ...boq,
    items: [items[1]],
    expectedRevision: 1,
    operation: randomUUID(),
  });
  await call(base + "/boq/2/approve", manager.token, {});
  assert.deepEqual((await call(url + "/baselines/2", owner.token)).totals, [
    { cost_code: null, amount: "137.56" },
  ]);
  assert.equal((await call(book, owner.token)).total, r1.total);
  await assert.rejects(
    db.query("DELETE FROM boq_cost_classifications WHERE set_id=$1", [
      result.id,
    ]),
  );
  const exported = await call(base + "/export", owner.token);
  assert.equal(exported.boq_cost_classifications.length, 6);
  await call(base + "/members/" + manager.id + "/revoke", owner.token, {});
  await call(book, manager.token, undefined, 404);
  await call(base + "/members/" + field.id + "/revoke", owner.token, {});
  await call(url, field.token, undefined, 404);
}
