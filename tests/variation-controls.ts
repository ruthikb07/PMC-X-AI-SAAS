import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { imageFixture } from "./image.mjs";

type VariationCall = (
  route: string,
  token?: string,
  body?: unknown,
  expected?: number,
) => Promise<any>;

export async function checkVariationControls(
  call: VariationCall,
  base: string,
  owner: { id: string; token: string },
  reviewer: { id: string; token: string },
  order: string,
  document: string,
) {
  const url = base + "/variations";
  const originalExport = await call(base + "/export", owner.token);
  const originalLines = originalExport.work_order_lines.filter(
    (l: { order_id: string }) => l.order_id === order,
  );
  const originalBills = originalExport.contractor_bill_allocations.filter(
    (l: { order_id: string }) => l.order_id === order,
  );
  const register = await call(url, owner.token);
  const before = register.orders.find((w: { id: string }) => w.id === order);
  const code = before.lines[0].code;
  assert.deepEqual(
    [
      before.version,
      before.amount,
      before.lines[0].quantity,
      before.lines[0].rate,
    ],
    [1, "68.00", "6.000", "12.0000"],
  );

  async function propose(
    token: string,
    reference: string,
    revision: number,
    quantityDelta: string,
    rateDelta: string,
    expectedDelta: string,
  ) {
    const pricing = {
      order,
      expectedVersion: before.version,
      lines: [{ code, quantityDelta, rateDelta }],
    };
    const quote = await call(url + "/preview", token, pricing);
    assert.equal(quote.amountDelta, expectedDelta);
    assert.deepEqual(
      [quote.lines[0].billedQuantity, quote.lines[0].billedAmount],
      ["6.000", "68.00"],
    );
    return call(url, token, {
      ...pricing,
      reference,
      document,
      documentRevision: revision,
      quoteToken: quote.quoteToken,
      scope: "Revised cladding instruction " + reference,
      operation: randomUUID(),
    });
  }
  function review(
    id: string,
    token: string,
    decision: "approved" | "returned",
    reason: string,
    expected = 201,
  ) {
    return call(
      url + "/" + id + "/review",
      token,
      { operation: randomUUID(), decision, reason },
      expected,
    );
  }

  const stale = await propose(
    owner.token,
    "VO-OLD-EVIDENCE",
    1,
    "0",
    "1",
    "0.00",
  );
  const revision2 = imageFixture("png", 179);
  await call(base + "/documents", owner.token, {
    name: "Issued change instruction",
    audience: "procurement",
    expectedRevision: 1,
    image: revision2,
  });
  await review(
    stale.id,
    reviewer.token,
    "approved",
    "Read earlier instruction",
    409,
  );
  await review(
    stale.id,
    reviewer.token,
    "returned",
    "Select the newly issued instruction",
  );
  assert.equal(
    (await call(url, owner.token)).orders.find(
      (w: { id: string }) => w.id === order,
    ).version,
    1,
  );

  // Six units are already accepted. One extra unit costs the current rate.
  // Changing only the prospective rate has zero impact on the six earned units.
  const quantity = await propose(
    owner.token,
    "VO-ADDITIONAL-PANEL",
    2,
    "1",
    "0",
    "12.00",
  );
  const rate = await propose(
    reviewer.token,
    "VO-PROSPECTIVE-RATE",
    2,
    "0",
    "1",
    "0.00",
  );
  const results = await Promise.allSettled([
    review(
      quantity.id,
      reviewer.token,
      "approved",
      "Approve one further panel",
    ),
    review(rate.id, owner.token, "approved", "Approve future rate"),
  ]);
  const failed = results.filter((r) => r.status === "rejected");
  assert.equal(
    failed.length,
    1,
    "Exactly one concurrent approval must conflict.",
  );
  // The HTTP test client throws AssertionError with actual set to the wire status.
  assert.ok(failed[0].reason instanceof assert.AssertionError);
  assert.equal(failed[0].reason.actual, 409);
  const quantityWon = results[0].status === "fulfilled";
  const loser = quantityWon ? rate : quantity,
    loserToken = quantityWon ? owner.token : reviewer.token;
  await review(loser.id, loserToken, "returned", "Refresh the approved terms");

  const reg = await call(url, owner.token);
  const current = reg.orders.find((w: { id: string }) => w.id === order);
  assert.deepEqual(
    [
      current.version,
      current.originalAmount,
      current.amount,
      current.lines[0].quantity,
      current.lines[0].rate,
    ],
    quantityWon
      ? [2, "50.00", "80.00", "7.000", "12.0000"]
      : [2, "50.00", "68.00", "6.000", "13.0000"],
  );
  const exported = await call(base + "/export", owner.token);
  assert.deepEqual(
    exported.work_order_lines.filter(
      (l: { order_id: string }) => l.order_id === order,
    ),
    originalLines,
  );
  assert.deepEqual(
    exported.contractor_bill_allocations.filter(
      (l: { order_id: string }) => l.order_id === order,
    ),
    originalBills,
  );
  const reviews = exported.contractor_variation_reviews;
  for (const [id, expected] of [
    [stale.id, "returned"],
    [quantity.id, quantityWon ? "approved" : "returned"],
    [rate.id, quantityWon ? "returned" : "approved"],
  ]) {
    assert.deepEqual(
      reviews
        .filter((r: { variation_id: string }) => r.variation_id === id)
        .map((r: { decision: string }) => r.decision),
      [expected],
    );
  }
  const staleSource = exported.contractor_variations.find(
    (v: { id: string }) => v.id === stale.id,
  );
  assert.deepEqual(
    [
      staleSource.document_id,
      staleSource.document_revision,
      staleSource.expected_version,
      staleSource.amount_delta,
    ],
    [document, 1, 1, "0.00"],
  );
  assert.deepEqual(
    exported.document_revisions
      .filter((d: { document_id: string }) => d.document_id === document)
      .map((d: { revision: number; digest: string }) => [d.revision, d.digest]),
    [imageFixture("png", 176), revision2].map((bytes, i) => [
      i + 1,
      createHash("sha256").update(Buffer.from(bytes, "base64")).digest("hex"),
    ]),
  );
}
