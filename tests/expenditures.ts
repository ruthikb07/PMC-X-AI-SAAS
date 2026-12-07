import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import type { Pool } from "pg";
import { imageFixture } from "./image.mjs";

type Account = { id: string; email: string; token: string };
type Call = (
  path: string,
  token?: string,
  body?: unknown,
  status?: number,
) => Promise<any>;

export async function checkContractorExpenditure(
  call: Call,
  origin: string,
  base: string,
  owner: Account,
  reviewer: Account,
  acceptedBill: string,
) {
  const url = base + "/expenditures";
  const register = await call(url, owner.token);
  const bill = register.sources.find(
    (s: { kind: string; id: string }) =>
      s.kind === "contractor_bill" && s.id === acceptedBill,
  );
  assert.ok(bill, "The accepted bill is available for expense recognition");
  assert.equal(bill.amount, "50.00");
  const doc = await call(base + "/documents", owner.token, {
    name: "External contractor charge voucher",
    expectedRevision: 0,
    audience: "procurement",
    image: imageFixture("png", 216),
  });
  await call(base + "/cost-codes", owner.token, {
    operation: randomUUID(),
    code: "SUB",
    name: "Subcontract works",
    description: "Measured contractor work",
    expectedRevision: 0,
    active: true,
  });
  const recognition = {
    reference: "CERT-51",
    incurredOn: "2026-11-30",
    code: "SUB",
    codeRevision: 1,
    currency: bill.currency,
    amount: bill.amount,
    document: doc.id,
    documentRevision: 1,
    sourceKind: "contractor_bill",
    sourceId: acceptedBill,
    basis: "Independent review of external charge",
    operation: randomUUID(),
  };
  await call(url, owner.token, { ...recognition, amount: "42.75" }, 409);
  await call(url, owner.token, { ...recognition, currency: "USD" }, 409);
  const attempts = await Promise.all(
    ["CERT-51A", "CERT-51B"].map((reference) =>
      fetch(origin + url, {
        method: "POST",
        headers: {
          Origin: origin,
          "Content-Type": "application/json",
          Authorization: "Bearer " + owner.token,
        },
        body: JSON.stringify({
          ...recognition,
          reference,
          operation: randomUUID(),
        }),
      }),
    ),
  );
  assert.deepEqual(attempts.map((r) => r.status).sort(), [201, 409]);
  const accepted = await attempts.find((r) => r.ok)!.json();
  await call(url + "/" + accepted.id + "/events", reviewer.token, {
    operation: randomUUID(),
    expectedVersion: 0,
    action: "post",
    reason: "Recognize accepted gross work independently",
  });
  const after = await call(url, owner.token);
  const current = after.entries.find(
    (e: { id: string }) => e.id === accepted.id,
  );
  assert.equal(current.sourceReference, bill.reference);
  assert.equal(current.sourceId, bill.id);
  assert.equal(current.amount, bill.amount);
  assert.equal(current.status, "posted");
  assert.equal(
    after.sources.some((s: { id: string }) => s.id === acceptedBill),
    false,
  );
}

export async function checkExpenditures(
  call: Call,
  origin: string,
  company: string,
  owner: Account,
  engineer: Account,
  manager: Account,
  db: Pool,
) {
  const makeProject = async (name: string) =>
    "/v1/projects/" +
    (
      await call("/v1/companies/" + company + "/projects", owner.token, {
        name,
      })
    ).id;
  const base = await makeProject("Office expenditure acceptance");
  const foreign = await makeProject("Separate commercial evidence");
  const url = base + "/expenditures";
  await call(url, manager.token, undefined, 404);
  for (const [account, role] of [
    [engineer, "engineer"],
    [manager, "manager"],
  ] as const) {
    const grant = await call(base + "/invitations", owner.token, {
      email: account.email,
      role,
    });
    await call("/v1/join", account.token, { code: grant.code });
  }
  await call(url, "", undefined, 401);
  await call(url, engineer.token, undefined, 403);
  const code = {
    code: "LAB",
    name: "Lab fees",
    description: "Site testing charges",
    active: true,
    expectedRevision: 0,
    operation: randomUUID(),
  };
  await call(base + "/cost-codes", owner.token, code);
  const original = imageFixture("png", 214);
  const evidence = {
    name: "Test laboratory charge voucher",
    audience: "procurement",
    image: original,
    expectedRevision: 0,
  };
  const document = await call(base + "/documents", owner.token, evidence);
  const otherDocument = await call(
    foreign + "/documents",
    owner.token,
    evidence,
  );
  const entry = {
    operation: randomUUID(),
    reference: "LAB-CH-51",
    incurredOn: "2026-11-30",
    code: code.code,
    codeRevision: 1,
    amount: "9007199254740992.19",
    currency: "INR",
    document: document.id,
    documentRevision: 1,
    basis: "Lab work booked on external voucher",
    sourceKind: null,
    sourceId: null,
  };
  await call(url, engineer.token, entry, 403);
  await call(url, owner.token, { ...entry, amount: "0" }, 400);
  await call(url, owner.token, { ...entry, amount: "10.005" }, 400);
  await call(url, owner.token, { ...entry, document: otherDocument.id }, 409);
  await call(url, owner.token, { ...entry, codeRevision: 2 }, 409);
  const first = await call(url, owner.token, entry);
  assert.deepEqual(await call(url, owner.token, entry), first);
  await call(url, owner.token, { ...entry, amount: "99.99" }, 409);
  await call(url, manager.token, { ...entry, operation: randomUUID() }, 409);
  const status = async (id: string) =>
    (await call(url, owner.token)).entries.find(
      (item: { id: string }) => item.id === id,
    );
  const recognized = async (currency: string) => {
    const { totals } = await call(url, manager.token);
    return (
      totals.find((v: { currency: string }) => v.currency === currency)
        ?.amount ?? "0.00"
    );
  };
  assert.equal((await status(first.id)).status, "submitted");
  assert.equal(await recognized("INR"), "0.00");
  const endpoint = url + "/" + first.id + "/events";
  const event = (action: string, expectedVersion: number, reason: string) => ({
    action,
    expectedVersion,
    reason,
    operation: randomUUID(),
  });
  const post = event("post", 0, "Checked original laboratory voucher");
  await call(endpoint, owner.token, post, 403);
  await call(endpoint, engineer.token, post, 403);
  const posted = await call(endpoint, manager.token, post);
  assert.deepEqual(await call(endpoint, manager.token, post), posted);
  assert.equal(await recognized("INR"), entry.amount);

  // Both requests are valid individually. Only one may reserve the reference.
  const competingEntry = { ...entry, reference: "LAB-CH-52", amount: "0.61" };
  const attempts = await Promise.all(
    [owner, manager].map((account) =>
      fetch(origin + url, {
        method: "POST",
        headers: {
          Origin: origin,
          "Content-Type": "application/json",
          Authorization: "Bearer " + account.token,
        },
        body: JSON.stringify({ ...competingEntry, operation: randomUUID() }),
      }),
    ),
  );
  assert.deepEqual(attempts.map((r) => r.status).sort(), [201, 409]);
  const winner = attempts.findIndex((r) => r.status === 201);
  const second = await attempts[winner].json();
  await call(
    url + "/" + second.id + "/events",
    (winner === 0 ? manager : owner).token,
    event("post", 0, "Checked second voucher"),
  );
  assert.equal(await recognized("INR"), "9007199254740992.80");
  const usd = await call(url, owner.token, {
    ...entry,
    currency: "USD",
    amount: "11.08",
    reference: "LAB-US-01",
    operation: randomUUID(),
  });
  await call(
    url + "/" + usd.id + "/events",
    manager.token,
    event("post", 0, "External USD charge"),
  );
  assert.equal(await recognized("INR"), "9007199254740992.80");
  assert.equal(await recognized("USD"), "11.08");

  const request = event("request_reversal", 1, "Original voucher credited");
  await call(endpoint, owner.token, request);
  const firstDecision = event("reverse", 2, "Checked credit");
  await call(endpoint, owner.token, firstDecision, 403);
  assert.equal(await recognized("INR"), "9007199254740992.80");
  await call(
    endpoint,
    manager.token,
    event("decline_reversal", 2, "Credit confirmation pending"),
  );
  assert.equal((await status(first.id)).status, "posted");
  await call(
    endpoint,
    owner.token,
    event("request_reversal", 3, "Credit confirmation received"),
  );
  await call(endpoint, manager.token, firstDecision, 409);
  const reverse = event("reverse", 4, "Matched confirmed credit to voucher");
  const reversed = await call(endpoint, manager.token, reverse);
  assert.deepEqual(await call(endpoint, manager.token, reverse), reversed);
  assert.equal(await recognized("INR"), "0.61");
  assert.equal(await recognized("USD"), "11.08");
  const replacement = await call(url, owner.token, {
    ...entry,
    amount: "86.12",
    operation: randomUUID(),
  });
  await call(
    url + "/" + replacement.id + "/events",
    manager.token,
    event("return", 0, "Missing revised voucher"),
  );
  assert.equal(await recognized("INR"), "0.61");
  await call(base + "/documents", owner.token, {
    ...evidence,
    image: imageFixture("png", 215),
    expectedRevision: 1,
  });
  await call(base + "/cost-codes", owner.token, {
    ...code,
    name: "Retired fees",
    active: false,
    expectedRevision: 1,
    operation: randomUUID(),
  });
  const historical = await status(first.id);
  assert.equal(historical.status, "reversed");
  assert.equal(historical.codeName, "Lab fees");
  assert.equal(historical.documentRevision, 1);
  assert.equal(historical.amount, entry.amount);
  assert.deepEqual(
    historical.events.map((ev: { action: string }) => ev.action),
    [
      "post",
      "request_reversal",
      "decline_reversal",
      "request_reversal",
      "reverse",
    ],
  );
  const bytes = await fetch(
    origin + base + "/documents/" + historical.document + "/1",
    { headers: { Authorization: "Bearer " + manager.token } },
  );
  assert.equal(bytes.status, 200);
  assert.deepEqual(
    Buffer.from(await bytes.arrayBuffer()),
    Buffer.from(original, "base64"),
  );
  const snapshot = await call(base + "/export", owner.token);
  assert.equal(snapshot.expenditure_entries.length, 4);
  assert.equal(snapshot.expenditure_events.length, 8);
  await assert.rejects(
    db.query("UPDATE expenditure_entries SET amount=0 WHERE id=$1", [first.id]),
  );
  await assert.rejects(
    db.query("DELETE FROM expenditure_events WHERE id=$1", [posted.id]),
  );
  for (const account of [engineer, manager]) {
    await call(base + "/members/" + account.id + "/revoke", owner.token, {});
    await call(url, account.token, undefined, 404);
  }
}
