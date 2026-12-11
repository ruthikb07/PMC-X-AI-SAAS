import { checkBudgetCashFlow } from "./cash-flow.ts";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import type { Pool } from "pg";
type Account = { id: string; email: string; token: string };
type Call = (
  path: string,
  token?: string,
  body?: unknown,
  status?: number,
) => Promise<any>;
export async function checkProjectBudgets(
  call: Call,
  origin: string,
  company: string,
  owner: Account,
  engineer: Account,
  reviewer: Account,
  db: Pool,
) {
  const project = (
    await call("/v1/companies/" + company + "/projects", owner.token, {
      name: "Budget authority checks",
    })
  ).id;
  const base = "/v1/projects/" + project,
    url = base + "/budgets";
  await call(url, reviewer.token, undefined, 404);
  for (const [a, manager] of [
    [engineer, false],
    [reviewer, true],
  ] as const) {
    const invitation = await call(base + "/invitations", owner.token, {
      email: a.email,
      ...(manager ? { role: "manager" } : {}),
    });
    await call("/v1/join", a.token, { code: invitation.code });
  }
  await call(url, engineer.token, undefined, 403);
  const define = {
    code: "LIFT",
    name: "Lift equipment",
    description: "Supply and install",
    active: true,
    expectedRevision: 0,
    operation: randomUUID(),
  };
  await call(base + "/cost-codes", owner.token, define);
  await call(base + "/cost-codes", owner.token, {
    ...define,
    code: "OPS",
    name: "Operations",
    operation: randomUUID(),
  });
  const allocation = [
    { code: "LIFT", revision: 1, amount: "9007199254740992.19" },
    { code: "OPS", revision: 1, amount: "5.71" },
  ];
  const submit = {
    operation: randomUUID(),
    currency: "INR",
    expectedRevision: 0,
    basis: "Initial project budget",
    lines: allocation,
  };
  await call(url, engineer.token, submit, 403);
  await call(
    url,
    owner.token,
    { ...submit, lines: [allocation[0], allocation[0]] },
    400,
  );
  await call(
    url,
    owner.token,
    { ...submit, lines: [{ ...allocation[0], revision: 8 }] },
    409,
  );
  const first = await call(url, owner.token, submit);
  assert.deepEqual(await call(url, owner.token, submit), first);
  await call(url, owner.token, { ...submit, basis: "Changed replay" }, 409);
  const grant = {
    operation: randomUUID(),
    reviewer: reviewer.id,
    currency: "INR",
    ceiling: "9007199254740997.89",
    expectedRevision: 0,
    reason: "Initial authority",
  };
  await call(url + "/limits", reviewer.token, grant, 403);
  await call(
    url + "/limits",
    owner.token,
    { ...grant, reviewer: engineer.id },
    400,
  );
  const lim = await call(url + "/limits", owner.token, grant);
  assert.deepEqual(await call(url + "/limits", owner.token, grant), lim);
  const decision = {
    operation: randomUUID(),
    decision: "approved",
    reason: "Reviewed allowances",
  };
  const review = (id: string) => url + "/" + id + "/review";
  await call(review(first.id), owner.token, decision, 403);
  await call(review(first.id), reviewer.token, decision, 403);
  await call(
    url,
    owner.token,
    { ...submit, expectedRevision: 1, operation: randomUUID() },
    409,
  );
  const pending = (await call(url, owner.token)).proposals[0];
  assert.equal(pending.status, "submitted");
  assert.equal(pending.total, "9007199254740997.90");
  const updated = {
    ...grant,
    ceiling: pending.total,
    expectedRevision: 1,
    reason: "Approved delegated limit",
    operation: randomUUID(),
  };
  await call(url + "/limits", owner.token, updated);
  const receipt = await call(review(first.id), reviewer.token, decision);
  assert.deepEqual(
    await call(review(first.id), reviewer.token, decision),
    receipt,
  );
  await call(
    url,
    owner.token,
    {
      ...submit,
      currency: "USD",
      expectedRevision: 1,
      operation: randomUUID(),
    },
    409,
  );
  await call(base + "/cost-codes", owner.token, {
    ...define,
    name: "Lift supply archived",
    active: false,
    expectedRevision: 1,
    operation: randomUUID(),
  });
  const next = {
    ...submit,
    expectedRevision: 1,
    operation: randomUUID(),
    basis: "Revised operating allowance",
    lines: [allocation[0], { ...allocation[1], amount: "6.00" }],
  };
  await call(
    url,
    owner.token,
    { ...next, lines: [{ ...allocation[0], amount: "2.00" }] },
    409,
  );
  const second = await call(url, owner.token, next);
  await call(url + "/limits", owner.token, {
    ...updated,
    ceiling: "0",
    expectedRevision: 2,
    operation: randomUUID(),
  });
  await call(
    review(second.id),
    reviewer.token,
    { ...decision, operation: randomUUID() },
    403,
  );
  await call(review(second.id), reviewer.token, {
    ...decision,
    decision: "returned",
    reason: "Update operating basis",
    operation: randomUUID(),
  });
  const register = await call(url, owner.token);
  assert.deepEqual(
    register.proposals.map((r: any) => r.status),
    ["returned", "approved"],
  );
  assert.equal(register.proposals[1].approved_ceiling, pending.total);
  assert.equal(register.proposals[1].lines[0].name, "Lift equipment");
  const res = await Promise.all(
    [0, 1].map((i) =>
      fetch(origin + url, {
        method: "POST",
        headers: {
          Origin: origin,
          "Content-Type": "application/json",
          Authorization: "Bearer " + owner.token,
        },
        body: JSON.stringify({
          ...next,
          expectedRevision: 2,
          basis: "Updated basis " + i,
          operation: randomUUID(),
        }),
      }),
    ),
  );
  assert.deepEqual(res.map((r) => r.status).sort(), [201, 409]);
  const latest = (await call(url, owner.token)).proposals[0];
  await call(url + "/limits", owner.token, {
    ...updated,
    expectedRevision: 3,
    ceiling: latest.total,
    operation: randomUUID(),
  });
  await call(review(latest.id), reviewer.token, {
    ...decision,
    operation: randomUUID(),
  });
  const rows = (await call(url, owner.token)).proposals;
  assert.deepEqual(
    rows.map((r: any) => r.status),
    ["approved", "returned", "approved"],
  );
  assert.equal(rows[0].total, "9007199254740998.19");
  assert.equal(rows[2].total, pending.total);
  assert.equal(rows[0].change_from_approved, "0.29");
  const [commitments] = (await call(url, owner.token)).commitments;
  assert.equal(commitments.budget, rows[0].total);
  assert.equal(commitments.balance, rows[0].total);
  assert.equal(commitments.committed, "0.00");
  assert.deepEqual(commitments.orders, []);
  // A USD order on a project budgeted in INR must retain its own currency.
  const pack = await call(base + "/dimensions/packages", owner.token, {
    name: "Lift installation",
  });
  const contractor = await call(base + "/contractors", owner.token, {
    code: "INSTALL",
    name: "Lift installer",
    trade: "Installation",
    active: true,
    expectedRevision: 0,
    operation: randomUUID(),
  });
  const line = { code: "DOOR", quantity: "2.000", rate: "12.3450" };
  await call(base + "/boq", owner.token, {
    currency: "USD",
    expectedRevision: 0,
    operation: randomUUID(),
    items: [{ ...line, description: "Lift door", unit: "each" }],
  });
  await call(base + "/boq/1/approve", reviewer.token, {});
  const order = await call(base + "/work-orders", owner.token, {
    operation: randomUUID(),
    reference: "WO-LIFT",
    contractor: contractor.id,
    contractorRevision: 1,
    package: pack.id,
    revision: 1,
    scope: "Install doors",
    lines: [line],
  });
  assert.deepEqual((await call(url, owner.token)).commitments, [commitments]);
  await call(base + "/work-orders/" + order.id + "/decision", reviewer.token, {
    decision: "issued",
  });
  const [local, imported] = (await call(url, owner.token)).commitments;
  assert.deepEqual(local, commitments);
  assert.equal(imported.currency, "USD");
  assert.equal(imported.committed, "24.69");
  assert.equal(imported.balance, null);
  assert.equal(imported.budget_revision, null);
  await checkBudgetCashFlow(call, base, owner.token, "USD");
  assert.equal(imported.orders[0].reference, "WO-LIFT");
  assert.equal(rows[0].previous_approved_revision, 1);
  assert.equal(rows[2].change_from_approved, null);
  assert.equal(
    (await call(base + "/export", owner.token)).project_budget_reviews.length,
    3,
  );
  await assert.rejects(
    db.query("UPDATE project_budget_proposals SET total=0 WHERE id=$1", [
      first.id,
    ]),
  );
  for (const a of [reviewer, engineer]) {
    await call(base + "/members/" + a.id + "/revoke", owner.token, {});
    await call(url, a.token, undefined, 404);
  }
}
