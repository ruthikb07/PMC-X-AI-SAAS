import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import type { Pool } from "pg";
import { imageFixture } from "./image.mjs";

type CallFn = (
  path: string,
  token: string,
  body?: unknown,
  status?: number,
) => Promise<any>;

type User = { id: string; token: string; email: string; name?: string };

export async function checkPhase5ProcurementLifecycle(
  call: CallFn,
  db: Pool,
  users: {
    owner: User;
    mgr1: User;
    mgr2: User;
    mgr3: User;
    eng: User;
    outsider: User;
  },
  companyId: string,
) {
  const { owner, mgr1, mgr2, mgr3, eng, outsider } = users;
  const project = await call(
    "/v1/companies/" + companyId + "/projects",
    owner.token,
    {
      name: "Phase 5 Procurement Approval & Stock Trace",
    },
  );
  const base = "/v1/projects/" + project.id;

  const inviteAndJoin = async (u: User, role: "manager" | "engineer") => {
    const inv = await call(base + "/invitations", owner.token, {
      email: u.email,
      role,
    });
    await call("/v1/join", u.token, { code: inv.code });
  };
  await inviteAndJoin(mgr1, "manager");
  await inviteAndJoin(mgr2, "manager");
  await inviteAndJoin(mgr3, "manager");
  await inviteAndJoin(eng, "engineer");

  const pkg = await call(base + "/dimensions/packages", owner.token, {
    name: "STRUCT",
  });
  const material = await call(base + "/materials", owner.token, {
    operation: randomUUID(),
    expectedRevision: 0,
    code: "STEEL-16",
    name: "Fe550D 16mm Rebar",
    unit: "kg",
    category: "Reinforcement",
    specification: "IS 1786",
    active: true,
  });

  // Two active warehouses + reorder policy at MAIN (min 25.000, target 60.000)
  await call(base + "/receiving/warehouses", owner.token, {
    operation: randomUUID(),
    code: "MAIN",
    expectedRevision: 0,
    name: "Main Yard",
    location: "Gate 1",
    active: true,
  });
  await call(base + "/receiving/warehouses", owner.token, {
    operation: randomUUID(),
    code: "YARD",
    expectedRevision: 0,
    name: "East Annex",
    location: "Gate 2",
    active: true,
  });
  await call(base + "/reorder", mgr1.token, {
    operation: randomUUID(),
    warehouse: "MAIN",
    warehouseRevision: 1,
    material: material.id,
    expectedRevision: 0,
    minimum: "25.000",
    target: "60.000",
    enabled: true,
    reason: "Critical structural rebar threshold",
  });

  // Out-of-project isolation checks
  await call(base + "/purchase-orders", outsider.token, undefined, 404);
  await call(base + "/receiving", outsider.token, undefined, 404);
  await call(base + "/stock-dispatches", outsider.token, undefined, 404);
  await call(base + "/reorder", outsider.token, undefined, 404);

  // Confirm initial reorder alert is active
  const initialDashboard = await call(base, owner.token);
  assert.equal(initialDashboard.reorderAlerts.length, 1);

  // 1. Requisition submit (engineer), return (mgr1), revise, self-review denial, approve
  const dueDate = "2099-06-15";
  const reqBody1 = {
    operation: randomUUID(),
    package: pkg.id,
    requiredBy: dueDate,
    purpose: "Pile cap reinforcement",
    lines: [{ material: material.id, revision: 1, quantity: "20.000" }],
  };
  const mr1 = await call(base + "/requisitions", eng.token, reqBody1);
  assert.deepEqual(
    await call(base + "/requisitions", eng.token, reqBody1),
    mr1,
  );
  await call(
    base + "/requisitions",
    eng.token,
    { ...reqBody1, purpose: "Mutated replay" },
    409,
  );
  await call(base + "/requisitions/" + mr1.id + "/review", mgr1.token, {
    decision: "returned",
    reason: "Increase demand to 30 kg for wastage",
  });
  const mr2 = await call(base + "/requisitions", eng.token, {
    operation: randomUUID(),
    replaces: mr1.id,
    package: pkg.id,
    requiredBy: dueDate,
    purpose: "Pile cap reinforcement revised",
    lines: [{ material: material.id, revision: 1, quantity: "30.000" }],
  });
  assert.equal(mr2.revision, 2);
  await call(base + "/requisitions/" + mr2.id + "/review", mgr1.token, {
    decision: "approved",
    reason: "Quantity verified for bar bending schedule",
  });

  // 2. Suppliers, RFQ, Competing offers in INR & USD, Commercial award recommendation
  const supA = await call(base + "/suppliers", mgr1.token, {
    operation: randomUUID(),
    expectedRevision: 0,
    code: "SUP-A",
    name: "Apex Metals",
    trade: "Steel",
    active: true,
  });
  const supB = await call(base + "/suppliers", mgr1.token, {
    operation: randomUUID(),
    expectedRevision: 0,
    code: "SUP-B",
    name: "Global Alloys",
    trade: "Steel",
    active: true,
  });
  const rfq = await call(base + "/rfqs", mgr1.token, {
    operation: randomUUID(),
    requisition: mr2.id,
    closingDate: "2099-05-01",
    instructions: "Deliver IS 1786 rebar with mill certificate",
    recipients: [
      { supplier: supA.id, revision: 1 },
      { supplier: supB.id, revision: 1 },
    ],
  });
  const docOffer = await call(base + "/documents", mgr1.token, {
    audience: "procurement",
    name: "Steel quotes evidence",
    expectedRevision: 0,
    image: imageFixture("png", 64),
  });
  const today = new Date().toISOString().slice(0, 10);
  const offerInr = await call(
    base + "/rfqs/" + rfq.id + "/offers",
    mgr1.token,
    {
      operation: randomUUID(),
      expectedRevision: 0,
      supplier: supA.id,
      reference: "APX-300",
      currency: "INR",
      receivedOn: today,
      validUntil: "2099-05-30",
      freight: "0.00",
      tax: "0.00",
      terms: "Ex-works Chennai",
      document: docOffer.id,
      documentRevision: 1,
      lines: [{ material: material.id, quantity: "30.000", rate: "10.0000" }],
    },
  );
  const offerUsd = await call(
    base + "/rfqs/" + rfq.id + "/offers",
    mgr1.token,
    {
      operation: randomUUID(),
      expectedRevision: 0,
      supplier: supB.id,
      reference: "GLB-15",
      currency: "USD",
      receivedOn: today,
      validUntil: "2099-05-30",
      freight: "0.00",
      tax: "0.00",
      terms: "CIF Chennai",
      document: docOffer.id,
      documentRevision: 1,
      lines: [{ material: material.id, quantity: "30.000", rate: "0.5000" }],
    },
  );

  // Recommend SUP-A offer for award
  const recOp = randomUUID();
  const award = await call(
    base + "/rfqs/" + rfq.id + "/offers/" + offerInr.id + "/recommend",
    mgr2.token,
    {
      operation: recOp,
      expectedRevision: 0,
      basis: "Best local delivery lead time and domestic INR pricing",
    },
  );
  assert.equal(award.revision, 1);
  assert.deepEqual(
    await call(
      base + "/rfqs/" + rfq.id + "/offers/" + offerInr.id + "/recommend",
      mgr2.token,
      {
        operation: recOp,
        expectedRevision: 0,
        basis: "Best local delivery lead time and domestic INR pricing",
      },
    ),
    award,
  );
  await call(
    base + "/rfqs/" + rfq.id + "/offers/" + offerInr.id + "/recommend",
    mgr2.token,
    {
      operation: randomUUID(),
      expectedRevision: 0,
      basis: "Stale expected revision",
    },
    409,
  );

  // 3. Configure currency-specific & multi-step purchase approval policies
  const policyBody = {
    operation: randomUUID(),
    expectedRevision: 0,
    currency: "INR",
    singleStepCeiling: "150.00",
    escalatedCeiling: "500.00",
    requireTwoStepAlways: false,
    step2OwnerOnly: true,
    reason:
      "Two-step approval above INR 150 up to 500 with owner final sign-off",
  };
  await call(base + "/purchase-orders/policies", mgr1.token, policyBody, 403);
  const policyRes = await call(
    base + "/purchase-orders/policies",
    owner.token,
    policyBody,
  );
  assert.equal(policyRes.revision, 1);

  // Low USD ceiling (10.00) to verify USD 15.00 offer is blocked by currency-specific limit
  await call(base + "/purchase-orders/limits", owner.token, {
    operation: randomUUID(),
    expectedRevision: 0,
    currency: "USD",
    ceiling: "10.00",
    reason: "Cap USD purchases at USD 10",
  });

  // 4. Draft PO-1 (INR 300.00 > 150.00 single-step ceiling) & test multi-step, self-review, revocation, and revision
  const po1Draft = await call(base + "/purchase-orders", mgr1.token, {
    operation: randomUUID(),
    offer: offerInr.id,
    deliveryOn: "2099-05-15",
    destination: "MAIN Gate 1",
    basis: "Awarded per recommendation rev 1",
  });
  assert.equal(po1Draft.number, 1);
  assert.equal(po1Draft.revision, 1);

  // Also draft competing USD PO against same demand (must be blocked by USD ceiling 10.00 and later by exhausted demand)
  const poUsd = await call(base + "/purchase-orders", mgr1.token, {
    operation: randomUUID(),
    offer: offerUsd.id,
    deliveryOn: "2099-05-15",
    destination: "MAIN Gate 1",
    basis: "Alternative USD offer",
  });
  await call(
    base + "/purchase-orders/" + poUsd.id + "/review",
    owner.token,
    { decision: "issued", reason: "Try exceeding USD ceiling" },
    403,
  );

  // Self-review denied on Step 1
  await call(
    base + "/purchase-orders/" + po1Draft.id + "/review",
    mgr1.token,
    { decision: "step1_approved", reason: "Cannot self-verify" },
    403,
  );
  // Direct single-step issue blocked because INR 300 > 150 singleStepCeiling
  await call(
    base + "/purchase-orders/" + po1Draft.id + "/review",
    owner.token,
    { decision: "issued", reason: "Skip Step 1 check" },
    403,
  );
  // mgr2 records Step 1 verification
  const s1Res = await call(
    base + "/purchase-orders/" + po1Draft.id + "/review",
    mgr2.token,
    { decision: "step1_approved", reason: "Rates and mill spec checked" },
  );
  assert.equal(s1Res.status, "step1_approved");
  // mgr2 cannot issue Step 2 even if owner-only were off
  await call(
    base + "/purchase-orders/" + po1Draft.id + "/review",
    mgr2.token,
    { decision: "issued", reason: "Same reviewer cannot issue Step 2" },
    403,
  );

  // Revoke mgr2 before Step 2 issuance -> Owner issuing must fail with 409 because Step 1 approver's authority was revoked!
  await call(base + "/members/" + mgr2.id + "/revoke", owner.token, {});
  await call(
    base + "/purchase-orders/" + po1Draft.id + "/review",
    owner.token,
    { decision: "issued", reason: "Issue after Step 1 manager revoked" },
    409,
  );
  // Owner returns PO-1 rev 1 so drafter can revise it cleanly under the same PO number
  await call(
    base + "/purchase-orders/" + po1Draft.id + "/review",
    owner.token,
    {
      decision: "returned",
      reason:
        "Step 1 verifier revoked; revise delivery instructions and re-verify",
    },
  );

  // mgr1 revises returned PO-1 -> PO-1 rev 2
  const po1Rev2 = await call(base + "/purchase-orders", mgr1.token, {
    operation: randomUUID(),
    replaces: po1Draft.id,
    offer: offerInr.id,
    deliveryOn: "2099-05-18",
    destination: "MAIN Gate 1 Yard B",
    basis: "Updated bay and re-submitted for 2-step approval",
  });
  assert.equal(po1Rev2.number, 1);
  assert.equal(po1Rev2.revision, 2);

  // Active mgr3 verifies Step 1; mgr2 cannot verify Step 1 while revoked (404)
  await call(
    base + "/purchase-orders/" + po1Rev2.id + "/review",
    mgr2.token,
    { decision: "step1_approved", reason: "Revoked user blocked" },
    404,
  );
  await call(base + "/purchase-orders/" + po1Rev2.id + "/review", mgr3.token, {
    decision: "step1_approved",
    reason: "Active Step 1 verification",
  });
  // Non-owner manager cannot do Step 2 when step2OwnerOnly = true
  await call(
    base + "/purchase-orders/" + po1Rev2.id + "/review",
    mgr3.token,
    { decision: "issued", reason: "Non-owner blocked" },
    403,
  );
  // Owner issues PO-1 rev 2 (Step 2)
  const issuedRes = await call(
    base + "/purchase-orders/" + po1Rev2.id + "/review",
    owner.token,
    { decision: "issued", reason: "Final commercial release by owner" },
  );
  assert.equal(issuedRes.status, "issued");

  // Competing USD PO now fails even if USD limit raised (offer/demand already committed)
  await call(base + "/purchase-orders/limits", owner.token, {
    operation: randomUUID(),
    expectedRevision: 1,
    currency: "USD",
    ceiling: "100.00",
    reason: "Raise USD limit to confirm demand lock",
  });
  await call(
    base + "/purchase-orders/" + poUsd.id + "/review",
    owner.token,
    { decision: "issued", reason: "Competing demand exhausted" },
    409,
  );

  // Confirm immutable event tables block updates/deletes
  await assert.rejects(
    db.query(
      "UPDATE purchase_order_approval_events SET reason='tamper' WHERE project_id=$1",
      [project.id],
    ),
  );

  // 5. Partial delivery with rejection, idempotent replay & reorder alert clearance
  const grnBody = {
    operation: randomUUID(),
    order: po1Rev2.id,
    warehouse: "MAIN",
    warehouseRevision: 1,
    reference: "GRN-P5-01",
    deliveryOn: today,
    lines: [
      {
        material: material.id,
        batch: "LOT-S1",
        accepted: "26.000",
        rejected: "2.000",
        reason: "Mill scale & bend defect on 2 kg bundle",
      },
    ],
  };
  const grn1 = await call(base + "/receiving", eng.token, grnBody);
  assert.deepEqual(await call(base + "/receiving", eng.token, grnBody), grn1);
  await call(
    base + "/receiving",
    eng.token,
    { ...grnBody, reference: "GRN-MUTATED" },
    409,
  );
  // MAIN has 26.000 > 25.000 min -> alert cleared!
  assert.equal((await call(base, owner.token)).reorderAlerts.length, 0);

  // 6. Transfer 2.000 MAIN -> YARD -> drops MAIN to 24.000 <= 25.000 -> alert re-opens!
  await call(base + "/stock-dispatches", eng.token, {
    operation: randomUUID(),
    kind: "transfer",
    source: { code: "MAIN", revision: 1 },
    destination: { code: "YARD", revision: 1 },
    material: material.id,
    batch: "LOT-S1",
    quantity: "2.000",
    reference: "TRF-P5-01",
  });
  assert.equal((await call(base, owner.token)).reorderAlerts.length, 1);

  // 7. Issue 10.000 MAIN -> STRUCT, consume 6.500 + waste 0.500, return 1.000 -> MAIN = 15.000, package unconsumed = 2.000
  const issue = await call(base + "/stock-dispatches", eng.token, {
    operation: randomUUID(),
    kind: "issue",
    source: { code: "MAIN", revision: 1 },
    package: pkg.id,
    material: material.id,
    batch: "LOT-S1",
    quantity: "10.000",
    reference: "ISS-P5-01",
  });
  await call(base + "/material-use", eng.token, {
    operation: randomUUID(),
    issue: issue.id,
    workDate: today,
    reference: "USE-P5-01",
    installed: "6.500",
    wasted: "0.500",
    particulars: "Pile cap rebar fixing",
    wasteReason: "Lap length offcuts",
  });
  await call(base + "/material-use/returns", eng.token, {
    operation: randomUUID(),
    issue: issue.id,
    warehouse: "MAIN",
    warehouseRevision: 1,
    quantity: "1.000",
    reference: "RET-P5-01",
    reason: "Surplus bars after cap pour",
  });

  // 8. Physical stock count on MAIN LOT-S1 (expected 15.000, observed 14.500 -> -0.500 adjustment) & independent approval
  const cnt = await call(base + "/stock-counts", eng.token, {
    operation: randomUUID(),
    warehouse: "MAIN",
    warehouseRevision: 1,
    material: material.id,
    batch: "LOT-S1",
    expectedMovements: "4",
    observed: "14.500",
    reference: "CNT-P5-01",
    notes: "Weighbridge variance on remaining bundle",
  });
  await call(
    base + "/stock-counts/" + cnt.id + "/review",
    eng.token,
    { decision: "approved", reason: "Self-review blocked" },
    403,
  );
  await call(base + "/stock-counts/" + cnt.id + "/review", mgr1.token, {
    decision: "approved",
    reason: "Physical weighment variance verified",
  });

  // 9. Supplier invoice matching for 26.000 kg @ 10.0000 = 260.00 INR
  const invDoc = await call(base + "/documents", mgr1.token, {
    audience: "procurement",
    name: "Apex GRN-1 Invoice",
    expectedRevision: 0,
    image: imageFixture("png", 68),
  });
  const sInv = await call(base + "/supplier-invoices", mgr1.token, {
    operation: randomUUID(),
    order: po1Rev2.id,
    reference: "INV-P5-01",
    expectedRevision: 0,
    issuedOn: today,
    currency: "INR",
    tax: "0.00",
    freight: "0.00",
    statedTotal: "260.00",
    document: invDoc.id,
    documentRevision: 1,
    lines: [
      {
        material: material.id,
        quantity: "26.000",
        rate: "10.0000",
        allocations: [
          { receipt: grn1.id, batch: "LOT-S1", quantity: "26.000" },
        ],
      },
    ],
  });
  await call(base + "/supplier-invoices/" + sInv.id + "/review", owner.token, {
    decision: "matched",
    reason: "Matches GRN-P5-01 accepted 26.000 kg",
  });

  // 10. Independent reconciliation check across ordered, received, invoiced, warehouse & site balances
  const invState = await call(base + "/supplier-invoices", mgr1.token);
  const rec = invState.reconciliation.find(
    (r: any) => r.order_id === po1Rev2.id,
  );
  assert.equal(rec.committed_total, "300.00");
  assert.equal(rec.accepted_goods, "260.00");
  assert.equal(rec.matched_total, "260.00");
  assert.equal(rec.open_commitment, "40.00");
  // A project with real purchasing activity must take the populated
  // analytics path and reconcile with the original order and invoice.
  const tower = await call(
    base + "/control-tower?projectId=" + project.id + "&currency=INR",
    owner.token,
  );
  assert.equal(tower.procurementAnalytics.length, 1);
  const purchase = tower.procurementAnalytics[0];
  assert.equal(purchase.projectId, project.id);
  assert.equal(purchase.issuedPoCount, 1);
  assert.equal(purchase.poCommitted, rec.committed_total);
  assert.equal(purchase.matchedInvoiceTotal, rec.matched_total);
  assert.equal(purchase.supplierOutstanding, "260.00");
  assert.equal(purchase.currency, "INR");

  const rcvState = await call(base + "/receiving", owner.token);
  const poLine = rcvState.orders.find((o: any) => o.id === po1Rev2.id).lines[0];
  assert.equal(poLine.ordered, "30.000");
  assert.equal(poLine.accepted, "26.000");
  assert.equal(poLine.rejected, "2.000");
  assert.equal(poLine.remaining, "4.000");

  const mainStock = rcvState.stock.find(
    (s: any) => s.warehouse_code === "MAIN" && s.batch === "LOT-S1",
  );
  const yardStock = rcvState.stock.find(
    (s: any) => s.warehouse_code === "YARD" && s.batch === "LOT-S1",
  );
  assert.equal(mainStock.balance, "14.500");
  assert.equal(yardStock.balance, "2.000");

  const batchHist = await call(
    base + "/batch-history/" + material.id + "?batch=LOT-S1",
    owner.token,
  );
  assert.equal(batchHist.events.length >= 6, true);
  assert.equal(batchHist.packages[0].issued, "10.000");
  assert.equal(batchHist.packages[0].installed, "6.500");
  assert.equal(batchHist.packages[0].wasted, "0.500");
  assert.equal(batchHist.packages[0].returned, "1.000");
  assert.equal(batchHist.packages[0].remaining, "2.000");
  // 26.000 received - 0.500 count variance - 6.500 installed - 0.500 wasted = 18.500 (14.500 MAIN + 2.000 YARD + 2.000 site issue balance)
  const totalAccountedKg =
    Number(mainStock.balance) +
    Number(yardStock.balance) +
    2.0 +
    6.5 +
    0.5 +
    0.5;
  assert.equal(totalAccountedKg, 26);

  // Check project /export includes all Phase 5 tables cleanly
  const exported = await call(base + "/export", owner.token);
  assert.equal(exported.purchase_approval_policies.length, 1);
  assert.equal(exported.purchase_order_approval_events.length, 2);
  assert.equal(exported.supplier_offer_awards.length, 1);
  assert.equal(exported.purchase_orders.length, 3);
}
