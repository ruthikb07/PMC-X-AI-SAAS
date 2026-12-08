import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import type { Pool } from "pg";
type Call = (
  path: string,
  token?: string,
  body?: unknown,
  status?: number,
) => Promise<any>;
export async function checkCustomerReceipts(
  call: Call,
  origin: string,
  base: string,
  owner: string,
  manager: string,
  field: string,
  customer: string,
  invoice: string,
  document: string,
  template: Record<string, unknown>,
  db: Pool,
) {
  const url = base + "/customer-receipts",
    invoices = base + "/receivables",
    key = randomUUID;
  const second = await call(invoices, owner, {
    ...template,
    operation: key(),
    reference: "SPLIT-USD",
    net: "50",
    tax: "0",
    currency: "USD",
    documentRevision: 2,
  });
  const post = (action: string, expectedVersion = 0) => ({
    operation: key(),
    action,
    expectedVersion,
    reason: "Verified bank allocation",
  });
  await call(invoices + "/" + second.id + "/events", manager, post("post"));
  const body = {
    operation: key(),
    customer,
    currency: "USD",
    amount: "220.75",
    reference: "WIRE-425",
    receivedOn: "2025-02-16",
    document,
    documentRevision: 2,
    allocations: [
      { invoice, amount: "200.50" },
      { invoice: second.id, amount: "20.25" },
    ],
  };
  await call(url, field, undefined, 403);
  await call(url, field, body, 403);
  await call(url, owner, { ...body, currency: "INR" }, 409);
  await call(url, owner, { ...body, documentRevision: 1 }, 409);
  await call(url, owner, { ...body, amount: "221.00" }, 400);
  await call(
    url,
    owner,
    { ...body, allocations: [body.allocations[0], body.allocations[0]] },
    400,
  );
  const competing = [
    body,
    { ...body, reference: "WIRE-426", operation: key() },
  ];
  const attempts = await Promise.all(
    competing.map((b) =>
      fetch(origin + url, {
        method: "POST",
        headers: {
          Origin: origin,
          Authorization: "Bearer " + owner,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(b),
      }),
    ),
  );
  assert.deepEqual(attempts.map((r) => r.status).sort(), [201, 409]);
  const saved = await attempts.find((r) => r.ok)!.json();
  const winning = competing[attempts.findIndex((r) => r.ok)];
  assert.deepEqual(await call(url, owner, winning), saved);
  await call(url, owner, { ...winning, reference: "CHANGED-RETRY" }, 409);
  const get = () => call(url, owner);
  const exists = (b: any) => b.balances.find((x: any) => x.id === invoice);
  let book = await get(),
    line = exists(book);
  assert.deepEqual(
    [line.gross, line.pending, line.cleared, line.outstanding, line.available],
    ["220.00", "200.50", "0.00", "220.00", "19.50"],
  );
  const path = url + "/" + saved.id + "/events",
    review = (action: string, version: number, date: string | null = null) => ({
      ...post(action, version),
      settledOn: date,
    });
  await call(
    invoices + "/" + invoice + "/events",
    owner,
    post("request_reversal", 1),
    409,
  );
  await call(path, owner, review("clear", 0, "2025-03-01"), 403);
  await call(path, manager, review("clear", 0, "2025-02-15"), 400);
  const clearance = review("clear", 0, "2025-03-01");
  const record = await call(path, manager, clearance);
  assert.deepEqual(await call(path, manager, clearance), record);
  book = await get();
  line = exists(book);
  assert.deepEqual(
    [line.pending, line.cleared, line.outstanding, line.available],
    ["0.00", "200.50", "19.50", "19.50"],
  );
  assert.equal(book.entries[0].allocations.length, 2);
  const report = () => call(base + "/cash-flow?currency=USD", owner);
  let cf = await report(),
    total = cf.currencies[0];
  assert.deepEqual(
    [total.expectedCollections, total.received, total.netCleared],
    ["49.25", "220.75", "220.75"],
  );
  assert.equal(
    cf.periods.find((m: any) => m.month === "2025-03").received,
    "220.75",
  );
  assert.equal(
    cf.periods.find((m: any) => m.month === "2025-02").expectedCollections,
    "49.25",
  );
  assert.equal(
    cf.sources.find((s: any) => s.kind === "customer_receipt").documentRevision,
    2,
  );
  const remaining = {
    ...body,
    amount: "19.50",
    reference: "WIRE-LAST",
    allocations: [{ invoice, amount: "19.50" }],
    operation: key(),
  };
  const final = await call(url, owner, remaining);
  assert.deepEqual(await call(url, owner, remaining), final);
  await call(
    url,
    owner,
    { ...remaining, operation: key(), reference: "wire-last" },
    409,
  );
  await call(url + "/" + final.id + "/events", manager, review("return", 0));
  await call(path, owner, review("request_void", 1));
  await call(path, owner, review("void", 2), 403);
  assert.equal((await report()).currencies[0].received, "220.75");
  await call(path, manager, review("decline_void", 2));
  await call(path, manager, review("request_void", 3));
  await call(path, owner, review("void", 4));
  cf = await report();
  assert.deepEqual(
    [cf.currencies[0].expectedCollections, cf.currencies[0].received],
    ["270.00", "0.00"],
  );
  assert.equal(exists(await get()).available, "220.00");
  assert.ok(!cf.sources.some((s: any) => s.kind === "customer_receipt"));
  await call(
    invoices + "/" + invoice + "/events",
    owner,
    post("request_reversal", 1),
  );
  await assert.rejects(
    db.query("DELETE FROM customer_receipts WHERE id=$1", [saved.id]),
  );
  const exported = await call(base + "/export", owner);
  assert.equal(exported.customer_receipts.length, 2);
  assert.equal(exported.customer_receipt_events.length, 6);
}
