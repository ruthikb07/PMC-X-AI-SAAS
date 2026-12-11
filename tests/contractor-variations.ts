import { checkVariationControls } from "./variation-controls.ts";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { imageFixture } from "./image.mjs";

type Account = { id: string; token: string; email: string };
type Call = (
  route: string,
  token?: string,
  body?: unknown,
  expected?: number,
) => Promise<any>;

export async function checkContractorVariations(
  call: Call,
  company: string,
  owner: Account,
  field: Account,
  reviewer: Account,
) {
  const project = await call(
    "/v1/companies/" + company + "/projects",
    owner.token,
    { name: "Prospective variation pricing" },
  );
  const base = "/v1/projects/" + project.id;
  const url = base + "/variations";
  await call(url, reviewer.token, undefined, 404);
  for (const [user, role] of [
    [reviewer, "manager"],
    [field, "engineer"],
  ] as const) {
    const invitation = await call(base + "/invitations", owner.token, {
      email: user.email,
      role,
    });
    await call("/v1/join", user.token, { code: invitation.code });
  }
  await call(url, field.token, undefined, 403);
  const create = (path: string, data: object) =>
    call(base + path, owner.token, data);
  const pack = await create("/dimensions/packages", { name: "Cladding" });
  const loc = await create("/dimensions/locations", { name: "Facade" });
  const task = await create("/tasks", {
    name: "Install panels",
    assignee: field.id,
    package_id: pack.id,
    location_id: loc.id,
    planned: "7",
    unit: "each",
    due: "2026-12-18",
  });
  const line = {
    code: "PANEL",
    description: "Cladding panels",
    quantity: "7",
    rate: "10",
    unit: "each",
  };
  await create("/boq", {
    currency: "INR",
    expectedRevision: 0,
    operation: randomUUID(),
    items: [line],
  });
  await call(base + "/boq/1/approve", reviewer.token, {});
  const contractor = await create("/contractors", {
    code: "CLAD",
    name: "Facade Works",
    trade: "Cladding",
    expectedRevision: 0,
    active: true,
    operation: randomUUID(),
  });
  const order = await create("/work-orders", {
    operation: randomUUID(),
    reference: "WO-PANEL",
    contractor: contractor.id,
    contractorRevision: 1,
    package: pack.id,
    revision: 1,
    scope: "Install panels",
    lines: [{ code: line.code, quantity: "5", rate: "10" }],
  });
  await create("/work-orders/" + order.id + "/decision", {
    decision: "issued",
  });
  const report = await call(base + "/reports", field.token, {
    operation: randomUUID(),
    work_date: "2026-12-06",
    task_id: task.id,
    quantity: "6",
    notes: "Observed installed panels",
    photo: imageFixture(),
  });
  await create("/reports/" + report.id + "/review", {
    decision: "approved",
    version: 1,
  });
  const measurement = await call(base + "/measurements", field.token, {
    report: report.id,
    revision: 1,
    code: line.code,
    quantity: "6",
    particulars: "Measured six installed panels",
    operation: randomUUID(),
  });
  await create("/measurements/" + measurement.id + "/review", {
    decision: "approved",
  });
  const bill = (reference: string, quantity: string) =>
    create("/contractor-bills", {
      operation: randomUUID(),
      reference,
      order: order.id,
      note: "Allocated measured panels",
      allocations: [{ measurement: measurement.id, quantity }],
    });
  const decideBill = (id: string, decision: string, expected = 201) =>
    call(
      base + "/contractor-bills/" + id + "/review",
      reviewer.token,
      { decision, reason: "Checked measured panels" },
      expected,
    );
  const prior = await bill("RA-FIRST", "2");
  await decideBill(prior.id, "accepted");
  const stale = await bill("RA-BEFORE-VARIATION", "1");
  const doc = await create("/documents", {
    name: "Issued change instruction",
    audience: "procurement",
    image: imageFixture("png", 176),
    expectedRevision: 0,
  });
  const register = () => call(url, owner.token);
  const version = (await register()).orders.find(
    (x: { id: string }) => x.id === order.id,
  ).version;
  const proposed = {
    operation: randomUUID(),
    reference: "VO-PANEL",
    order: order.id,
    expectedVersion: version,
    scope: "Increase order to six panels and revise the unbilled rate",
    document: doc.id,
    documentRevision: 1,
    lines: [{ code: line.code, quantityDelta: "1", rateDelta: "2" }],
  };
  const preview = (quantityDelta: string, rateDelta: string, expected = 201) =>
    call(
      url + "/preview",
      owner.token,
      {
        order: order.id,
        expectedVersion: version,
        lines: [{ code: line.code, quantityDelta, rateDelta }],
      },
      expected,
    );
  await preview("3", "0", 409);
  await preview("-4", "0", 409);
  const reduction = await preview("-3", "0");
  assert.equal(reduction.amountDelta, "-30.00");
  const quote = await preview("1", "2");
  assert.equal(quote.amountDelta, "18.00");
  await call(
    url,
    owner.token,
    { ...proposed, quoteToken: "0".repeat(64) },
    409,
  );
  const submission = { ...proposed, quoteToken: quote.quoteToken };
  const submitted = await call(url, owner.token, submission);
  assert.deepEqual(await call(url, owner.token, submission), submitted);
  await call(
    url,
    owner.token,
    { ...proposed, scope: "Changed on replay" },
    409,
  );
  const grant = (ceiling: string, expectedRevision: number) =>
    create("/variations/limits", {
      reviewer: reviewer.id,
      currency: "INR",
      ceiling,
      expectedRevision,
      operation: randomUUID(),
      reason: "Delegated commercial approval",
    });
  const commitments = async () =>
    (await call(base + "/budgets", owner.token)).commitments.find(
      (x: { currency: string }) => x.currency === "INR",
    ).committed;
  assert.equal(await commitments(), "50.00");
  const decision = {
    operation: randomUUID(),
    decision: "approved",
    reason: "Checked against issued change and measured work",
  };
  const review = url + "/" + submitted.id + "/review";
  await call(review, owner.token, decision, 403);
  await grant("17.99", 0);
  await call(review, reviewer.token, decision, 403);
  await grant("100", 1);
  const approved = await call(review, reviewer.token, decision);
  assert.deepEqual(await call(review, reviewer.token, decision), approved);
  assert.equal(await commitments(), "68.00");
  await decideBill(stale.id, "accepted", 409);
  await decideBill(stale.id, "returned");
  const finalBill = await bill("RA-AFTER-VARIATION", "4");
  await decideBill(finalBill.id, "accepted");
  const history = (await call(base + "/contractor-bills", owner.token)).bills;
  assert.equal(
    history.find((x: { id: string }) => x.id === prior.id).current_gross,
    "20.00",
  );
  assert.equal(
    history.find((x: { id: string }) => x.id === finalBill.id).current_gross,
    "48.00",
  );
  assert.equal(
    history.find((x: { id: string }) => x.id === finalBill.id).cumulative_gross,
    "68.00",
  );
  const terms = (await register()).variations.find(
    (x: { id: string }) => x.id === submitted.id,
  );
  assert.equal(terms.status, "approved");
  assert.equal(terms.amountDelta, "18.00");
  assert.equal(terms.documentRevision, 1);
  const original = (await register()).orders.find(
    (x: { id: string }) => x.id === order.id,
  );
  assert.deepEqual(
    [original.originalAmount, original.amount, original.version],
    ["50.00", "68.00", 1],
  );
  for (const previous of [finalBill, prior]) {
    const route = "/contractor-bills/" + previous.id + "/reversals";
    const reversal = await create(route, {
      operation: randomUUID(),
      reason: "Reconcile original bills into one remeasurement",
    });
    await call(base + route + "/" + reversal.id + "/review", reviewer.token, {
      decision: "reversed",
      reason: "Original allocation released for remeasurement",
    });
  }
  const replacement = await bill("RA-CROSS-RATES", "6");
  await decideBill(replacement.id, "accepted");
  const revised = (
    await call(base + "/contractor-bills", owner.token)
  ).bills.find((x: { id: string }) => x.id === replacement.id);
  assert.equal(revised.current_gross, "68.00");
  assert.deepEqual(
    revised.allocations[0].pricingLegs.map(
      (l: { quantity: string; rate: string; amount: string }) => [
        l.quantity,
        l.rate,
        l.amount,
      ],
    ),
    [
      ["2.000", "10.0000", "20.00"],
      ["4.000", "12.0000", "48.00"],
    ],
  );
  await call(base + "/members/" + field.id + "/revoke", owner.token, {});
  await checkVariationControls(call, base, owner, reviewer, order.id, doc.id);
  await call(base + "/members/" + reviewer.id + "/revoke", owner.token, {});
  await call(url, reviewer.token, undefined, 404);
}
