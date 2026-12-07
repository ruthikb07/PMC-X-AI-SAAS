import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { imageFixture } from "./image.mjs";

type Account = { id: string; email: string; token: string };
type Call = (
  path: string,
  token?: string,
  body?: unknown,
  status?: number,
) => Promise<any>;

export async function checkCostForecasts(
  call: Call,
  company: string,
  owner: Account,
  field: Account,
  reviewer: Account,
) {
  const { id } = await call(
    "/v1/companies/" + company + "/projects",
    owner.token,
    { name: "Forecast revisions" },
  );
  const base = "/v1/projects/" + id,
    url = base + "/cost-forecasts";
  await call(url, reviewer.token, undefined, 404);
  for (const [user, role] of [
    [field, "engineer"],
    [reviewer, "manager"],
  ] as const) {
    const grant = await call(base + "/invitations", owner.token, {
      email: user.email,
      role,
    });
    await call("/v1/join", user.token, { code: grant.code });
  }
  await call(url, field.token, undefined, 403);
  const code = {
    code: "SITE",
    name: "Site operations",
    description: "Forecasted costs",
    expectedRevision: 0,
    active: true,
    operation: randomUUID(),
  };
  await call(base + "/cost-codes", owner.token, code);
  const voucher = {
    name: "Forecast basis",
    audience: "procurement",
    image: imageFixture("png", 154),
    expectedRevision: 0,
  };
  const doc = await call(base + "/documents", owner.token, voucher);
  const budgets = base + "/budgets";
  await call(budgets + "/limits", owner.token, {
    reviewer: reviewer.id,
    currency: "INR",
    ceiling: "100",
    expectedRevision: 0,
    operation: randomUUID(),
    reason: "Project budget authority",
  });
  const allocation = await call(budgets, owner.token, {
    currency: "INR",
    expectedRevision: 0,
    operation: randomUUID(),
    basis: "Site allocation",
    lines: [{ code: "SITE", revision: 1, amount: "70.50" }],
  });
  await call(budgets + "/" + allocation.id + "/review", reviewer.token, {
    decision: "approved",
    reason: "Allowance reconciled",
    operation: randomUUID(),
  });
  async function spend(amount: string, reference: string) {
    const charge = await call(base + "/expenditures", owner.token, {
      reference,
      operation: randomUUID(),
      incurredOn: "2026-11-30",
      currency: "INR",
      amount,
      code: "SITE",
      codeRevision: 1,
      document: doc.id,
      documentRevision: 1,
      basis: "Work confirmed",
      sourceKind: null,
      sourceId: null,
    });
    await call(
      base + "/expenditures/" + charge.id + "/events",
      reviewer.token,
      {
        action: "post",
        expectedVersion: 0,
        reason: "Checked voucher",
        operation: randomUUID(),
      },
    );
    return charge.id;
  }
  const firstCharge = await spend("40.01", "INV-1");
  const register = () => call(url, reviewer.token);
  async function proposal(
    currency: string,
    version: number,
    etc: string | null,
    docRev = 1,
  ) {
    const result = await register();
    const basis = result.bases.find(
      (b: { currency: string }) => b.currency === currency,
    );
    assert.ok(basis);
    return {
      operation: randomUUID(),
      currency,
      expectedRevision: version,
      basisKey: basis.basisKey,
      assumptions: "Inclusive remaining work",
      document: doc.id,
      documentRevision: docRev,
      lines: [
        {
          code: "SITE",
          revision: 1,
          etc,
          assumption: "Includes remaining contracted work",
        },
      ],
    };
  }
  async function review(
    forecast: string,
    decision: string,
    token = reviewer.token,
    expected = 201,
  ) {
    return call(
      url + "/" + forecast + "/review",
      token,
      {
        operation: randomUUID(),
        decision,
        reason: "Independent source review",
      },
      expected,
    );
  }
  async function get(saved: string) {
    const row = (await register()).forecasts.find(
      (r: { id: string }) => r.id === saved,
    );
    assert.ok(row);
    return row;
  }
  const incomplete = await proposal("INR", 0, null);
  await call(url, field.token, incomplete, 403);
  const first = await call(url, owner.token, incomplete);
  assert.deepEqual(await call(url, owner.token, incomplete), first);
  const missing = await get(first.id);
  assert.deepEqual(
    [missing.etc, missing.eac, missing.variance],
    [null, null, null],
  );
  await review(first.id, "approved", reviewer.token, 409);
  await review(first.id, "returned");
  const complete = await proposal("INR", 1, "59.99");
  const second = await call(url, owner.token, complete);
  await review(second.id, "approved", owner.token, 403);
  const decision = {
    operation: randomUUID(),
    decision: "approved",
    reason: "Verified outstanding costs",
  };
  const decisionUrl = url + "/" + second.id + "/review";
  const receipt = await call(decisionUrl, reviewer.token, decision);
  assert.deepEqual(await call(decisionUrl, reviewer.token, decision), receipt);
  await review(second.id, "returned", reviewer.token, 409);
  const approved = await get(second.id);
  assert.deepEqual(
    [
      approved.budgetRevision,
      approved.budget,
      approved.actual,
      approved.etc,
      approved.eac,
      approved.variance,
    ],
    [1, "70.50", "40.01", "59.99", "100.00", "-29.50"],
  );
  assert.equal(approved.status, "approved");
  assert.deepEqual(
    approved.lines[0].entries.map((e: { id: string }) => e.id),
    [firstCharge],
  );
  assert.equal(approved.documentRevision, 1);
  const stale = await proposal("INR", 2, "0");
  await spend("1.25", "INV-2");
  await call(url, owner.token, stale, 409);
  const fresh = await proposal("INR", 2, "0.00");
  const third = await call(url, owner.token, fresh);
  assert.deepEqual(
    [(await get(third.id)).etc, (await get(third.id)).eac],
    ["0.00", "41.26"],
  );
  await spend("0.01", "INV-3");
  await review(third.id, "approved", reviewer.token, 409);
  await review(third.id, "returned");
  await call(base + "/documents", owner.token, {
    ...voucher,
    image: imageFixture("png", 155),
    expectedRevision: 1,
  });
  assert.deepEqual(await get(second.id), approved);
  const foreign = await proposal("USD", 0, "9007199254740992.99", 2);
  const usd = await call(url, owner.token, foreign);
  await review(usd.id, "approved");
  const separate = await get(usd.id);
  assert.equal(separate.revision, 1);
  assert.deepEqual(
    [separate.budget, separate.actual, separate.eac, separate.variance],
    [null, "0.00", "9007199254740992.99", null],
  );
  assert.equal((await get(second.id)).currency, "INR");
  for (const user of [reviewer, field]) {
    await call(base + "/members/" + user.id + "/revoke", owner.token, {});
    await call(url, user.token, undefined, 404);
  }
}
