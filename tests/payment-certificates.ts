import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import type { Pool } from "pg";
import { imageFixture } from "./image.mjs";

type Account = { id: string; token: string; email: string };
type Call = (
  route: string,
  token?: string,
  body?: unknown,
  expected?: number,
) => Promise<any>;

export async function checkPaymentCertificates(
  call: Call,
  company: string,
  owner: Account,
  field: Account,
  reviewer: Account,
  db: Pool,
) {
  const project = await call(
    "/v1/companies/" + company + "/projects",
    owner.token,
    { name: "Payment certification controls" },
  );
  const base = "/v1/projects/" + project.id;
  const url = base + "/payment-certificates";

  // Non-member denied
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
  // Field engineer denied
  await call(url, field.token, undefined, 403);

  const create = (path: string, data: object, token = owner.token) =>
    call(base + path, token, data);

  const pack = await create("/dimensions/packages", { name: "Civil" });
  const loc = await create("/dimensions/locations", { name: "Block A" });
  const task = await create("/tasks", {
    name: "Pour slab",
    assignee: field.id,
    package_id: pack.id,
    location_id: loc.id,
    planned: "10",
    unit: "m³",
    due: "2026-12-20",
  });
  await create("/boq", {
    currency: "INR",
    expectedRevision: 0,
    operation: randomUUID(),
    items: [
      {
        code: "CONC-01",
        description: "M25 Concrete",
        quantity: "10",
        rate: "50",
        unit: "m³",
      },
    ],
  });
  await create("/boq/1/approve", {}, reviewer.token);
  const contractor = await create("/contractors", {
    code: "CIVIL-1",
    name: "Apex Builders",
    trade: "Concrete",
    expectedRevision: 0,
    active: true,
    operation: randomUUID(),
  });
  const order = await create("/work-orders", {
    operation: randomUUID(),
    reference: "WO-IPC-01",
    contractor: contractor.id,
    contractorRevision: 1,
    package: pack.id,
    revision: 1,
    scope: "Concrete slab works",
    withholding: {
      retentionPercent: "10",
      retentionCap: "50.00",
      deductionPercent: "2",
      basis: "Site water & power recovery",
    },
    lines: [{ code: "CONC-01", quantity: "8", rate: "50" }],
  });
  await create("/work-orders/" + order.id + "/decision", {
    decision: "issued",
  });

  const report = await call(base + "/reports", field.token, {
    operation: randomUUID(),
    work_date: "2026-12-06",
    task_id: task.id,
    quantity: "4",
    notes: "First slab pour completed",
    photo: imageFixture("png", 181),
  });
  await create("/reports/" + report.id + "/review", {
    decision: "approved",
    version: 1,
  });
  const m1 = await call(base + "/measurements", field.token, {
    operation: randomUUID(),
    report: report.id,
    revision: 1,
    code: "CONC-01",
    quantity: "2",
    particulars: "Grid A1-A2 slab",
  });
  await create("/measurements/" + m1.id + "/review", {
    decision: "approved",
  });
  const m2 = await call(base + "/measurements", field.token, {
    operation: randomUUID(),
    report: report.id,
    revision: 1,
    code: "CONC-01",
    quantity: "2",
    particulars: "Grid A2-A3 slab",
  });
  await create("/measurements/" + m2.id + "/review", {
    decision: "approved",
  });

  // Accept bill 1: 2 m3 * 50 = 100.00 gross; retention 10% = 10.00; agreed deduction 2% of (100 - 10) = 1.80
  const bill1 = await create("/contractor-bills", {
    operation: randomUUID(),
    order: order.id,
    reference: "RA-CERT-01",
    note: "First RA claim",
    allocations: [{ measurement: m1.id, quantity: "2" }],
  });
  await create(
    "/contractor-bills/" + bill1.id + "/review",
    { decision: "accepted", reason: "Quantities verified" },
    reviewer.token,
  );

  const doc = await create("/documents", {
    name: "IPC Supporting Pack",
    audience: "project",
    expectedRevision: 0,
    image: imageFixture("png", 182),
  });

  // Verify non-owner cannot set limits (403)
  await call(
    url + "/limits",
    reviewer.token,
    {
      operation: randomUUID(),
      reviewer: reviewer.id,
      currency: "INR",
      ceiling: "50.00",
      expectedRevision: 0,
      reason: "Unauthorized self-grant",
    },
    403,
  );

  // Set low ceiling 50.00 first to prove gross_including_tax (not merely net_payable) is checked
  await create("/payment-certificates/limits", {
    operation: randomUUID(),
    reviewer: reviewer.id,
    currency: "INR",
    ceiling: "50.00",
    expectedRevision: 0,
    reason: "Initial modest ceiling",
  });

  // Reject future cut-off date beyond timezone guard
  await call(
    url + "/preview",
    owner.token,
    {
      bill: bill1.id,
      periodFrom: "2026-12-01",
      periodTo: "2099-01-01",
      taxPercent: "18",
      advanceRecovery: "0",
      tdsPercent: "0",
      gstTdsPercent: "0",
      labourCessPercent: "0",
      withheldAmount: "0",
    },
    400,
  );

  // Preview a heavy-recovery certificate where netPayable = 45.00 <= 50.00, but grossIncludingTax = 118.00 > 50.00
  const heavyPricing = {
    bill: bill1.id,
    periodFrom: "2026-12-01",
    periodTo: "2026-12-08",
    taxPercent: "18",
    advanceRecovery: "55.00",
    tdsPercent: "2",
    gstTdsPercent: "2",
    labourCessPercent: "1",
    withheldAmount: "1.20",
    withheldReason: "Pending cube test result",
  };
  const heavyPreview = await create(
    "/payment-certificates/preview",
    heavyPricing,
  );
  assert.equal(heavyPreview.grossCertified, "100.00");
  assert.equal(heavyPreview.taxAmount, "18.00");
  assert.equal(heavyPreview.grossIncludingTax, "118.00");
  assert.equal(heavyPreview.contractRetention, "10.00");
  assert.equal(heavyPreview.contractDeduction, "1.80");
  assert.equal(heavyPreview.tdsAmount, "2.00");
  assert.equal(heavyPreview.gstTdsAmount, "2.00");
  assert.equal(heavyPreview.labourCessAmount, "1.00");
  // totalRecoveries = 10 + 1.80 + 55.00 + 2 + 2 + 1 = 71.80; net = 118.00 - 71.80 - 1.20 = 45.00
  assert.equal(heavyPreview.totalRecoveries, "71.80");
  assert.equal(heavyPreview.netPayable, "45.00");

  // Issue a new revision of the supporting document to prove stale revision rejection
  await create("/documents", {
    name: "IPC Supporting Pack",
    audience: "project",
    expectedRevision: 1,
    image: imageFixture("png", 183),
  });
  await call(
    url,
    owner.token,
    {
      ...heavyPricing,
      operation: randomUUID(),
      reference: "IPC-001-STALE",
      document: doc.id,
      documentRevision: 1,
      note: "Should fail stale document",
      previewToken: heavyPreview.previewToken,
    },
    409,
  );

  // Submit against current revision 2
  const heavyCert = await create("/payment-certificates", {
    ...heavyPricing,
    operation: randomUUID(),
    reference: "IPC-001-HEAVY",
    document: doc.id,
    documentRevision: 2,
    note: "Heavy recovery certificate",
    previewToken: heavyPreview.previewToken,
  });

  // Segregation of duties: owner (preparer) cannot certify own draft (403)
  await call(
    url + "/" + heavyCert.id + "/events",
    owner.token,
    {
      operation: randomUUID(),
      action: "certify",
      reason: "Self certification must fail",
      expectedVersion: 0,
    },
    403,
  );

  // Reviewer has ceiling 50.00; netPayable is 45.00 <= 50.00, but grossIncludingTax is 118.00 > 50.00 -> 403!
  await call(
    url + "/" + heavyCert.id + "/events",
    reviewer.token,
    {
      operation: randomUUID(),
      action: "certify",
      reason: "Must fail low ceiling",
      expectedVersion: 0,
    },
    403,
  );

  // Active certificate blocks contractor bill reversal on RA-CERT-01 (409)
  await call(
    base + "/contractor-bills/" + bill1.id + "/reversals",
    owner.token,
    { operation: randomUUID(), reason: "Blocked by active draft certificate" },
    409,
  );

  // Reviewer returns the heavy certificate so bill1 can be re-certified cleanly with standard deductions
  await create(
    "/payment-certificates/" + heavyCert.id + "/events",
    {
      operation: randomUUID(),
      action: "return",
      reason: "Advance recovery was overstated",
      expectedVersion: 0,
    },
    reviewer.token,
  );

  // Raise reviewer's limit to 150.00 and certify a fresh certificate superseding heavyCert
  await create("/payment-certificates/limits", {
    operation: randomUUID(),
    reviewer: reviewer.id,
    currency: "INR",
    ceiling: "150.00",
    expectedRevision: 1,
    reason: "Delegated commercial certification up to INR 150",
  });

  const stdPricing = {
    bill: bill1.id,
    supersedes: heavyCert.id,
    periodFrom: "2026-12-01",
    periodTo: "2026-12-08",
    taxPercent: "18",
    advanceRecovery: "5.00",
    tdsPercent: "2",
    gstTdsPercent: "2",
    labourCessPercent: "1",
    withheldAmount: "4.20",
    withheldReason: "Pending curing inspection",
  };
  const stdPreview = await create("/payment-certificates/preview", stdPricing);
  assert.equal(stdPreview.certificateNumber, 2);
  assert.equal(stdPreview.totalRecoveries, "21.80");
  assert.equal(stdPreview.netPayable, "92.00");

  const submitOp = randomUUID();
  const submitPayload = {
    ...stdPricing,
    operation: submitOp,
    reference: "IPC-001",
    document: doc.id,
    documentRevision: 2,
    note: "Revised IPC-001 with accurate recovery",
    previewToken: stdPreview.previewToken,
  };
  const stdCert = await create("/payment-certificates", submitPayload);
  // Idempotent retry returns identical ID
  const replay = await create("/payment-certificates", submitPayload);
  assert.equal(replay.id, stdCert.id);

  // Concurrent double-certification using uppercase vs lowercase project UUIDs serializes ([201, 409])
  const bill2 = await create("/contractor-bills", {
    operation: randomUUID(),
    order: order.id,
    reference: "RA-CERT-02",
    note: "Second RA claim for concurrency check",
    allocations: [{ measurement: m2.id, quantity: "2" }],
  });
  await create(
    "/contractor-bills/" + bill2.id + "/review",
    { decision: "accepted", reason: "Verified second claim" },
    reviewer.token,
  );
  const lowerId = project.id.toLowerCase();
  const upperId = project.id.toUpperCase();
  const racePayload = (ref: string) => ({
    bill: bill2.id,
    periodFrom: "2026-12-01",
    periodTo: "2026-12-08",
    taxPercent: "0",
    advanceRecovery: "0",
    tdsPercent: "0",
    gstTdsPercent: "0",
    labourCessPercent: "0",
    withheldAmount: "0",
    operation: randomUUID(),
    reference: ref,
    document: doc.id,
    documentRevision: 2,
    note: "Concurrent double certification test",
  });
  const raceResults = await Promise.allSettled([
    call(
      "/v1/projects/" + upperId + "/payment-certificates",
      owner.token,
      racePayload("IPC-RACE-U"),
    ),
    call(
      "/v1/projects/" + lowerId + "/payment-certificates",
      owner.token,
      racePayload("IPC-RACE-L"),
    ),
  ]);
  const raceStatuses = raceResults.map((r) =>
    r.status === "fulfilled" ? 201 : r.reason.actual,
  );
  assert.deepEqual(raceStatuses.sort(), [201, 409]);

  // Independent certification on stdCert succeeds with uppercase project UUID too
  await call(
    "/v1/projects/" +
      upperId +
      "/payment-certificates/" +
      stdCert.id +
      "/events",
    reviewer.token,
    {
      operation: randomUUID(),
      action: "certify",
      reason: "Verified measurement claim and deductions",
      expectedVersion: 0,
    },
  );

  // Verify SQL immutability triggers block UPDATE / DELETE on all 3 tables
  await assert.rejects(
    db.query("UPDATE payment_certificates SET net_payable=0 WHERE id=$1", [
      stdCert.id,
    ]),
  );
  await assert.rejects(
    db.query("DELETE FROM payment_certificate_events WHERE certificate_id=$1", [
      stdCert.id,
    ]),
  );
  await assert.rejects(
    db.query(
      "UPDATE payment_certification_limits SET ceiling=999999 WHERE project_id=$1",
      [project.id],
    ),
  );

  // Verify expenditure register does NOT double-count certified certificate alongside RA-CERT-01
  const exp = await call(base + "/expenditures", owner.token);
  const matchingBillSources = exp.sources.filter(
    (s: { kind: string; id: string }) => s.id === bill1.id,
  );
  assert.equal(matchingBillSources.length, 1);

  // Void lifecycle: request_void -> segregation check -> void
  await create("/payment-certificates/" + stdCert.id + "/events", {
    operation: randomUUID(),
    action: "request_void",
    reason: "Correcting period cut-off",
    expectedVersion: 1,
  });
  await call(
    url + "/" + stdCert.id + "/events",
    owner.token,
    {
      operation: randomUUID(),
      action: "void",
      reason: "Requester cannot approve own void",
      expectedVersion: 2,
    },
    403,
  );
  await create(
    "/payment-certificates/" + stdCert.id + "/events",
    {
      operation: randomUUID(),
      action: "void",
      reason: "Void approved for re-issuance",
      expectedVersion: 2,
    },
    reviewer.token,
  );

  // Once stdCert is voided, bill1 is eligible again AND bill reversal works cleanly if desired
  const afterVoid = await call(url, owner.token);
  assert.ok(
    afterVoid.eligibleBills.some(
      (b: { billId: string }) => b.billId === bill1.id,
    ),
  );
  assert.ok(
    afterVoid.supersedable.some((s: { id: string }) => s.id === stdCert.id),
  );

  // Export includes all three new tables
  const exported = await call(base + "/export", owner.token);
  assert.equal(exported.payment_certification_limits.length, 2);
  assert.equal(exported.payment_certificates.length, 3);
  assert.ok(exported.payment_certificate_events.length >= 4);

  // Revoke helper project memberships so subsequent suite assertions see zero leftover projects
  await call(base + "/members/" + field.id + "/revoke", owner.token, {});
  await call(base + "/members/" + reviewer.id + "/revoke", owner.token, {});
  await call(url, reviewer.token, undefined, 404);
}
