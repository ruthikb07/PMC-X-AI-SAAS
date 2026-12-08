import assert from "node:assert/strict";

type Call = (
  route: string,
  token?: string,
  body?: unknown,
  expected?: number,
) => Promise<any>;
type Entry = {
  kind: string;
  id: string;
  reference: string;
  currency: string;
  amount: string;
  date: string | null;
  document: string | null;
  documentRevision: number | null;
};
type Balance = {
  currency: string;
  budget: string | null;
  budgetRevision: number | null;
  committed: string;
  certified: string;
  scheduled: string;
  cleared: string;
  outstanding: string;
  unscheduled: string;
};
type Month = {
  month: string;
  currency: string;
  committed: string;
  certified: string;
  scheduled: string;
  cleared: string;
};
type Report = { currencies: Balance[]; periods: Month[]; sources: Entry[] };

export async function checkBudgetCashFlow(
  call: Call,
  base: string,
  token: string,
  extraCurrency: string,
) {
  const url = base + "/cash-flow";
  const report: Report = await call(url, token);
  const inr = report.currencies.find((x) => x.currency === "INR");
  const other = report.currencies.find((x) => x.currency === extraCurrency);
  assert.ok(inr && other);
  assert.deepEqual(
    [inr.budget, inr.budgetRevision, inr.committed],
    ["9007199254740998.19", 3, "0.00"],
  );
  assert.deepEqual(
    [other.budget, other.budgetRevision, other.committed],
    [null, null, "24.69"],
  );
  const picked: Report = await call(url + "?currency=" + extraCurrency, token);
  assert.deepEqual(picked.currencies, [other]);
  assert.ok(picked.sources.every((x) => x.currency === extraCurrency));
  assert.equal(
    picked.sources.find((x) => x.kind === "work_order")?.reference,
    "WO-LIFT",
  );
  assert.equal(report.sources.find((x) => x.kind === "budget")?.date, null);
  await call(url + "?from=2026-13", token, undefined, 400);
  await call(url + "?from=2027-01&to=2026-12", token, undefined, 400);
}

export async function checkCashSettlement(
  call: Call,
  base: string,
  token: string,
  expected: {
    certified: string;
    scheduled: string;
    cleared: string;
    outstanding: string;
    unscheduled: string;
  },
) {
  const report: Report = await call(base + "/cash-flow?currency=INR", token);
  const [inr] = report.currencies;
  assert.ok(inr);
  assert.equal(
    inr.committed,
    "200.00",
    "The INR work-order commitment is counted once regardless of installments.",
  );
  for (const key of Object.keys(expected) as (keyof typeof expected)[])
    assert.equal(inr[key], expected[key], key);
  return report;
}
export async function checkCashFlowSourceDates(
  call: Call,
  base: string,
  token: string,
  certificate: string,
  cheque: string,
  document: string,
) {
  const url = base + "/cash-flow?currency=INR";
  const report: Report = await call(url, token);
  const cert = report.sources.find(
    (s) => s.id === certificate && s.kind === "certificate",
  );
  assert.ok(cert);
  assert.equal(cert.amount, "92.00");
  assert.equal(cert.document, document);
  assert.equal(cert.documentRevision, 1);
  const paid = report.sources.filter((s) => s.kind === "cleared_tranche");
  assert.equal(paid.length, 1);
  assert.deepEqual(
    [
      paid[0].id,
      paid[0].amount,
      paid[0].date,
      paid[0].document,
      paid[0].documentRevision,
    ],
    [cheque, "40.00", "2026-12-04", document, 2],
  );
  const december: Report = await call(url + "&from=2026-12&to=2026-12", token);
  assert.ok(
    december.sources.every((s) => !s.date || s.date.startsWith("2026-12-")),
  );
  assert.equal(
    december.periods.find((s) => s.month === "2026-12")?.cleared,
    "40.00",
  );
  const prior: Report = await call(url + "&from=2026-11&to=2026-11", token);
  assert.ok(prior.periods.every((s) => s.cleared === "0.00"));
  assert.ok(!prior.sources.some((s) => s.kind === "cleared_tranche"));
  assert.deepEqual(
    prior.currencies,
    december.currencies,
    "Date filtering must not change the all-time reconciliation.",
  );
  assert.ok(
    report.sources.every((s) => s.reference !== "UPI-FINAL-12"),
    "A voided tranche must leave the effective report.",
  );
}

export async function checkScheduledOrderCashFlow(
  call: Call,
  base: string,
  token: string,
  id: string,
  firstDue: string,
  lastDue: string,
) {
  const url = base + "/cash-flow?currency=INR";
  const report: Report = await call(url, token);
  const goods = report.sources
    .filter((s) => s.id === id && s.kind === "purchase_delivery")
    .sort((a, b) => a.date!.localeCompare(b.date!));
  assert.deepEqual(
    goods.map((s) => [s.date, s.amount]),
    [
      [firstDue, "2.13"],
      [lastDue, "2.12"],
    ],
  );
  const charges = report.sources.filter(
    (s) => s.id === id && s.kind === "purchase_charges",
  );
  assert.deepEqual(
    charges.map((s) => [s.date, s.amount]),
    [["2099-02-01", "5.35"]],
  );
  const march: Report = await call(url + "&from=2099-03&to=2099-03", token);
  assert.deepEqual(
    march.periods
      .filter((x) => x.committed !== "0.00")
      .map((x) => [x.month, x.committed]),
    [["2099-03", "2.12"]],
  );
}
