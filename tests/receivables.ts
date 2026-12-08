import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import type { Pool } from "pg";
import { imageFixture } from "./image.mjs";
import { checkCustomerReceipts } from "./customer-receipts.ts";
type Account = { id: string; email: string; token: string };
type Call = (
  path: string,
  token?: string,
  body?: unknown,
  expected?: number,
) => Promise<any>;
export async function checkReceivables(
  call: Call,
  origin: string,
  company: string,
  owner: Account,
  field: Account,
  reviewer: Account,
  db: Pool,
) {
  const project = async (name: string) =>
    "/v1/projects/" +
    (
      await call("/v1/companies/" + company + "/projects", owner.token, {
        name,
      })
    ).id;
  const base = await project("Customer invoice checks"),
    foreign = await project("Independent customer ledger"),
    url = base + "/receivables";
  const key = () => randomUUID();
  await call(url, "", undefined, 401);
  await call(url, reviewer.token, undefined, 404);
  for (const [account, role] of [
    [field, "engineer"],
    [reviewer, "manager"],
  ] as const) {
    const invite = await call(base + "/invitations", owner.token, {
      email: account.email,
      role,
    });
    await call("/v1/join", account.token, { code: invite.code });
  }
  const party = {
    code: "CL-01",
    name: "Construction client",
    operation: key(),
  };
  await call(url, field.token, undefined, 403);
  await call(url + "/customers", field.token, party, 403);
  const customer = await call(url + "/customers", owner.token, party);
  assert.deepEqual(
    await call(url + "/customers", owner.token, party),
    customer,
  );
  await call(
    url + "/customers",
    owner.token,
    { ...party, operation: key() },
    409,
  );
  const other = await call(
    foreign + "/receivables/customers",
    owner.token,
    party,
  );
  const issue = (path: string, expectedRevision: number, seed: number) =>
    call(path + "/documents", owner.token, {
      name: "Client invoice evidence",
      expectedRevision,
      audience: "procurement",
      image: imageFixture("png", seed),
    });
  const doc = await issue(base, 0, 127),
    otherDoc = await issue(foreign, 0, 129);
  const form = {
    customer: customer.id,
    operation: key(),
    reference: "CLIENT-01",
    issuedOn: "2025-01-15",
    dueOn: "2025-02-15",
    currency: "INR",
    net: "9007199254740993.47",
    tax: "0.54",
    document: doc.id,
    documentRevision: 1,
    basis: "Issued progress invoice",
    replaces: null,
  };
  await call(url, field.token, form, 403);
  await call(url, owner.token, { ...form, document: otherDoc.id }, 409);
  await call(url, owner.token, { ...form, customer: other.id }, 400);
  await call(url, owner.token, { ...form, dueOn: "2025-01-01" }, 400);
  const first = await call(url, owner.token, form);
  assert.deepEqual(await call(url, owner.token, form), first);
  await call(url, owner.token, { ...form, net: "5" }, 409);
  await call(
    url,
    owner.token,
    { ...form, reference: "client-01", operation: key() },
    409,
  );
  const event = (action: string, version: number) => ({
    action,
    expectedVersion: version,
    reason: "Source reconciliation for " + action,
    operation: key(),
  });
  const path = (id: string) => url + "/" + id + "/events";
  await call(path(first.id), owner.token, event("post", 0), 403);
  assert.deepEqual((await call(url, owner.token)).totals, []);
  await issue(base, 1, 130);
  await call(path(first.id), reviewer.token, event("post", 0), 409);
  await call(path(first.id), reviewer.token, event("return", 0));
  const correction = {
    ...form,
    replaces: first.id,
    documentRevision: 2,
    basis: "Replace original with issued revision two",
  };
  const concurrent = await Promise.all(
    [1, 2].map(() =>
      fetch(origin + url, {
        method: "POST",
        headers: {
          Origin: origin,
          Authorization: "Bearer " + owner.token,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ ...correction, operation: key() }),
      }),
    ),
  );
  assert.deepEqual(concurrent.map((r) => r.status).sort(), [201, 409]);
  const second = await concurrent.find((r) => r.ok)!.json();
  const post = event("post", 0);
  const recorded = await call(path(second.id), reviewer.token, post);
  assert.deepEqual(await call(path(second.id), reviewer.token, post), recorded);
  await call(path(second.id), reviewer.token, event("return", 0), 409);
  const totals = [
    {
      currency: "INR",
      net: "9007199254740993.47",
      tax: "0.54",
      gross: "9007199254740994.01",
    },
  ];
  let book = await call(url, owner.token);
  assert.deepEqual(book.totals, totals);
  assert.deepEqual(
    book.entries.map((i: any) => [
      i.id,
      i.revision,
      i.status,
      i.documentRevision,
      i.latest,
    ]),
    [
      [second.id, 2, "posted", 2, true],
      [first.id, 1, "returned", 1, false],
    ],
  );
  const usd = await call(url, owner.token, {
    ...correction,
    replaces: null,
    reference: "CLIENT-USD",
    currency: "USD",
    net: "200",
    tax: "20",
    operation: key(),
  });
  await call(path(usd.id), reviewer.token, event("post", 0));
  const withUsd = [
    ...totals,
    { currency: "USD", net: "200.00", tax: "20.00", gross: "220.00" },
  ];
  await call(path(second.id), owner.token, event("request_reversal", 1));
  await call(path(second.id), owner.token, event("reverse", 2), 403);
  assert.deepEqual((await call(url, owner.token)).totals, withUsd);
  await call(path(second.id), reviewer.token, event("decline_reversal", 2));
  await call(path(second.id), reviewer.token, event("request_reversal", 3));
  await call(path(second.id), owner.token, event("reverse", 4));
  book = await call(url, owner.token);
  assert.deepEqual(book.totals, withUsd.slice(1));
  assert.equal(
    book.entries.find((x: any) => x.id === second.id).events.length,
    5,
  );
  const exported = await call(base + "/export", owner.token);
  assert.equal(exported.customer_invoice_events.length, 7);
  assert.equal(
    exported.audit.filter((e: any) => e.action === "customer_invoice.post")
      .length,
    2,
  );
  assert.equal(
    (await call(foreign + "/receivables", owner.token)).entries.length,
    0,
  );
  await assert.rejects(
    db.query("UPDATE customer_invoices SET tax=0 WHERE id=$1", [first.id]),
  );
  await assert.rejects(
    db.query("DELETE FROM customer_invoice_events WHERE invoice_id=$1", [
      second.id,
    ]),
  );
  await checkCustomerReceipts(
    call,
    origin,
    base,
    owner.token,
    reviewer.token,
    field.token,
    customer.id,
    usd.id,
    doc.id,
    form,
    db,
  );
  for (const a of [field, reviewer]) {
    await call(base + "/members/" + a.id + "/revoke", owner.token, {});
    await call(url, a.token, undefined, 404);
  }
}
