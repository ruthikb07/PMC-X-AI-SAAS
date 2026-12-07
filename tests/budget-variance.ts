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
type Amounts = {
  budget: string | null;
  actual: string;
  variance: string | null;
};
type Line = Amounts & {
  code: string;
  entries: {
    id: string;
    amount: string;
    reference: string;
    codeRevision: number;
    codeName: string;
  }[];
};
type Currency = Amounts & {
  currency: string;
  budgetRevision: number | null;
  lines: Line[];
};

export async function checkBudgetVariance(
  call: Call,
  company: string,
  owner: Account,
  field: Account,
  manager: Account,
) {
  const { id: project } = await call(
    "/v1/companies/" + company + "/projects",
    owner.token,
    { name: "Budget variance acceptance" },
  );
  const base = "/v1/projects/" + project;
  const budgets = base + "/budgets";
  const expenses = base + "/expenditures";
  await call(budgets, manager.token, undefined, 404);
  for (const [account, role] of [
    [manager, "manager"],
    [field, "engineer"],
  ] as const) {
    const invitation = await call(base + "/invitations", owner.token, {
      email: account.email,
      role,
    });
    await call("/v1/join", account.token, { code: invitation.code });
  }
  await call(budgets, field.token, undefined, 403);
  async function snapshot(): Promise<Currency[]> {
    const { variance } = await call(budgets, manager.token);
    assert.ok(Number.isFinite(Date.parse(variance.asOf)));
    return variance.currencies;
  }
  function amounts(
    row: Amounts,
    budget: string | null,
    actual: string,
    variance: string | null,
  ) {
    assert.deepEqual(
      [row.budget, row.actual, row.variance],
      [budget, actual, variance],
    );
  }
  function line(group: Currency, code: string) {
    const match = group.lines.find((item) => item.code === code);
    assert.ok(match, "Expected variance for " + code);
    return match;
  }
  const code = {
    active: true,
    description: "Variance verification",
    expectedRevision: 0,
  };
  for (const [key, name] of [
    ["LAB", "Laboratory"],
    ["OPS", "Operations"],
    ["UNPLAN", "Unplanned charges"],
  ]) {
    await call(base + "/cost-codes", owner.token, {
      ...code,
      code: key,
      name,
      operation: randomUUID(),
    });
  }
  const document = await call(base + "/documents", owner.token, {
    name: "Commercial voucher",
    audience: "procurement",
    image: imageFixture("png", 202),
    expectedRevision: 0,
  });
  assert.deepEqual(await snapshot(), []);
  await call(budgets + "/limits", owner.token, {
    reviewer: manager.id,
    currency: "INR",
    ceiling: "9007199254740999.00",
    expectedRevision: 0,
    operation: randomUUID(),
    reason: "Independent commercial review",
  });
  const proposal = {
    currency: "INR",
    expectedRevision: 0,
    basis: "Approved lab and operating allowances",
    lines: [
      { code: "LAB", revision: 1, amount: "9007199254740992.21" },
      { code: "OPS", revision: 1, amount: "3.50" },
    ],
  };
  const first = await call(budgets, owner.token, {
    ...proposal,
    operation: randomUUID(),
  });
  assert.deepEqual(await snapshot(), []);
  await call(budgets + "/" + first.id + "/review", manager.token, {
    decision: "approved",
    reason: "Reviewed cost allowances",
    operation: randomUUID(),
  });
  const [initial] = await snapshot();
  amounts(initial, "9007199254740995.71", "0.00", "9007199254740995.71");
  assert.deepEqual(line(initial, "OPS").entries, []);
  async function enter(
    code: string,
    revision: number,
    reference: string,
    currency: string,
    amount: string,
  ) {
    return call(expenses, owner.token, {
      code,
      codeRevision: revision,
      reference,
      currency,
      amount,
      incurredOn: "2026-11-30",
      basis: "Charge per voucher",
      document: document.id,
      documentRevision: 1,
      sourceKind: null,
      sourceId: null,
      operation: randomUUID(),
    });
  }
  async function event(
    id: string,
    action: string,
    expectedVersion: number,
    account = manager,
  ) {
    return call(expenses + "/" + id + "/events", account.token, {
      action,
      expectedVersion,
      reason: "Reviewed supporting voucher",
      operation: randomUUID(),
    });
  }
  const old = await enter("LAB", 1, "LAB-01", "INR", "9007199254740992.19");
  amounts(
    (await snapshot())[0],
    "9007199254740995.71",
    "0.00",
    "9007199254740995.71",
  );
  await event(old.id, "post", 0);
  await call(base + "/cost-codes", owner.token, {
    ...code,
    code: "LAB",
    name: "Site testing",
    expectedRevision: 1,
    operation: randomUUID(),
  });
  const recent = await enter("LAB", 2, "LAB-02", "INR", "0.03");
  await event(recent.id, "post", 0);
  const extra = await enter("UNPLAN", 1, "INC-01", "INR", "7.49");
  await event(extra.id, "post", 0);
  const usd = await enter("LAB", 2, "USD-01", "USD", "5.21");
  await event(usd.id, "post", 0);
  const submitted = await call(budgets, owner.token, {
    ...proposal,
    expectedRevision: 1,
    lines: [{ code: "LAB", revision: 2, amount: "80.00" }],
    operation: randomUUID(),
  });
  await event(old.id, "request_reversal", 1, owner);
  const groups = await snapshot();
  assert.deepEqual(groups.map((group) => group.currency).sort(), [
    "INR",
    "USD",
  ]);
  const inr = groups.find((group) => group.currency === "INR")!;
  const foreign = groups.find((group) => group.currency === "USD")!;
  assert.equal(inr.budgetRevision, 1);
  amounts(inr, "9007199254740995.71", "9007199254740999.71", "-4.00");
  amounts(
    line(inr, "LAB"),
    "9007199254740992.21",
    "9007199254740992.22",
    "-0.01",
  );
  amounts(line(inr, "OPS"), "3.50", "0.00", "3.50");
  amounts(line(inr, "UNPLAN"), null, "7.49", null);
  assert.deepEqual(
    line(inr, "LAB")
      .entries.map((e) => [e.reference, e.codeRevision, e.codeName, e.amount])
      .sort(),
    [
      ["LAB-01", 1, "Laboratory", "9007199254740992.19"],
      ["LAB-02", 2, "Site testing", "0.03"],
    ],
  );
  assert.equal(foreign.budgetRevision, null);
  amounts(foreign, null, "5.21", null);
  amounts(line(foreign, "LAB"), null, "5.21", null);
  await event(old.id, "reverse", 2);
  const adjusted = (await snapshot()).find(
    (group) => group.currency === "INR",
  )!;
  amounts(adjusted, "9007199254740995.71", "7.52", "9007199254740988.19");
  assert.deepEqual(
    line(adjusted, "LAB").entries.map((e) => e.id),
    [recent.id],
  );
  await call(budgets + "/" + submitted.id + "/review", manager.token, {
    decision: "approved",
    reason: "Approve updated site testing allowance",
    operation: randomUUID(),
  });
  const updated = (await snapshot()).find((group) => group.currency === "INR")!;
  assert.equal(updated.budgetRevision, 2);
  amounts(updated, "80.00", "7.52", "72.48");
  assert.ok(!updated.lines.some((row) => row.code === "OPS"));
  for (const account of [manager, field]) {
    await call(base + "/members/" + account.id + "/revoke", owner.token, {});
    await call(budgets, account.token, undefined, 404);
  }
}
