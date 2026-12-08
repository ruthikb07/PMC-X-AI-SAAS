import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import type { Pool } from "pg";
import { imageFixture } from "./image.mjs";

type Call = (
  path: string,
  token?: string,
  body?: unknown,
  expected?: number,
) => Promise<any>;

export async function checkPhase4CommercialLifecycle(
  call: Call,
  db: Pool,
  accounts: {
    owner: { id: string; token: string; email: string };
    manager: { id: string; token: string; email: string };
    engineer: { id: string; token: string; email: string };
    outsider: { id: string; token: string; email: string };
  },
  companyId: string,
) {
  const todayUtc = new Date().toISOString().slice(0, 10);
  const { owner, manager, engineer, outsider } = accounts;
  const project = (
    await call("/v1/companies/" + companyId + "/projects", owner.token, {
      name: "Phase 4 Golden Trace",
    })
  ).id as string;
  const base = "/v1/projects/" + project;

  // Invite 2nd manager and field engineer; verify outsider & field engineer isolation.
  const mgrInvite = await call(base + "/invitations", owner.token, {
    email: manager.email,
    role: "manager",
  });
  await call("/v1/join", manager.token, { code: mgrInvite.code });

  const engInvite = await call(base + "/invitations", owner.token, {
    email: engineer.email,
    role: "engineer",
  });
  await call("/v1/join", engineer.token, { code: engInvite.code });

  const loc = (
    await call(base + "/dimensions/locations", owner.token, { name: "Block A" })
  ).id;
  const pkg = (
    await call(base + "/dimensions/packages", owner.token, {
      name: "Superstructure",
    })
  ).id;

  // Enforce RBAC (403 engineer, 404 outsider) on all new Phase 4 endpoints
  for (const route of [
    "/estimates",
    "/contracts",
    "/supplier-payments",
    "/final-accounts",
    "/profitability",
    "/financial-reconciliation",
    "/contractor-performance",
  ]) {
    await call(base + route, engineer.token, undefined, 403);
    await call(base + route, outsider.token, undefined, 404);
  }

  // Documents (project + procurement)
  const photo = imageFixture("png", 121);
  const basisDoc = await call(base + "/documents", owner.token, {
    name: "Commercial Basis & Specs",
    expectedRevision: 0,
    audience: "project",
    image: photo,
  });
  const adviceDoc = await call(base + "/documents", owner.token, {
    name: "Bank Remittance Proof",
    expectedRevision: 0,
    audience: "procurement",
    image: photo,
  });

  // 1. BOQ + Rate Analysis + Cost Code + Approved Project Estimate (E04)
  await call(base + "/boq", owner.token, {
    operation: randomUUID(),
    expectedRevision: 0,
    currency: "INR",
    items: [
      {
        code: "CONC-M30",
        description: "Ready-mix concrete M30",
        unit: "m³",
        quantity: "10.000",
        rate: "100.0000",
      },
      {
        code: "STEEL-500",
        description: "Reinforcement steel Fe500",
        unit: "t",
        quantity: "2.000",
        rate: "500.0000",
      },
    ],
  });
  await call(base + "/boq/1/approve", manager.token, {});

  await call(base + "/cost-codes", owner.token, {
    operation: randomUUID(),
    code: "STR-CONC",
    name: "Structural Concrete",
    description: "Concrete and rebar works",
    active: true,
    expectedRevision: 0,
  });
  await call(base + "/cost-codes", owner.token, {
    operation: randomUUID(),
    code: "MAT-SUPPLY",
    name: "Material Supply",
    description: "Bulk procured material",
    active: true,
    expectedRevision: 0,
  });
  await call(base + "/cost-codes/classifications", owner.token, {
    operation: randomUUID(),
    boqRevision: 1,
    expectedRevision: 0,
    lineCode: "CONC-M30",
    costCode: "STR-CONC",
    costCodeRevision: 1,
    reason: "Map structural concrete",
  });
  await call(base + "/rate-analyses", owner.token, {
    operation: randomUUID(),
    boqRevision: 1,
    lineCode: "CONC-M30",
    expectedRevision: 0,
    basis: "Site batching build-up",
    resources: [
      {
        kind: "material",
        name: "M30 Ready Mix",
        unit: "m³",
        quantity: "1.000000",
        rate: "95.0000",
        source: "Vendor quote",
      },
      {
        kind: "labour",
        name: "Pouring gang",
        unit: "m³",
        quantity: "1.000000",
        rate: "15.0000",
        source: "Standard norm",
      },
    ],
  });

  // Estimate R1: CONC-M30 10 * 110.00 = 1100.00, STEEL-500 2 * 500.00 = 1000.00 -> Direct = 2100.00
  // Indirect 10% = 210.00; Contingency 5% on (2100 + 210 = 2310) = 115.50; Grand Total = 2425.50
  const estOp = randomUUID();
  const estBody = {
    operation: estOp,
    expectedRevision: 0,
    boqRevision: 1,
    title: "Baseline Control Estimate",
    basis:
      "Analysed concrete rate plus BOQ steel rate with 10% overhead and 5% contingency",
    indirectPercent: "10.000",
    contingencyPercent: "5.000",
    document: basisDoc.id,
    documentRevision: 1,
    lines: [
      {
        code: "CONC-M30",
        description: "Ready-mix concrete M30",
        unit: "m³",
        quantity: "10.000",
        rate: "110.0000",
        costCode: "STR-CONC",
        costCodeRevision: 1,
        rateAnalysisRevision: 1,
      },
      {
        code: "STEEL-500",
        description: "Reinforcement steel Fe500",
        unit: "t",
        quantity: "2.000",
        rate: "500.0000",
        costCode: null,
        costCodeRevision: null,
        rateAnalysisRevision: null,
      },
    ],
  };
  const est1 = await call(base + "/estimates", owner.token, estBody);
  assert.deepEqual(await call(base + "/estimates", owner.token, estBody), est1);
  // Preparer cannot self-approve (403)
  await call(
    base + "/estimates/" + est1.id + "/review",
    owner.token,
    { operation: randomUUID(), decision: "approved", reason: "Self check" },
    403,
  );
  // Second manager approves
  await call(base + "/estimates/" + est1.id + "/review", manager.token, {
    operation: randomUUID(),
    decision: "approved",
    reason: "Verified rate analysis and markup",
  });
  const estReg = await call(base + "/estimates", owner.token);
  assert.equal(estReg.estimates[0].grandTotal, "2425.50");
  assert.equal(estReg.estimates[0].directTotal, "2100.00");
  assert.equal(estReg.estimates[0].indirectAmount, "210.00");
  assert.equal(estReg.estimates[0].contingencyAmount, "115.50");

  // 2. Approved Budget
  await call(base + "/budgets/limits", owner.token, {
    operation: randomUUID(),
    reviewer: manager.id,
    currency: "INR",
    ceiling: "5000.00",
    expectedRevision: 0,
    reason: "Project budget authority",
  });
  const bgt = await call(base + "/budgets", owner.token, {
    operation: randomUUID(),
    currency: "INR",
    expectedRevision: 0,
    basis: "Aligned with Control Estimate R1",
    lines: [
      { code: "STR-CONC", revision: 1, amount: "1500.00" },
      { code: "MAT-SUPPLY", revision: 1, amount: "1000.00" },
    ],
  });
  await call(base + "/budgets/" + bgt.id + "/review", manager.token, {
    operation: randomUUID(),
    decision: "approved",
    reason: "Approved baseline budget INR 2500.00",
  });

  // 3. Contractor Profile + Contract Agreement + Amendment (H02)
  const contractor = await call(base + "/contractors", owner.token, {
    operation: randomUUID(),
    expectedRevision: 0,
    code: "APEX-C",
    name: "Apex Structural Ltd",
    trade: "Concrete & Rebar",
    contact_email: "billing@apex.test",
    active: true,
  });
  const contract = await call(base + "/contracts", owner.token, {
    operation: randomUUID(),
    reference: "CT-P4-001",
    title: "Superstructure Package Main Contract",
    contractor: contractor.id,
    contractorRevision: 1,
    package: pkg,
    currency: "INR",
    contractValue: "1000.00",
    commencementOn: "2026-01-01",
    completionOn: "2026-12-31",
    defectLiabilityDays: 365,
    retentionPercent: "10.000",
    retentionCap: "200.00",
    deductionPercent: "2.000",
    deductionBasis: "Clause 14.2 site power & water recovery",
    advanceLimit: "100.00",
    scope: "Complete superstructure concreting and rebar",
    document: basisDoc.id,
    documentRevision: 1,
  });
  // Self-approve blocked (403)
  await call(
    base + "/contracts/" + contract.id + "/events",
    owner.token,
    {
      operation: randomUUID(),
      expectedVersion: 0,
      action: "approve",
      reason: "Self approve blocked",
    },
    403,
  );
  await call(base + "/contracts/" + contract.id + "/events", manager.token, {
    operation: randomUUID(),
    expectedVersion: 0,
    action: "approve",
    reason: "Executed subcontract verified",
  });
  // Formal contract amendment (+250.00 -> effective 1250.00)
  const amd = await call(
    base + "/contracts/" + contract.id + "/amendments",
    owner.token,
    {
      operation: randomUUID(),
      expectedAmendmentNumber: 0,
      reference: "AMD-001",
      valueDelta: "250.00",
      newCompletionOn: "2027-01-15",
      reason: "Additional podium slab scope",
      document: basisDoc.id,
      documentRevision: 1,
    },
  );
  await call(
    base + "/contracts/amendments/" + amd.id + "/review",
    manager.token,
    {
      operation: randomUUID(),
      decision: "approved",
      reason: "Approved scope extension",
    },
  );

  // Over-contract work order must fail on issuance (409)
  const overWo = await call(base + "/work-orders", owner.token, {
    operation: randomUUID(),
    reference: "WO-OVER",
    contractor: contractor.id,
    contractorRevision: 1,
    package: pkg,
    revision: 1,
    contractId: contract.id,
    scope: "Exceeds contract cap",
    lines: [{ code: "CONC-M30", quantity: "10.000", rate: "150.0000" }],
  });
  await call(
    base + "/work-orders/" + overWo.id + "/decision",
    manager.token,
    { decision: "issued", reason: "Over contract limit" },
    409,
  );
  await call(base + "/work-orders/" + overWo.id + "/decision", manager.token, {
    decision: "withdrawn",
    reason: "Exceeded contract ceiling",
  });

  // Valid contract-linked work order: 6.000 m3 @ 100.0000 = 600.00 (inherits 10% retention / 2% deduction)
  const wo = await call(base + "/work-orders", owner.token, {
    operation: randomUUID(),
    reference: "WO-CT-001",
    contractor: contractor.id,
    contractorRevision: 1,
    package: pkg,
    revision: 1,
    contractId: contract.id,
    scope: "Pour M30 concrete columns & slabs",
    lines: [{ code: "CONC-M30", quantity: "6.000", rate: "100.0000" }],
  });
  await call(base + "/work-orders/" + wo.id + "/decision", manager.token, {
    decision: "issued",
    reason: "Within amended contract value",
  });

  // 4. Task -> Field Report -> Measurement -> RA Bill -> IPC Certificate -> Partial Disbursement
  const task = await call(base + "/tasks", owner.token, {
    name: "Column Pour",
    assignee: engineer.id,
    location_id: loc,
    package_id: pkg,
    unit: "m³",
    planned: "6",
    due: "2026-12-31",
  });
  const rep = await call(base + "/reports", engineer.token, {
    task_id: task.id,
    work_date: "2026-11-10",
    quantity: "5",
    notes: "5 m3 poured & cured",
    photo: photo,
    operation: randomUUID(),
  });
  await call(base + "/reports/" + rep.id + "/review", manager.token, {
    decision: "approved",
    reason: "Slump & cube checks OK",
    version: 1,
  });
  const meas = await call(base + "/measurements", engineer.token, {
    operation: randomUUID(),
    report: rep.id,
    revision: 1,
    code: "CONC-M30",
    quantity: "5.000",
    particulars: "Columns Level 1-2",
  });
  await call(base + "/measurements/" + meas.id + "/review", manager.token, {
    decision: "approved",
    reason: "Tape check confirmed 5 m3",
  });

  // RA-001: 5 * 100 = 500.00 gross; retention 10% = 50.00; agreed deduction 2% on (500 - 50) = 9.00; net = 441.00
  const bill = await call(base + "/contractor-bills", owner.token, {
    operation: randomUUID(),
    order: wo.id,
    reference: "RA-P4-01",
    note: "First RA valuation",
    allocations: [{ measurement: meas.id, quantity: "5.000" }],
  });
  await call(base + "/contractor-bills/" + bill.id + "/review", manager.token, {
    decision: "accepted",
    reason: "Quantities verified",
  });

  // Certify IPC: 500 gross + 18% tax (90.00) = 590.00; recoveries = 50 retention + 9 deduction + 10 TDS (2%) = 69.00; net = 521.00
  await call(base + "/payment-certificates/limits", owner.token, {
    operation: randomUUID(),
    reviewer: manager.id,
    currency: "INR",
    ceiling: "5000.00",
    expectedRevision: 0,
    reason: "IPC certification ceiling",
  });
  const ipc = await call(base + "/payment-certificates", owner.token, {
    operation: randomUUID(),
    bill: bill.id,
    reference: "IPC-P4-01",
    periodFrom: "2026-11-01",
    periodTo: "2026-11-30",
    taxPercent: "18",
    advanceRecovery: "0.00",
    tdsPercent: "2",
    gstTdsPercent: "0",
    labourCessPercent: "0",
    withheldAmount: "0.00",
    document: basisDoc.id,
    documentRevision: 1,
    note: "IPC-01 for superstructure concrete",
  });
  await call(
    base + "/payment-certificates/" + ipc.id + "/events",
    manager.token,
    {
      operation: randomUUID(),
      action: "certify",
      reason: "Certified IPC-01",
      expectedVersion: 0,
    },
  );

  // Disburse INR 300.00 against IPC-P4-01 (leaving 221.00 unpaid IPC net)
  const disp = await call(base + "/payment-disbursements", owner.token, {
    operation: randomUUID(),
    certificate: ipc.id,
    disbursedOn: "2026-12-01",
    paymentMode: "NEFT",
    instrumentReference: "UTR-IPC-P4-300",
    amount: "300.00",
    accountNote: "Partial IPC settlement",
    document: adviceDoc.id,
    documentRevision: 1,
  });
  await call(
    base + "/payment-disbursements/" + disp.id + "/events",
    manager.token,
    {
      operation: randomUUID(),
      action: "clear",
      settledOn: "2026-12-02",
      reason: "Bank statement confirmed",
      expectedVersion: 0,
    },
  );

  // 5. Retention Release -> Retention Cash Payout + Deduction Reconciliation (E13)
  const retReq = await call(base + "/retention", owner.token, {
    operation: randomUUID(),
    bill: bill.id,
    amount: "20.00",
    document: basisDoc.id,
    revision: 1,
    reason: "Milestone 1 partial retention release",
  });
  await call(base + "/retention/" + retReq.id + "/review", manager.token, {
    decision: "approved",
    reason: "Approved INR 20.00 release",
  });
  // Record & clear retention payout of INR 15.00 (leaves 5.00 unpaid approved release)
  const retPay = await call(base + "/retention/payouts", owner.token, {
    operation: randomUUID(),
    bill: bill.id,
    paidOn: "2026-12-03",
    paymentMode: "RTGS",
    instrumentReference: "RTGS-RET-015",
    amount: "15.00",
    accountNote: "Disburse retention release tranche 1",
    document: adviceDoc.id,
    documentRevision: 1,
  });
  // Guard: cannot restore INR 10.00 when only INR 5.00 approved release remains unpaid (409)
  await call(
    base + "/retention",
    owner.token,
    {
      operation: randomUUID(),
      bill: bill.id,
      restores: retReq.id,
      amount: "10.00",
      document: basisDoc.id,
      revision: 1,
      reason: "Attempt excessive restore over paid payout",
    },
    409,
  );
  await call(
    base + "/retention/payouts/" + retPay.id + "/events",
    manager.token,
    {
      operation: randomUUID(),
      action: "clear",
      settledOn: "2026-12-04",
      reason: "Cleared retention payout",
      expectedVersion: 0,
    },
  );

  // 6. Supplier PO -> Warehouse Receipt -> Matched Supplier Invoice -> Supplier Payment Settlement (E14)
  const sup = await call(base + "/suppliers", owner.token, {
    operation: randomUUID(),
    expectedRevision: 0,
    code: "SUP-CEM",
    name: "Deccan Cement Ltd",
    trade: "Cement",
    contact_email: "ar@deccan.test",
    active: true,
  });
  const mat = await call(base + "/materials", owner.token, {
    operation: randomUUID(),
    expectedRevision: 0,
    code: "CEM-53",
    name: "OPC 53 Cement",
    category: "Cement",
    unit: "bag",
    specification: "IS 12269",
    active: true,
  });
  await call(base + "/receiving/warehouses", owner.token, {
    operation: randomUUID(),
    expectedRevision: 0,
    code: "WH-MAIN",
    name: "Main Yard",
    location: "Gate 1",
    active: true,
  });
  const req = await call(base + "/requisitions", engineer.token, {
    operation: randomUUID(),
    package: pkg,
    requiredBy: "2026-12-20",
    purpose: "Slab pour",
    lines: [{ material: mat.id, revision: 1, quantity: "10.000" }],
  });
  await call(base + "/requisitions/" + req.id + "/review", manager.token, {
    decision: "approved",
    reason: "Approved",
  });
  const rfq = await call(base + "/rfqs", owner.token, {
    operation: randomUUID(),
    requisition: req.id,
    closingDate: "2099-01-01",
    instructions: "Standard 30 days",
    recipients: [{ supplier: sup.id, revision: 1 }],
  });
  const offer = await call(base + "/rfqs/" + rfq.id + "/offers", owner.token, {
    operation: randomUUID(),
    supplier: sup.id,
    reference: "Q-CEM-01",
    expectedRevision: 0,
    currency: "INR",
    receivedOn: todayUtc,
    validUntil: "2099-01-01",
    freight: "20.00",
    tax: "30.00",
    terms: "Ex-site",
    document: adviceDoc.id,
    documentRevision: 1,
    lines: [{ material: mat.id, quantity: "10.000", rate: "40.0000" }], // 400 + 20 + 30 = 450.00
  });
  await call(base + "/purchase-orders/limits", owner.token, {
    operation: randomUUID(),
    expectedRevision: 0,
    currency: "INR",
    ceiling: "5000.00",
    reason: "PO limit",
  });
  const po = await call(base + "/purchase-orders", owner.token, {
    operation: randomUUID(),
    offer: offer.id,
    deliveryOn: "2099-01-01",
    destination: "Main Yard",
    basis: "Lowest qualified offer",
  });
  await call(base + "/purchase-orders/" + po.id + "/review", manager.token, {
    decision: "issued",
    reason: "Issue PO",
  });
  const grn = await call(base + "/receiving", engineer.token, {
    operation: randomUUID(),
    order: po.id,
    warehouse: "WH-MAIN",
    warehouseRevision: 1,
    reference: "GRN-P4-01",
    deliveryOn: todayUtc,
    lines: [
      {
        material: mat.id,
        batch: "BATCH-01",
        accepted: "10.000",
        rejected: "0.000",
        reason: "",
      },
    ],
  });
  const sinv = await call(base + "/supplier-invoices", owner.token, {
    operation: randomUUID(),
    order: po.id,
    reference: "SINV-P4-01",
    expectedRevision: 0,
    issuedOn: todayUtc,
    currency: "INR",
    tax: "30.00",
    freight: "20.00",
    statedTotal: "450.00",
    document: adviceDoc.id,
    documentRevision: 1,
    lines: [
      {
        material: mat.id,
        quantity: "10.000",
        rate: "40.0000",
        allocations: [
          { receipt: grn.id, batch: "BATCH-01", quantity: "10.000" },
        ],
      },
    ],
  });
  await call(
    base + "/supplier-invoices/" + sinv.id + "/review",
    manager.token,
    { decision: "matched", reason: "3-way match verified" },
  );

  // Pay INR 200.00 of INR 450.00 supplier invoice (leaving 250.00 outstanding)
  await call(
    base + "/supplier-payments",
    owner.token,
    {
      operation: randomUUID(),
      invoice: sinv.id,
      paidOn: todayUtc,
      paymentMode: "NEFT",
      instrumentReference: "SUP-UTR-OVER",
      amount: "450.01",
      accountNote: "Overpayment rejected",
      document: adviceDoc.id,
      documentRevision: 1,
    },
    409,
  );
  const supPay = await call(base + "/supplier-payments", owner.token, {
    operation: randomUUID(),
    invoice: sinv.id,
    paidOn: todayUtc,
    paymentMode: "NEFT",
    instrumentReference: "SUP-UTR-200",
    amount: "200.00",
    accountNote: "First supplier payment tranche",
    document: adviceDoc.id,
    documentRevision: 1,
  });
  await call(
    base + "/supplier-payments/" + supPay.id + "/events",
    owner.token,
    {
      operation: randomUUID(),
      action: "clear",
      settledOn: todayUtc,
      reason: "Self clear denied",
      expectedVersion: 0,
    },
    403,
  );
  await call(
    base + "/supplier-payments/" + supPay.id + "/events",
    manager.token,
    {
      operation: randomUUID(),
      action: "clear",
      settledOn: todayUtc,
      reason: "Confirmed supplier payment cleared",
      expectedVersion: 0,
    },
  );

  // 7. Expenditures (Bill + Supplier Invoice + Direct Site Expenditure)
  const expBill = await call(base + "/expenditures", owner.token, {
    operation: randomUUID(),
    reference: "EXP-RA-01",
    incurredOn: todayUtc,
    currency: "INR",
    amount: "500.00",
    code: "STR-CONC",
    codeRevision: 1,
    document: basisDoc.id,
    documentRevision: 1,
    basis: "Contractor RA-01 concrete works accrual",
    sourceKind: "contractor_bill",
    sourceId: bill.id,
  });
  await call(base + "/expenditures/" + expBill.id + "/events", manager.token, {
    operation: randomUUID(),
    action: "post",
    reason: "Post contractor RA accrual",
    expectedVersion: 0,
  });
  const expInv = await call(base + "/expenditures", owner.token, {
    operation: randomUUID(),
    reference: "EXP-SUP-01",
    incurredOn: todayUtc,
    currency: "INR",
    amount: "450.00",
    code: "MAT-SUPPLY",
    codeRevision: 1,
    document: adviceDoc.id,
    documentRevision: 1,
    basis: "Matched cement invoice accrual",
    sourceKind: "supplier_invoice",
    sourceId: sinv.id,
  });
  await call(base + "/expenditures/" + expInv.id + "/events", manager.token, {
    operation: randomUUID(),
    action: "post",
    reason: "Post supplier invoice accrual",
    expectedVersion: 0,
  });
  // Direct site expenditure of INR 50.00 -> Total posted expenditure = 1000.00
  const expDir = await call(base + "/expenditures", owner.token, {
    operation: randomUUID(),
    reference: "EXP-DIRECT-50",
    incurredOn: "2020-01-31",
    currency: "INR",
    amount: "50.00",
    code: "STR-CONC",
    codeRevision: 1,
    document: basisDoc.id,
    documentRevision: 1,
    basis: "Site dewatering pump diesel",
    sourceKind: null,
    sourceId: null,
  });
  await call(base + "/expenditures/" + expDir.id + "/events", manager.token, {
    operation: randomUUID(),
    action: "post",
    reason: "Post direct site cost",
    expectedVersion: 0,
  });

  // A direct accrual and its bank movements can belong to different reporting months.
  const directCash = async () =>
    (await call(base + "/cash-flow?currency=INR", owner.token)).currencies[0];
  assert.equal((await directCash()).directExpenditure, "0.00");
  assert.equal((await directCash()).directOutstanding, "50.00");
  const unpaidRec = await call(base + "/financial-reconciliation", owner.token);
  const directStage = unpaidRec.stages.find((s: any) => s.currency === "INR");
  assert.deepEqual(
    [directStage.postedDirectExpenditure, directStage.clearedDirectExpenditure],
    ["50.00", "0.00"],
  );
  assert.ok(
    unpaidRec.discrepancies.some(
      (d: any) =>
        d.category === "unpaid_direct_expense" && d.amount === "50.00",
    ),
  );
  const payUrl = base + "/expenditures/" + expDir.id + "/payments";
  const bank = {
    operation: randomUUID(),
    reference: "BANK-DIESEL-01",
    settledOn: "2020-02-02",
    amount: "40.00",
    document: adviceDoc.id,
    documentRevision: 1,
  };
  await call(payUrl, engineer.token, bank, 403);
  const payment = await call(payUrl, owner.token, bank);
  assert.equal((await call(payUrl, owner.token, bank)).id, payment.id);
  assert.equal((await directCash()).directExpenditure, "0.00");
  await call(
    payUrl,
    owner.token,
    {
      ...bank,
      operation: randomUUID(),
      reference: "TOO-MUCH",
      amount: "11.00",
    },
    409,
  );
  const settleUrl = (id: string) =>
    base + "/expenditures/payments/" + id + "/events";
  const clear = {
    operation: randomUUID(),
    action: "clear",
    expectedVersion: 0,
    reason: "Matched bank statement",
  };
  await call(settleUrl(payment.id), owner.token, clear, 403);
  await call(settleUrl(payment.id), manager.token, clear);
  assert.equal((await directCash()).directOutstanding, "10.00");
  const feb = await call(
    base + "/cash-flow?currency=INR&from=2020-02&to=2020-02",
    owner.token,
  );
  assert.equal(feb.periods[0].directExpenditure, "40.00");
  const bankSource = feb.sources.find(
    (s: any) => s.kind === "direct_expenditure",
  );
  assert.deepEqual(
    [
      bankSource.date,
      bankSource.reference,
      bankSource.document,
      bankSource.documentRevision,
    ],
    ["2020-02-02", bank.reference, adviceDoc.id, 1],
  );
  const jan = await call(
    base + "/cash-flow?currency=INR&from=2020-01&to=2020-01",
    owner.token,
  );
  assert.ok(!jan.sources.some((s: any) => s.kind === "direct_expenditure"));
  await call(
    base + "/expenditures/" + expDir.id + "/events",
    owner.token,
    {
      operation: randomUUID(),
      action: "request_reversal",
      expectedVersion: 1,
      reason: "Must resolve settled payments",
    },
    409,
  );
  const rem = await call(payUrl, owner.token, {
    ...bank,
    operation: randomUUID(),
    reference: "BANK-DIESEL-02",
    amount: "10.00",
    settledOn: todayUtc,
  });
  await call(settleUrl(rem.id), manager.token, {
    ...clear,
    operation: randomUUID(),
  });
  assert.equal((await directCash()).directOutstanding, "0.00");

  // 8. Final Account Settlement (H06)
  // Unpaid IPC = 521 - 300 = 221.00; Remaining retention = 50 - 20 = 30.00; Final release = 30.00; LD = 10.00 -> Final net = 241.00
  const fa = await call(base + "/final-accounts", owner.token, {
    operation: randomUUID(),
    order: wo.id,
    reference: "FA-WO-CT-001",
    closeoutOn: todayUtc,
    finalRetentionRelease: "30.00",
    liquidatedDamages: "10.00",
    otherAdjustments: "0.00",
    document: basisDoc.id,
    documentRevision: 1,
    note: "Full commercial closeout of WO-CT-001",
  });
  // Verify new RA bills and variations are blocked once final account is active (409)
  await call(
    base + "/variations",
    owner.token,
    {
      operation: randomUUID(),
      order: wo.id,
      expectedVersion: 0,
      reference: "VO-AFTER-FA",
      scope: "Blocked by final account",
      document: basisDoc.id,
      documentRevision: 1,
      lines: [{ code: "CONC-M30", quantityDelta: "1.000", rateDelta: "0" }],
    },
    409,
  );
  await call(base + "/final-accounts/" + fa.id + "/events", manager.token, {
    operation: randomUUID(),
    expectedVersion: 0,
    action: "certify",
    reason: "Final account certified after defect check",
  });
  const faReg = await call(base + "/final-accounts", owner.token);
  assert.equal(faReg.accounts[0].finalNetPayable, "241.00");
  assert.equal(faReg.accounts[0].status, "certified");

  // 9. Customer Invoice + Receipt Clearance -> Cash Flow (E14), Profitability (E15), Reconciliation (E16)
  const cust = await call(base + "/receivables/customers", owner.token, {
    operation: randomUUID(),
    code: "CLIENT-A",
    name: "Harbour Authority",
  });
  const cinv = await call(base + "/receivables", owner.token, {
    operation: randomUUID(),
    customer: cust.id,
    reference: "AR-P4-001",
    issuedOn: todayUtc,
    dueOn: "2099-01-01",
    currency: "INR",
    net: "1200.00",
    tax: "216.00",
    document: basisDoc.id,
    documentRevision: 1,
    basis: "Milestone 1 client claim",
    replaces: null,
  });
  await call(base + "/receivables/" + cinv.id + "/events", manager.token, {
    operation: randomUUID(),
    expectedVersion: 0,
    action: "post",
    reason: "Approved client claim",
  });
  const crcpt = await call(base + "/customer-receipts", owner.token, {
    operation: randomUUID(),
    customer: cust.id,
    currency: "INR",
    reference: "CR-P4-900",
    receivedOn: todayUtc,
    amount: "900.00",
    document: adviceDoc.id,
    documentRevision: 1,
    allocations: [{ invoice: cinv.id, amount: "900.00" }],
  });
  await call(
    base + "/customer-receipts/" + crcpt.id + "/events",
    manager.token,
    {
      operation: randomUUID(),
      expectedVersion: 0,
      action: "clear",
      settledOn: todayUtc,
      reason: "Bank statement matched",
    },
  );

  // Verify Cash Flow E14 totals:
  // Cleared outflows = 300.00 (contractor IPC) + 200.00 (supplier) + 15.00 (retention payout) + 50.00 (direct exp) = 565.00
  // Received = 900.00 -> netCleared = 900.00 - 565.00 = 335.00
  // Outstanding payables = 221.00 (IPC) + 250.00 (supplier) + 5.00 (retention payout) = 476.00
  const cf = await call(base + "/cash-flow?currency=INR", owner.token);
  const cfInr = cf.currencies[0];
  assert.deepEqual(
    [
      cfInr.cleared,
      cfInr.supplierCleared,
      cfInr.retentionCleared,
      cfInr.directExpenditure,
      cfInr.totalClearedOutflows,
      cfInr.received,
      cfInr.netCleared,
      cfInr.totalOutstandingPayables,
    ],
    [
      "300.00",
      "200.00",
      "15.00",
      "50.00",
      "565.00",
      "900.00",
      "335.00",
      "476.00",
    ],
  );

  // Verify Profitability E15 BEFORE forecast (forecastMargin === null) and AFTER approved forecast:
  // Billed Revenue Net = 1200.00 (Tax 216.00 kept separate!), Actual Cost = 1000.00 -> Actual Margin = 200.00 (16.67%)
  // Cash Margin = 900.00 - 565.00 = 335.00
  let prof = await call(base + "/profitability", owner.token);
  let pInr = prof.currencies.find((c: any) => c.currency === "INR");
  assert.deepEqual(
    [
      pInr.billedRevenueNet,
      pInr.billedRevenueTax,
      pInr.actualCost,
      pInr.actualMargin,
      pInr.actualMarginPercent,
      pInr.cashMargin,
      pInr.forecastMargin,
    ],
    ["1200.00", "216.00", "1000.00", "200.00", "16.67", "335.00", null],
  );

  const fcBasis = (
    await call(base + "/cost-forecasts", owner.token)
  ).bases.find((b: any) => b.currency === "INR");
  const fc = await call(base + "/cost-forecasts", owner.token, {
    operation: randomUUID(),
    currency: "INR",
    expectedRevision: 0,
    basisKey: fcBasis.basisKey,
    assumptions: "Remaining structural & material ETC",
    document: basisDoc.id,
    documentRevision: 1,
    lines: fcBasis.lines.map((l: any) => ({
      code: l.code,
      revision: l.revision,
      etc: l.code === "STR-CONC" ? "100.00" : "0.00",
      assumption: "Remaining finish pour",
    })),
  });
  await call(base + "/cost-forecasts/" + fc.id + "/review", manager.token, {
    operation: randomUUID(),
    decision: "approved",
    reason: "Approved ETC forecast",
  });
  prof = await call(base + "/profitability", owner.token);
  pInr = prof.currencies.find((c: any) => c.currency === "INR");
  // Forecast EAC = 1000 + 100 = 1100.00 -> Forecast Margin = 1200 - 1100 = 100.00 (8.33%)
  assert.deepEqual(
    [
      pInr.actualMargin,
      pInr.forecastEac,
      pInr.forecastMargin,
      pInr.forecastMarginPercent,
    ],
    ["200.00", "1100.00", "100.00", "8.33"],
  );

  // Verify Financial Reconciliation E16
  const rec = await call(base + "/financial-reconciliation", owner.token);
  const recInr = rec.stages.find((s: any) => s.currency === "INR");
  assert.deepEqual(
    [
      recInr.boqTotal,
      recInr.estimateTotal,
      recInr.budgetTotal,
      recInr.totalCommitments,
      recInr.acceptedBillsGross,
      recInr.certifiedIpcNet,
      recInr.contractorClearedPaid,
      recInr.retentionWithheld,
      recInr.retentionClearedPaid,
      recInr.matchedSupplierInvoices,
      recInr.supplierClearedPaid,
      recInr.postedExpenditureTotal,
      recInr.receivableGross,
      recInr.customerReceiptsCleared,
      recInr.netProjectCash,
    ],
    [
      "2000.00",
      "2425.50",
      "2500.00",
      "1050.00",
      "500.00",
      "521.00",
      "300.00",
      "50.00",
      "15.00",
      "450.00",
      "200.00",
      "1000.00",
      "1416.00",
      "900.00",
      "335.00",
    ],
  );
  assert.ok(
    rec.discrepancies.some(
      (d: any) => d.category === "unsettled_certified_ipc",
    ) &&
      rec.discrepancies.some(
        (d: any) => d.category === "unpaid_matched_supplier_invoice",
      ) &&
      rec.discrepancies.some(
        (d: any) => d.category === "unpaid_retention_release",
      ),
  );

  // 10. Source-Linked Contractor Performance (H08)
  const perfReg = await call(base + "/contractor-performance", owner.token);
  assert.equal(perfReg.contractors.length, 1);
  assert.equal(perfReg.contractors[0].issuedOrdersCount, 1);
  assert.equal(perfReg.contractors[0].acceptedBillsCount, 1);
  assert.equal(perfReg.contractors[0].commercialScore, "100.00");
  assert.equal(perfReg.contractors[0].qualityScore, null);
  assert.equal(perfReg.contractors[0].compositeScore, null);
  assert.deepEqual(
    perfReg.contractors[0].currencyTotals.map((row: any) => [
      row.currency,
      row.originalOrderValue,
    ]),
    [["INR", "600.00"]],
  );

  const perfRev = await call(base + "/contractor-performance", owner.token, {
    operation: randomUUID(),
    contractor: contractor.id,
    contractorRevision: 1,
    periodFrom: "2026-11-01",
    periodTo: todayUtc,
    summary: "First-pass billing acceptance with no recorded inspection score",
    document: basisDoc.id,
    documentRevision: 1,
  });
  await call(
    base + "/contractor-performance/" + perfRev.id + "/events",
    owner.token,
    {
      operation: randomUUID(),
      expectedVersion: 0,
      action: "approve",
      reason: "Self approve denied",
    },
    403,
  );
  await call(
    base + "/contractor-performance/" + perfRev.id + "/events",
    manager.token,
    {
      operation: randomUUID(),
      expectedVersion: 0,
      action: "approve",
      reason: "Verified source-linked scorecard",
    },
  );

  // 11. Export & Trigger Immutability & Concurrent Uppercase/Lowercase Lock Check
  const exported = await call(base + "/export", owner.token);
  assert.equal(exported.project_estimates.length, 1);
  assert.equal(exported.contractor_contracts.length, 1);
  assert.equal(exported.contractor_contract_amendments.length, 1);
  assert.equal(exported.supplier_payments.length, 1);
  assert.equal(exported.retention_payouts.length, 1);
  assert.equal(exported.contractor_final_accounts.length, 1);
  assert.equal(exported.contractor_performance_reviews.length, 1);

  for (const tbl of [
    "project_estimates",
    "contractor_contracts",
    "supplier_payments",
    "retention_payouts",
    "contractor_final_accounts",
    "contractor_performance_reviews",
  ]) {
    await assert.rejects(
      db.query(`DELETE FROM ${tbl} WHERE project_id=$1`, [project]),
    );
  }

  const beforePeriod = await call(
    base + "/contractor-performance",
    owner.token,
    {
      operation: randomUUID(),
      contractor: contractor.id,
      contractorRevision: 1,
      periodFrom: "2000-01-01",
      periodTo: "2000-01-31",
      summary: "Prior comparison period",
      document: basisDoc.id,
      documentRevision: 1,
    },
  );
  const reviewed = await call(base + "/contractor-performance", manager.token);
  const current = reviewed.reviews.find((r: any) => r.id === perfRev.id);
  const empty = reviewed.reviews.find((r: any) => r.id === beforePeriod.id);
  assert.equal(current.metricsSnapshot.method, "dated-v2");
  assert.equal(current.commercialScore, "100.00");
  assert.equal(empty.commercialScore, null);
  assert.deepEqual(empty.metricsSnapshot.evidence.billDecisions, []);

  const partner = await call(base + "/contractors", owner.token, {
    operation: randomUUID(),
    expectedRevision: 0,
    code: "PARTNER",
    name: "Partner Steel",
    trade: "Rebar",
    contact_email: "office@partner.test",
    active: true,
  });
  const partnerOrder = await call(base + "/work-orders", owner.token, {
    operation: randomUUID(),
    reference: "WO-PARTNER",
    contractor: partner.id,
    contractorRevision: 1,
    package: pkg,
    revision: 1,
    scope: "Fit steel in shared work package",
    lines: [{ code: "STEEL-500", quantity: "1.000", rate: "500.0000" }],
  });
  await call(
    base + "/work-orders/" + partnerOrder.id + "/decision",
    manager.token,
    { decision: "issued", reason: "Shared package order" },
  );
  const shared = await call(base + "/contractor-performance", owner.token);
  const sharedTask = shared.sharedSources.find(
    (r: any) => r.id === task.id && r.kind === "task",
  );
  assert.ok(sharedTask);
  assert.equal(sharedTask.orderId, null);
  assert.equal(sharedTask.orders.length, 2);
  const assignment = {
    operation: randomUUID(),
    kind: "task",
    source: task.id,
    expectedRevision: 0,
    order: wo.id,
    reason: "Concrete contractor performed the pour",
  };
  await call(
    base + "/contractor-performance/assignments",
    engineer.token,
    assignment,
    403,
  );
  await call(
    base + "/contractor-performance/assignments",
    outsider.token,
    assignment,
    404,
  );
  const assigned = await call(
    base + "/contractor-performance/assignments",
    manager.token,
    assignment,
  );
  assert.equal(
    (
      await call(
        base + "/contractor-performance/assignments",
        manager.token,
        assignment,
      )
    ).id,
    assigned.id,
  );
  await call(
    base + "/contractor-performance/assignments",
    manager.token,
    { ...assignment, operation: randomUUID(), order: partnerOrder.id },
    409,
  );
  const attributed = (
    await db.query(
      "SELECT contractor_id,order_id FROM contractor_attributed_sources WHERE project_id=$1 AND kind='task' AND id=$2",
      [project, task.id],
    )
  ).rows;
  assert.deepEqual(attributed, [
    { contractor_id: contractor.id, order_id: wo.id },
  ]);
  assert.equal(
    (await call(base + "/contractor-performance", owner.token)).reviews.find(
      (r: any) => r.id === perfRev.id,
    ).commercialScore,
    "100.00",
  );

  // Concurrent uppercase vs lowercase project UUID lock serialization on estimates
  const estLower = project.toLowerCase(),
    estUpper = project.toUpperCase();
  const concurrentEstimates = await Promise.allSettled([
    call("/v1/projects/" + estUpper + "/estimates", owner.token, {
      ...estBody,
      operation: randomUUID().toUpperCase(),
      expectedRevision: 1,
      title: "Concurrent Uppercase",
    }),
    call("/v1/projects/" + estLower + "/estimates", owner.token, {
      ...estBody,
      operation: randomUUID().toLowerCase(),
      expectedRevision: 1,
      title: "Concurrent Lowercase",
    }),
  ]);
  assert.deepEqual(
    concurrentEstimates
      .map((r) => (r.status === "fulfilled" ? 201 : r.reason.actual))
      .sort(),
    [201, 409],
  );
  // A restored database can contain separately denominated historical BOQ baselines.
  // The interactive BOQ editor keeps the project's original currency.
  await db.query(
    `INSERT INTO boq_versions(project_id,revision,currency,items,total,operation,fingerprint,author)
    SELECT project_id,2,'USD',items,total,$2,'historical-usd-fixture',author FROM boq_versions
    WHERE project_id=$1 AND revision=1`,
    [project, randomUUID()],
  );
  await call(base + "/boq/2/approve", manager.token, {});
  const usdOrder = await call(base + "/work-orders", owner.token, {
    operation: randomUUID(),
    reference: "WO-USD",
    contractor: contractor.id,
    contractorRevision: 1,
    package: pkg,
    revision: 2,
    scope: "Separately denominated historical steel order",
    lines: [{ code: "STEEL-500", quantity: "1.000", rate: "17.2500" }],
  });
  await call(
    base + "/work-orders/" + usdOrder.id + "/decision",
    manager.token,
    { decision: "issued", reason: "Reviewed USD terms" },
  );
  const mixed = (
    await call(base + "/contractor-performance", manager.token)
  ).contractors.find((r: any) => r.contractorId === contractor.id);
  assert.equal(mixed.effectiveOrderValue, null);
  assert.deepEqual(
    mixed.currencyTotals.map((r: any) => [r.currency, r.originalOrderValue]),
    [
      ["INR", "600.00"],
      ["USD", "17.25"],
    ],
  );
  const tower = await call(
    base +
      "/control-tower?projectId=" +
      project +
      "&from=2000-01-01&to=2000-01-31",
    owner.token,
  );
  const contractorRows = tower.contractorAnalytics.filter(
    (r: any) => r.contractorId === contractor.id,
  );
  assert.deepEqual(
    contractorRows.map((r: any) => [
      r.currency,
      r.effectiveOrderValue,
      r.commercialScore,
    ]),
    [
      ["INR", "600.00", null],
      ["USD", "17.25", null],
    ],
  );
  const usdTower = await call(
    base + "/control-tower?projectId=" + project + "&currency=USD",
    owner.token,
  );
  assert.deepEqual(
    usdTower.contractorAnalytics.map((r: any) => [
      r.currency,
      r.effectiveOrderValue,
      r.clearedPaid,
    ]),
    [["USD", "17.25", "0.00"]],
  );
}
