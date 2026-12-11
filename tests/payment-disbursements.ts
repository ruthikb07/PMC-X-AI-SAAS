import { checkCashSettlement, checkCashFlowSourceDates } from "./cash-flow.ts";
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

export async function checkPaymentDisbursements(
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
    { name: "Payment tracking ledger" },
  );
  const base = "/v1/projects/" + project.id;
  const url = base + "/payment-disbursements";

  await call(base + "/cash-flow", reviewer.token, undefined, 404);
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
  await call(base + "/cash-flow", field.token, undefined, 403);

  try {
    const create = (path: string, data: object, token = owner.token) =>
      call(base + path, token, data);

    const pack = await create("/dimensions/packages", { name: "MEP" });
    const loc = await create("/dimensions/locations", { name: "Plant Room" });
    const task = await create("/tasks", {
      name: "Install chillers",
      assignee: field.id,
      package_id: pack.id,
      location_id: loc.id,
      planned: "10",
      unit: "each",
      due: "2026-12-20",
    });
    await create("/boq", {
      currency: "INR",
      expectedRevision: 0,
      operation: randomUUID(),
      items: [
        {
          code: "CHIL-01",
          description: "Chiller unit",
          quantity: "10",
          rate: "50",
          unit: "each",
        },
      ],
    });
    await create("/boq/1/approve", {}, reviewer.token);
    const contractor = await create("/contractors", {
      code: "MEP-01",
      name: "Volt Engineers",
      trade: "MEP",
      expectedRevision: 0,
      active: true,
      operation: randomUUID(),
    });
    const order = await create("/work-orders", {
      operation: randomUUID(),
      reference: "WO-DISP-01",
      contractor: contractor.id,
      contractorRevision: 1,
      package: pack.id,
      revision: 1,
      scope: "Chiller installation",
      withholding: {
        retentionPercent: "10",
        retentionCap: "50.00",
        deductionPercent: "2",
        basis: "Site utilities recovery",
      },
      lines: [{ code: "CHIL-01", quantity: "4", rate: "50" }],
    });
    await create("/work-orders/" + order.id + "/decision", {
      decision: "issued",
    });

    const report = await call(base + "/reports", field.token, {
      operation: randomUUID(),
      work_date: "2026-12-01",
      task_id: task.id,
      quantity: "2",
      notes: "Delivered and rigged two units",
      photo: imageFixture("png", 191),
    });
    await create("/reports/" + report.id + "/review", {
      decision: "approved",
      version: 1,
    });
    const m1 = await call(base + "/measurements", field.token, {
      operation: randomUUID(),
      report: report.id,
      revision: 1,
      code: "CHIL-01",
      quantity: "2",
      particulars: "Chiller plant installation",
    });
    await create("/measurements/" + m1.id + "/review", {
      decision: "approved",
    });
    const bill = await create("/contractor-bills", {
      operation: randomUUID(),
      order: order.id,
      reference: "RA-DISP-01",
      note: "Chiller bill claim",
      allocations: [{ measurement: m1.id, quantity: "2" }],
    });
    await create(
      "/contractor-bills/" + bill.id + "/review",
      { decision: "accepted", reason: "Verified installation" },
      reviewer.token,
    );

    const doc = await create("/documents", {
      name: "Advice & IPC Pack",
      audience: "project",
      expectedRevision: 0,
      image: imageFixture("png", 192),
    });
    await create("/payment-certificates/limits", {
      operation: randomUUID(),
      reviewer: reviewer.id,
      currency: "INR",
      ceiling: "200.00",
      expectedRevision: 0,
      reason: "Delegated commercial authority",
    });

    // Draft cert (not yet certified -> netPayable = 92.00)
    const cert = await create("/payment-certificates", {
      operation: randomUUID(),
      bill: bill.id,
      periodFrom: "2026-12-01",
      periodTo: "2026-12-06",
      taxPercent: "18",
      advanceRecovery: "5.00",
      tdsPercent: "2",
      gstTdsPercent: "2",
      labourCessPercent: "1",
      withheldAmount: "4.20",
      withheldReason: "Commissioning hold",
      reference: "IPC-DISP-01",
      document: doc.id,
      documentRevision: 1,
      note: "Chiller certificate",
    });

    await checkCashSettlement(call, base, owner.token, {
      certified: "0.00",
      scheduled: "0.00",
      cleared: "0.00",
      outstanding: "0.00",
      unscheduled: "0.00",
    });
    // Uncertified certificate cannot accept disbursements (409)
    await call(
      url,
      owner.token,
      {
        operation: randomUUID(),
        certificate: cert.id,
        disbursedOn: "2026-12-02",
        paymentMode: "NEFT",
        instrumentReference: "NEFT-EARLY",
        amount: "20.00",
        accountNote: "Should fail before certification",
        document: doc.id,
        documentRevision: 1,
      },
      409,
    );

    await create(
      "/payment-certificates/" + cert.id + "/events",
      {
        operation: randomUUID(),
        action: "certify",
        reason: "Certified for treasury disbursement",
        expectedVersion: 0,
      },
      reviewer.token,
    );

    // Date & input validations
    await call(
      url,
      owner.token,
      {
        operation: randomUUID(),
        certificate: cert.id,
        disbursedOn: "2099-01-01",
        paymentMode: "NEFT",
        instrumentReference: "NEFT-FUT",
        amount: "20.00",
        accountNote: "Future date invalid",
        document: doc.id,
        documentRevision: 1,
      },
      400,
    );
    await call(
      url,
      owner.token,
      {
        operation: randomUUID(),
        certificate: cert.id,
        disbursedOn: "2026-12-05",
        dueDate: "2026-12-03",
        paymentMode: "CHEQUE",
        instrumentReference: "CHQ-BAD-DUE",
        amount: "20.00",
        accountNote: "Due before disbursed date invalid",
        document: doc.id,
        documentRevision: 1,
      },
      400,
    );

    // Issue doc rev 2 -> stale rev 1 rejected (409)
    await create("/documents", {
      name: "Advice & IPC Pack",
      audience: "project",
      expectedRevision: 1,
      image: imageFixture("png", 193),
    });
    await call(
      url,
      owner.token,
      {
        operation: randomUUID(),
        certificate: cert.id,
        disbursedOn: "2026-12-01",
        paymentMode: "NEFT",
        instrumentReference: "NEFT-STALE",
        amount: "20.00",
        accountNote: "Stale evidence",
        document: doc.id,
        documentRevision: 1,
      },
      409,
    );

    // Tranche 1 (overdue in-flight CHEQUE): 40.00 of 92.00, due 2026-12-03 (< today)
    const opT1 = randomUUID();
    const t1Payload = {
      operation: opT1,
      certificate: cert.id,
      disbursedOn: "2026-12-01",
      dueDate: "2026-12-03",
      paymentMode: "CHEQUE",
      instrumentReference: "CHQ-1001",
      amount: "40.00",
      accountNote: "First tranche cheque",
      document: doc.id,
      documentRevision: 2,
    };
    const t1 = await create("/payment-disbursements", t1Payload);
    const t1Replay = await create("/payment-disbursements", t1Payload);
    assert.equal(t1Replay.id, t1.id);

    const reg1 = await call(url, owner.token);
    assert.equal(
      reg1.reconciliation.byCurrency[0].pendingDisbursement,
      "40.00",
    );
    assert.equal(reg1.reconciliation.byCurrency[0].pastDueInFlight, "40.00");
    assert.equal(reg1.reconciliation.byCurrency[0].outstandingPayable, "52.00");

    const pendingCash = await checkCashSettlement(call, base, reviewer.token, {
      certified: "92.00",
      scheduled: "40.00",
      cleared: "0.00",
      outstanding: "92.00",
      unscheduled: "52.00",
    });
    assert.deepEqual(
      pendingCash.sources
        .filter((s) => s.kind === "scheduled_tranche")
        .map((s) => [s.date, s.id, s.amount]),
      [["2026-12-03", t1.id, "40.00"]],
    );
    // Mode-scoped duplicate guard: CHEQUE "chq-1001" blocked (409), DD "CHQ-1001" allowed (201)
    await call(
      url,
      owner.token,
      {
        ...t1Payload,
        operation: randomUUID(),
        instrumentReference: " chq-1001 ",
        amount: "10.00",
      },
      409,
    );
    const ddTranche = await create("/payment-disbursements", {
      operation: randomUUID(),
      certificate: cert.id,
      disbursedOn: "2026-12-02",
      paymentMode: "DD",
      instrumentReference: "CHQ-1001",
      amount: "10.00",
      accountNote: "Demand draft sharing short ref cleanly",
      document: doc.id,
      documentRevision: 2,
    });

    // Dual-control segregation: preparer cannot clear or return own tranche (403)
    await call(
      url + "/" + ddTranche.id + "/events",
      owner.token,
      {
        operation: randomUUID(),
        action: "return",
        reason: "Self return forbidden",
        expectedVersion: 0,
      },
      403,
    );

    // Return (bounce) DD tranche -> frees outstanding balance & returned reference
    await create(
      "/payment-disbursements/" + ddTranche.id + "/events",
      {
        operation: randomUUID(),
        action: "return",
        reason: "DD returned for beneficiary name typo",
        expectedVersion: 0,
      },
      reviewer.token,
    );
    const afterBounce = await call(url, owner.token);
    assert.equal(
      afterBounce.reconciliation.byCurrency[0].outstandingPayable,
      "52.00",
    );

    // Clear tranche 1: settledOn < disbursedOn invalid (400), valid date succeeds (201)
    await call(
      url + "/" + t1.id + "/events",
      reviewer.token,
      {
        operation: randomUUID(),
        action: "clear",
        settledOn: "2026-11-30",
        reason: "Invalid settlement date",
        expectedVersion: 0,
      },
      400,
    );
    await create(
      "/payment-disbursements/" + t1.id + "/events",
      {
        operation: randomUUID(),
        action: "clear",
        settledOn: "2026-12-04",
        reason: "Matched to HDFC bank statement",
        expectedVersion: 0,
      },
      reviewer.token,
    );

    // request_void only on cleared; decline_void restores back to 'cleared' and pastDueInFlight stays 0.00
    await create("/payment-disbursements/" + t1.id + "/events", {
      operation: randomUUID(),
      action: "request_void",
      reason: "Test void request check",
      expectedVersion: 1,
    });
    await checkCashSettlement(call, base, reviewer.token, {
      certified: "92.00",
      scheduled: "0.00",
      cleared: "40.00",
      outstanding: "52.00",
      unscheduled: "52.00",
    });
    const duringVoidReq = await call(url, owner.token);
    assert.equal(
      duringVoidReq.disbursements.find((d: { id: string }) => d.id === t1.id)
        .status,
      "void_requested",
    );
    assert.equal(
      duringVoidReq.reconciliation.byCurrency[0].pastDueInFlight,
      "0.00",
    );
    await call(
      url + "/" + t1.id + "/events",
      owner.token,
      {
        operation: randomUUID(),
        action: "decline_void",
        reason: "Requester cannot decide own void",
        expectedVersion: 2,
      },
      403,
    );
    await create(
      "/payment-disbursements/" + t1.id + "/events",
      {
        operation: randomUUID(),
        action: "decline_void",
        reason: "Cheque genuinely encashed by vendor",
        expectedVersion: 2,
      },
      reviewer.token,
    );
    const afterDecline = await call(url, owner.token);
    assert.equal(
      afterDecline.disbursements.find((d: { id: string }) => d.id === t1.id)
        .status,
      "cleared",
    );

    // Certificate void guard: API (409) AND SQL trigger block request_void on cert while t1 is cleared
    await call(
      base + "/payment-certificates/" + cert.id + "/events",
      owner.token,
      {
        operation: randomUUID(),
        action: "request_void",
        reason: "Must fail while active disbursement exists",
        expectedVersion: 1,
      },
      409,
    );
    await assert.rejects(
      db.query(
        `INSERT INTO payment_certificate_events(project_id,certificate_id,version,action,reason,actor,operation,fingerprint)
        VALUES($1,$2,2,'request_void','Direct SQL guard check',$3,$4,'f')`,
        [project.id, cert.id, owner.id, randomUUID()],
      ),
    );

    // Concurrent over-disbursement race with uppercase vs lowercase project UUIDs -> [201, 409]
    const upperId = project.id.toUpperCase(),
      lowerId = project.id.toLowerCase();
    const raceBody = (ref: string) => ({
      operation: randomUUID(),
      certificate: cert.id,
      disbursedOn: "2026-12-06",
      paymentMode: "NEFT",
      instrumentReference: ref,
      amount: "40.00",
      accountNote: "Concurrent settlement race",
      document: doc.id,
      documentRevision: 2,
    });
    const race = await Promise.allSettled([
      call(
        "/v1/projects/" + upperId + "/payment-disbursements",
        owner.token,
        raceBody("NEFT-RACE-U"),
      ),
      call(
        "/v1/projects/" + lowerId + "/payment-disbursements",
        owner.token,
        raceBody("NEFT-RACE-L"),
      ),
    ]);
    assert.deepEqual(
      race
        .map((r) => (r.status === "fulfilled" ? 201 : r.reason.actual))
        .sort(),
      [201, 409],
    );

    // Settle remaining 12.00 via UPI reusing cleared outstanding balance -> outstanding 0.00
    const finalTranche = await call(
      "/v1/projects/" + upperId + "/payment-disbursements",
      owner.token,
      {
        operation: randomUUID(),
        certificate: cert.id,
        disbursedOn: "2026-12-07",
        paymentMode: "UPI",
        instrumentReference: "UPI-FINAL-12",
        amount: "12.00",
        accountNote: "Final settling tranche",
        document: doc.id,
        documentRevision: 2,
      },
    );

    const settled = await call(url, owner.token);
    assert.equal(
      settled.reconciliation.byCurrency[0].outstandingPayable,
      "0.00",
    );

    // Clear, request_void, and void UPI-FINAL-12 -> balance returns to 12.00
    await create(
      "/payment-disbursements/" + finalTranche.id + "/events",
      {
        operation: randomUUID(),
        action: "clear",
        settledOn: "2026-12-08",
        reason: "Cleared UPI settlement",
        expectedVersion: 0,
      },
      reviewer.token,
    );
    await create("/payment-disbursements/" + finalTranche.id + "/events", {
      operation: randomUUID(),
      action: "request_void",
      reason: "Reversed at bank before reconciliation",
      expectedVersion: 1,
    });
    await create(
      "/payment-disbursements/" + finalTranche.id + "/events",
      {
        operation: randomUUID(),
        action: "void",
        reason: "Void verified against bank reversal memo",
        expectedVersion: 2,
      },
      reviewer.token,
    );
    const afterVoidTranche = await call(url, owner.token);
    assert.equal(
      afterVoidTranche.reconciliation.byCurrency[0].outstandingPayable,
      "12.00",
    );

    // Immutability triggers block UPDATE & DELETE
    await assert.rejects(
      db.query("UPDATE payment_disbursements SET amount=1 WHERE id=$1", [
        t1.id,
      ]),
    );
    await assert.rejects(
      db.query(
        "DELETE FROM payment_disbursement_events WHERE disbursement_id=$1",
        [t1.id],
      ),
    );

    await checkCashSettlement(call, base, owner.token, {
      certified: "92.00",
      scheduled: "0.00",
      cleared: "40.00",
      outstanding: "52.00",
      unscheduled: "52.00",
    });
    await checkCashFlowSourceDates(
      call,
      base,
      owner.token,
      cert.id,
      t1.id,
      doc.id,
    );
    // Non-duplication with expenditures & /export parity
    const exp = await call(base + "/expenditures", owner.token);
    assert.equal(
      exp.sources.filter((s: { id: string }) => s.id === bill.id).length,
      1,
    );
    const exported = await call(base + "/export", owner.token);
    assert.equal(exported.payment_disbursements.length, 4);
    assert.ok(exported.payment_disbursement_events.length >= 5);
  } finally {
    await call(base + "/members/" + field.id + "/revoke", owner.token, {});
    await call(base + "/members/" + reviewer.id + "/revoke", owner.token, {});
    await call(base + "/cash-flow", reviewer.token, undefined, 404);
  }
}
