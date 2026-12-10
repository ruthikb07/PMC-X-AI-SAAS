import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { inflateSync } from "node:zlib";
import ExcelJS from "exceljs";
import type { Pool } from "pg";
import { imageFixture } from "./image.mjs";

type Call = (
  path: string,
  token?: string,
  body?: unknown,
  expected?: number,
) => Promise<any>;

function extractPdfText(pdfBytes: Buffer): string {
  assert.equal(pdfBytes.subarray(0, 5).toString("latin1"), "%PDF-");
  const raw = pdfBytes.toString("latin1");
  const streams: string[] = [];
  // PDFKit writes a direct byte length. A compressed checksum can itself end
  // in CR, so trimming apparent line breaks can corrupt a valid payment PDF.
  const pattern = /\/Length\s+(\d+)\b([^<>]*?)>>\s*stream\r?\n/g;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(raw))) {
    const end = pattern.lastIndex + Number(match[1]);
    const chunk = pdfBytes.subarray(pattern.lastIndex, end);
    assert.match(raw.slice(end, end + 12), /^\r?\nendstream/);
    const bytes = match[2].includes("/FlateDecode")
      ? inflateSync(chunk)
      : chunk;
    streams.push(bytes.toString("latin1"));
    pattern.lastIndex = end;
  }
  const combined = streams.join("\n");
  // Decode both WinAnsi hex <...> strings (used by PDFKit) and literal (...) strings
  const tokens: string[] = [];
  for (const m of combined.matchAll(
    /<([0-9A-Fa-f]+)>\s*Tj|\(((?:\\.|[^\\()])*)\)\s*Tj|\[([^\]]+)\]\s*TJ/g,
  )) {
    if (m[1] !== undefined) {
      tokens.push(Buffer.from(m[1], "hex").toString("latin1"));
    } else if (m[2] !== undefined) {
      tokens.push(m[2].replace(/\\([()\\])/g, "$1"));
    } else if (m[3] !== undefined) {
      let line = "";
      for (const seg of m[3].matchAll(
        /<([0-9A-Fa-f]+)>|\(((?:\\.|[^\\()])*)\)/g,
      )) {
        if (seg[1] !== undefined)
          line += Buffer.from(seg[1], "hex").toString("latin1");
        else if (seg[2] !== undefined)
          line += seg[2].replace(/\\([()\\])/g, "$1");
      }
      tokens.push(line);
    }
  }
  return tokens.join("\n") + "\n" + combined;
}

export async function checkCashLedgerReconciliation(
  call: Call,
  origin: string,
  db: Pool,
  accounts: {
    owner: { id: string; token: string; email: string };
    manager: { id: string; token: string; email: string };
    engineer: { id: string; token: string; email: string };
  },
  companyId: string,
) {
  const { owner, manager, engineer } = accounts;
  const todayUtc = new Date().toISOString().slice(0, 10);
  // Hand-calculated baseline established BEFORE running the fixture
  const EXPECTED = {
    inrReceived: "1000.00",
    inrDirectPosted: "250.00",
    inrDirectCleared: "100.00",
    inrDirectRemaining: "150.00",
    inrContractorCleared: "200.00",
    inrSupplierCleared: "50.00",
    inrClearedOutflow: "350.00", // 100 + 200 + 50
    inrNetCash: "650.00", // 1000 - 350
    novemberInrReceived: "1000.00",
    novemberInrOutflow: "300.00", // 100 direct + 200 contractor
    novemberInrNet: "700.00", // 1000 - 300
    decemberInrReceived: "0.00",
    decemberInrOutflow: "50.00", // 50 supplier
    decemberInrNet: "-50.00", // 0 - 50
    usdReceived: "500.00",
    usdClearedOutflow: "120.00",
    usdNetCash: "380.00",
  };

  const p = (
    await call(`/v1/companies/${companyId}/projects`, owner.token, {
      name: "Pass 3 Cash & Export Reconciler",
    })
  ).id as string;
  const base = `/v1/projects/${p}`;
  for (const [acc, role] of [
    [manager, "manager"],
    [engineer, "engineer"],
  ] as const) {
    const inv = await call(`${base}/invitations`, owner.token, {
      email: acc.email,
      role,
    });
    await call("/v1/join", acc.token, { code: inv.code });
  }

  const loc = (
    await call(`${base}/dimensions/locations`, owner.token, { name: "Zone-1" })
  ).id as string;
  const pkg = (
    await call(`${base}/dimensions/packages`, owner.token, {
      name: "Pkg-Civil",
    })
  ).id as string;
  const img = imageFixture("png", 177);
  const doc = await call(`${base}/documents`, owner.token, {
    name: "Cash Reconciler Voucher",
    expectedRevision: 0,
    audience: "procurement",
    image: img,
  });
  const projDoc = await call(`${base}/documents`, owner.token, {
    name: "Site Spec R1",
    expectedRevision: 0,
    audience: "project",
    image: img,
  });

  // Intentionally omit approved project budget to verify missing-budget handling across cash-flow & tower
  await call(`${base}/boq`, owner.token, {
    operation: randomUUID(),
    expectedRevision: 0,
    currency: "INR",
    items: [
      {
        code: "ITEM-A",
        description: "Civil Foundation Pour",
        unit: "m³",
        quantity: "4.000",
        rate: "50.0000",
      },
    ],
  });
  await call(`${base}/boq/1/approve`, manager.token, {});
  await call(`${base}/cost-codes`, owner.token, {
    operation: randomUUID(),
    code: "CC-DIRECT",
    name: "Site Operations",
    description: "Direct site expenses",
    active: true,
    expectedRevision: 0,
  });

  // 1. INR Customer Invoices + Receipt (1,000.00 cleared in 2026-11) + Voided Receipt (400.00 must be excluded)
  const cust = await call(`${base}/receivables/customers`, owner.token, {
    operation: randomUUID(),
    code: "CUST-R3",
    name: "Metro Rail Authority",
  });
  const invInr = await call(`${base}/receivables`, owner.token, {
    operation: randomUUID(),
    customer: cust.id,
    reference: "AR-R3-INR",
    issuedOn: "2026-11-05",
    dueOn: "2026-12-30",
    currency: "INR",
    net: "1000.00",
    tax: "0.00",
    document: doc.id,
    documentRevision: 1,
    basis: "Milestone 1 Billing",
    replaces: null,
  });
  await call(`${base}/receivables/${invInr.id}/events`, manager.token, {
    operation: randomUUID(),
    expectedVersion: 0,
    action: "post",
    reason: "Approved AR billing",
  });
  const rcpt1000 = await call(`${base}/customer-receipts`, owner.token, {
    operation: randomUUID(),
    customer: cust.id,
    currency: "INR",
    reference: "CR-1000",
    receivedOn: "2026-11-15",
    amount: "1000.00",
    document: doc.id,
    documentRevision: 1,
    allocations: [{ invoice: invInr.id, amount: "1000.00" }],
  });
  await call(`${base}/customer-receipts/${rcpt1000.id}/events`, manager.token, {
    operation: randomUUID(),
    expectedVersion: 0,
    action: "clear",
    settledOn: "2026-11-15",
    reason: "Cleared on 2026-11-15 bank advice",
  });

  // Separate invoice + cleared-then-voided receipt INR 400.00 to prove void reversal exclusion
  const invVoid = await call(`${base}/receivables`, owner.token, {
    operation: randomUUID(),
    customer: cust.id,
    reference: "AR-R3-VOID",
    issuedOn: "2026-11-06",
    dueOn: "2026-12-30",
    currency: "INR",
    net: "400.00",
    tax: "0.00",
    document: doc.id,
    documentRevision: 1,
    basis: "Temporary claim reversed",
    replaces: null,
  });
  await call(`${base}/receivables/${invVoid.id}/events`, manager.token, {
    operation: randomUUID(),
    expectedVersion: 0,
    action: "post",
    reason: "Posted for bounce test",
  });
  const rcptVoid = await call(`${base}/customer-receipts`, owner.token, {
    operation: randomUUID(),
    customer: cust.id,
    currency: "INR",
    reference: "CR-VOID-400",
    receivedOn: "2026-11-16",
    amount: "400.00",
    document: doc.id,
    documentRevision: 1,
    allocations: [{ invoice: invVoid.id, amount: "400.00" }],
  });
  await call(`${base}/customer-receipts/${rcptVoid.id}/events`, manager.token, {
    operation: randomUUID(),
    expectedVersion: 0,
    action: "clear",
    settledOn: "2026-11-16",
    reason: "Provisional entry",
  });
  await call(`${base}/customer-receipts/${rcptVoid.id}/events`, owner.token, {
    operation: randomUUID(),
    expectedVersion: 1,
    action: "request_void",
    settledOn: null,
    reason: "Instrument dishonored",
  });
  await call(`${base}/customer-receipts/${rcptVoid.id}/events`, manager.token, {
    operation: randomUUID(),
    expectedVersion: 2,
    action: "void",
    settledOn: null,
    reason: "Reversed per bank bounce memo",
  });

  // 2. Direct Expense INR 250.00 with 100.00 cleared (2026-11-20) + voided 75.00 -> remaining direct payable 150.00
  const expDir = await call(`${base}/expenditures`, owner.token, {
    operation: randomUUID(),
    reference: "EXP-250",
    incurredOn: "2026-11-18",
    currency: "INR",
    amount: "250.00",
    code: "CC-DIRECT",
    codeRevision: 1,
    document: doc.id,
    documentRevision: 1,
    basis: "Site generator fuel & crew transport",
    sourceKind: null,
    sourceId: null,
  });
  await call(`${base}/expenditures/${expDir.id}/events`, manager.token, {
    operation: randomUUID(),
    expectedVersion: 0,
    action: "post",
    reason: "Approved direct site accrual",
  });
  const dirPay100 = await call(
    `${base}/expenditures/${expDir.id}/payments`,
    owner.token,
    {
      operation: randomUUID(),
      reference: "BANK-DIR-100",
      settledOn: "2026-11-20",
      amount: "100.00",
      document: doc.id,
      documentRevision: 1,
    },
  );
  await call(
    `${base}/expenditures/payments/${dirPay100.id}/events`,
    manager.token,
    {
      operation: randomUUID(),
      expectedVersion: 0,
      action: "clear",
      reason: "Bank statement confirmed 100",
    },
  );
  const dirPayVoid = await call(
    `${base}/expenditures/${expDir.id}/payments`,
    owner.token,
    {
      operation: randomUUID(),
      reference: "BANK-DIR-75-VOID",
      settledOn: "2026-11-21",
      amount: "75.00",
      document: doc.id,
      documentRevision: 1,
    },
  );
  await call(
    `${base}/expenditures/payments/${dirPayVoid.id}/events`,
    manager.token,
    {
      operation: randomUUID(),
      expectedVersion: 0,
      action: "clear",
      reason: "Mistaken clearing",
    },
  );
  await call(
    `${base}/expenditures/payments/${dirPayVoid.id}/events`,
    owner.token,
    {
      operation: randomUUID(),
      expectedVersion: 1,
      action: "request_void",
      reason: "Duplicate entry voided",
    },
  );
  await call(
    `${base}/expenditures/payments/${dirPayVoid.id}/events`,
    manager.token,
    {
      operation: randomUUID(),
      expectedVersion: 2,
      action: "void",
      reason: "Confirmed void",
    },
  );

  // 3. Contractor Cleared Payment INR 200.00 (2026-11-25)
  const ctr = await call(`${base}/contractors`, owner.token, {
    operation: randomUUID(),
    expectedRevision: 0,
    code: "CON-R3",
    name: "Apex Foundation Co",
    trade: "Piling",
    contact_email: "ap@apex-r3.test",
    active: true,
  });
  const wo = await call(`${base}/work-orders`, owner.token, {
    operation: randomUUID(),
    reference: "WO-R3-200",
    contractor: ctr.id,
    contractorRevision: 1,
    package: pkg,
    revision: 1,
    scope: "Excavation and PCC bed",
    lines: [{ code: "ITEM-A", quantity: "4.000", rate: "50.0000" }],
  });
  await call(`${base}/work-orders/${wo.id}/decision`, manager.token, {
    decision: "issued",
    reason: "Issued WO-R3-200",
  });
  const task = await call(`${base}/tasks`, owner.token, {
    name: "Foundation Pour R3",
    assignee: engineer.id,
    location_id: loc,
    package_id: pkg,
    unit: "m³",
    planned: "4",
    due: "2026-11-28",
  });
  const rep = await call(`${base}/reports`, engineer.token, {
    task_id: task.id,
    work_date: "2026-11-22",
    quantity: "4",
    notes: "4 m3 complete",
    photo: img,
    operation: randomUUID(),
  });
  await call(`${base}/reports/${rep.id}/review`, manager.token, {
    decision: "approved",
    reason: "Confirmed complete",
    version: 1,
  });
  const meas = await call(`${base}/measurements`, engineer.token, {
    operation: randomUUID(),
    report: rep.id,
    revision: 1,
    code: "ITEM-A",
    quantity: "4.000",
    particulars: "Foundation pit 1",
  });
  await call(`${base}/measurements/${meas.id}/review`, manager.token, {
    decision: "approved",
    reason: "Measured by QS",
  });
  const bill = await call(`${base}/contractor-bills`, owner.token, {
    operation: randomUUID(),
    order: wo.id,
    reference: "RA-R3-200",
    note: "Full completion claim",
    allocations: [{ measurement: meas.id, quantity: "4.000" }],
  });
  await call(`${base}/contractor-bills/${bill.id}/review`, manager.token, {
    decision: "accepted",
    reason: "Accepted bill 200",
  });
  await call(`${base}/payment-certificates/limits`, owner.token, {
    operation: randomUUID(),
    reviewer: manager.id,
    currency: "INR",
    ceiling: "5000.00",
    expectedRevision: 0,
    reason: "Cert limit R3",
  });
  const ipc = await call(`${base}/payment-certificates`, owner.token, {
    operation: randomUUID(),
    bill: bill.id,
    reference: "IPC-R3-200",
    periodFrom: "2026-11-01",
    periodTo: "2026-11-30",
    taxPercent: "0",
    advanceRecovery: "0.00",
    tdsPercent: "0",
    gstTdsPercent: "0",
    labourCessPercent: "0",
    withheldAmount: "0.00",
    document: projDoc.id,
    documentRevision: 1,
    note: "IPC 200 net",
  });
  await call(`${base}/payment-certificates/${ipc.id}/events`, manager.token, {
    operation: randomUUID(),
    expectedVersion: 0,
    action: "certify",
    reason: "Certified IPC-R3-200",
  });
  const disp200 = await call(`${base}/payment-disbursements`, owner.token, {
    operation: randomUUID(),
    certificate: ipc.id,
    disbursedOn: "2026-11-24",
    paymentMode: "NEFT",
    instrumentReference: "UTR-R3-200",
    amount: "200.00",
    accountNote: "Full IPC payment",
    document: doc.id,
    documentRevision: 1,
  });
  await call(
    `${base}/payment-disbursements/${disp200.id}/events`,
    manager.token,
    {
      operation: randomUUID(),
      expectedVersion: 0,
      action: "clear",
      settledOn: "2026-11-25",
      reason: "Cleared on 2026-11-25",
    },
  );

  // 4. Supplier Cleared Payment INR 50.00 (2026-12-05 in Month 2)
  const sup = await call(`${base}/suppliers`, owner.token, {
    operation: randomUUID(),
    expectedRevision: 0,
    code: "SUP-R3",
    name: "Bharat Aggregates",
    trade: "Aggregates",
    contact_email: "ar@bharat-r3.test",
    active: true,
  });
  const mat = await call(`${base}/materials`, owner.token, {
    operation: randomUUID(),
    expectedRevision: 0,
    code: "AGG-20",
    name: "20mm Crushed Aggregate",
    category: "Aggregates",
    unit: "t",
    specification: "IS 383",
    active: true,
  });
  await call(`${base}/receiving/warehouses`, owner.token, {
    operation: randomUUID(),
    expectedRevision: 0,
    code: "WH-R3",
    name: "Yard R3",
    location: "North Gate",
    active: true,
  });
  const mreq = await call(`${base}/requisitions`, engineer.token, {
    operation: randomUUID(),
    package: pkg,
    requiredBy: "2026-12-10",
    purpose: "Drainage layer",
    lines: [{ material: mat.id, revision: 1, quantity: "1.000" }],
  });
  await call(`${base}/requisitions/${mreq.id}/review`, manager.token, {
    decision: "approved",
    reason: "Req ok",
  });
  const rfq = await call(`${base}/rfqs`, owner.token, {
    operation: randomUUID(),
    requisition: mreq.id,
    closingDate: "2099-01-01",
    instructions: "Fixed",
    recipients: [{ supplier: sup.id, revision: 1 }],
  });
  const offer = await call(`${base}/rfqs/${rfq.id}/offers`, owner.token, {
    operation: randomUUID(),
    supplier: sup.id,
    reference: "Q-AGG-50",
    expectedRevision: 0,
    currency: "INR",
    receivedOn: todayUtc,
    validUntil: "2099-01-01",
    freight: "0.00",
    tax: "0.00",
    terms: "Ex-yard",
    document: doc.id,
    documentRevision: 1,
    lines: [{ material: mat.id, quantity: "1.000", rate: "50.0000" }],
  });
  await call(`${base}/purchase-orders/limits`, owner.token, {
    operation: randomUUID(),
    expectedRevision: 0,
    currency: "INR",
    ceiling: "5000.00",
    reason: "PO ceiling",
  });
  const po = await call(`${base}/purchase-orders`, owner.token, {
    operation: randomUUID(),
    offer: offer.id,
    deliveryOn: "2099-01-01",
    destination: "Yard R3",
    basis: "Single quote",
  });
  await call(`${base}/purchase-orders/${po.id}/review`, manager.token, {
    decision: "issued",
    reason: "Issued PO 50",
  });
  const grn = await call(`${base}/receiving`, engineer.token, {
    operation: randomUUID(),
    order: po.id,
    warehouse: "WH-R3",
    warehouseRevision: 1,
    reference: "GRN-R3-01",
    deliveryOn: todayUtc,
    lines: [
      {
        material: mat.id,
        batch: "B-R3",
        accepted: "1.000",
        rejected: "0.000",
        reason: "",
      },
    ],
  });
  const sinv = await call(`${base}/supplier-invoices`, owner.token, {
    operation: randomUUID(),
    order: po.id,
    reference: "SINV-50",
    expectedRevision: 0,
    issuedOn: todayUtc,
    currency: "INR",
    tax: "0.00",
    freight: "0.00",
    statedTotal: "50.00",
    document: doc.id,
    documentRevision: 1,
    lines: [
      {
        material: mat.id,
        quantity: "1.000",
        rate: "50.0000",
        allocations: [{ receipt: grn.id, batch: "B-R3", quantity: "1.000" }],
      },
    ],
  });
  await call(`${base}/supplier-invoices/${sinv.id}/review`, manager.token, {
    decision: "matched",
    reason: "Matched 50",
  });
  const spay50 = await call(`${base}/supplier-payments`, owner.token, {
    operation: randomUUID(),
    invoice: sinv.id,
    paidOn: "2026-12-05",
    paymentMode: "NEFT",
    instrumentReference: "SUP-50",
    amount: "50.00",
    accountNote: "Settled 50",
    document: doc.id,
    documentRevision: 1,
  });
  await call(`${base}/supplier-payments/${spay50.id}/events`, manager.token, {
    operation: randomUUID(),
    expectedVersion: 0,
    action: "clear",
    settledOn: "2026-12-05",
    reason: "Bank statement confirmed 50",
  });

  // 5. Unrelated USD ledger transactions (must remain strictly currency-isolated)
  const invUsd = await call(`${base}/receivables`, owner.token, {
    operation: randomUUID(),
    customer: cust.id,
    reference: "AR-R3-USD",
    issuedOn: "2026-12-01",
    dueOn: "2026-12-30",
    currency: "USD",
    net: "500.00",
    tax: "0.00",
    document: doc.id,
    documentRevision: 1,
    basis: "Export consultancy fee",
    replaces: null,
  });
  await call(`${base}/receivables/${invUsd.id}/events`, manager.token, {
    operation: randomUUID(),
    expectedVersion: 0,
    action: "post",
    reason: "Posted USD receivable",
  });
  const rcptUsd = await call(`${base}/customer-receipts`, owner.token, {
    operation: randomUUID(),
    customer: cust.id,
    currency: "USD",
    reference: "CR-USD-500",
    receivedOn: "2026-12-01",
    amount: "500.00",
    document: doc.id,
    documentRevision: 1,
    allocations: [{ invoice: invUsd.id, amount: "500.00" }],
  });
  await call(`${base}/customer-receipts/${rcptUsd.id}/events`, manager.token, {
    operation: randomUUID(),
    expectedVersion: 0,
    action: "clear",
    settledOn: "2026-12-01",
    reason: "Cleared USD wire",
  });
  const expUsd = await call(`${base}/expenditures`, owner.token, {
    operation: randomUUID(),
    reference: "EXP-USD-120",
    incurredOn: "2026-12-02",
    currency: "USD",
    amount: "120.00",
    code: "CC-DIRECT",
    codeRevision: 1,
    document: doc.id,
    documentRevision: 1,
    basis: "USD crane telemetry subscription",
    sourceKind: null,
    sourceId: null,
  });
  await call(`${base}/expenditures/${expUsd.id}/events`, manager.token, {
    operation: randomUUID(),
    expectedVersion: 0,
    action: "post",
    reason: "Posted USD direct cost",
  });
  const dirUsd = await call(
    `${base}/expenditures/${expUsd.id}/payments`,
    owner.token,
    {
      operation: randomUUID(),
      reference: "USD-WIRE-120",
      settledOn: "2026-12-02",
      amount: "120.00",
      document: doc.id,
      documentRevision: 1,
    },
  );
  await call(
    `${base}/expenditures/payments/${dirUsd.id}/events`,
    manager.token,
    {
      operation: randomUUID(),
      expectedVersion: 0,
      action: "clear",
      reason: "Cleared USD wire",
    },
  );

  // 6. Reconcile ALL API surfaces against EXPECTED hand-calculated ledger
  const cfAll = await call(`${base}/cash-flow`, owner.token);
  const cfInr = cfAll.currencies.find((c: any) => c.currency === "INR");
  const cfUsd = cfAll.currencies.find((c: any) => c.currency === "USD");
  assert.equal(cfInr.budget, null);
  assert.equal(cfInr.received, EXPECTED.inrReceived);
  assert.equal(cfInr.directExpenditure, EXPECTED.inrDirectCleared);
  assert.equal(cfInr.directOutstanding, EXPECTED.inrDirectRemaining);
  assert.equal(cfInr.cleared, EXPECTED.inrContractorCleared);
  assert.equal(cfInr.supplierCleared, EXPECTED.inrSupplierCleared);
  assert.equal(cfInr.totalClearedOutflows, EXPECTED.inrClearedOutflow);
  assert.equal(cfInr.netCleared, EXPECTED.inrNetCash);
  assert.equal(cfUsd.received, EXPECTED.usdReceived);
  assert.equal(cfUsd.totalClearedOutflows, EXPECTED.usdClearedOutflow);
  assert.equal(cfUsd.netCleared, EXPECTED.usdNetCash);

  // Month boundary isolation check (2026-11 vs 2026-12)
  const nov = await call(
    `${base}/cash-flow?currency=INR&from=2026-11&to=2026-11`,
    owner.token,
  );
  assert.equal(nov.periods.length, 1);
  assert.equal(nov.periods[0].month, "2026-11");
  assert.equal(nov.periods[0].received, EXPECTED.novemberInrReceived);
  assert.equal(
    nov.periods[0].totalClearedOutflows,
    EXPECTED.novemberInrOutflow,
  );
  assert.equal(nov.periods[0].netCleared, EXPECTED.novemberInrNet);

  const dec = await call(
    `${base}/cash-flow?currency=INR&from=2026-12&to=2026-12`,
    owner.token,
  );
  assert.equal(dec.periods.length, 1);
  assert.equal(dec.periods[0].month, "2026-12");
  assert.equal(dec.periods[0].received, EXPECTED.decemberInrReceived);
  assert.equal(
    dec.periods[0].totalClearedOutflows,
    EXPECTED.decemberInrOutflow,
  );
  assert.equal(dec.periods[0].netCleared, EXPECTED.decemberInrNet);

  // Financial reconciliation endpoint
  const rec = await call(`${base}/financial-reconciliation`, owner.token);
  const recInr = rec.stages.find((s: any) => s.currency === "INR");
  assert.equal(recInr.postedDirectExpenditure, EXPECTED.inrDirectPosted);
  assert.equal(recInr.clearedDirectExpenditure, EXPECTED.inrDirectCleared);
  assert.equal(recInr.remainingDirectPayable, EXPECTED.inrDirectRemaining);
  assert.equal(recInr.contractorClearedPaid, EXPECTED.inrContractorCleared);
  assert.equal(recInr.supplierClearedPaid, EXPECTED.inrSupplierCleared);
  assert.equal(recInr.customerReceiptsCleared, EXPECTED.inrReceived);
  assert.equal(recInr.netProjectCash, EXPECTED.inrNetCash);

  // Control Tower API
  const tower = await call(`${base}/control-tower?projectId=${p}`, owner.token);
  const towerInr = tower.currencyTotals.find((c: any) => c.currency === "INR");
  const towerUsd = tower.currencyTotals.find((c: any) => c.currency === "USD");
  assert.equal(towerInr.collectedCash, EXPECTED.inrReceived);
  assert.equal(towerInr.clearedOutflows, EXPECTED.inrClearedOutflow);
  assert.equal(towerInr.netCashFlow, EXPECTED.inrNetCash);
  assert.equal(towerUsd.collectedCash, EXPECTED.usdReceived);
  assert.equal(towerUsd.clearedOutflows, EXPECTED.usdClearedOutflow);
  assert.equal(towerUsd.netCashFlow, EXPECTED.usdNetCash);

  // 7. Reopen commercial.xlsx and verify every reconciler cell directly!
  const xlsxRes = await fetch(`${origin}${base}/exports/commercial.xlsx`, {
    headers: { Origin: origin, authorization: `Bearer ${owner.token}` },
  });
  assert.equal(xlsxRes.status, 200);
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(await xlsxRes.arrayBuffer());
  const recSheet = wb.getWorksheet("Financial Reconciliation");
  assert.ok(
    recSheet,
    "Commercial Excel must include Financial Reconciliation sheet",
  );
  const inrSheetRow = recSheet
    .getSheetValues()
    .find((r) => Array.isArray(r) && r[1] === "INR") as unknown[];
  assert.ok(inrSheetRow);
  assert.equal(Number(inrSheetRow[8]), 200); // Contractor Cleared
  assert.equal(Number(inrSheetRow[12]), 50); // Supplier Cleared
  assert.equal(Number(inrSheetRow[13]), 250); // Direct Expenditure (Posted)
  assert.equal(Number(inrSheetRow[14]), 100); // Direct Expenditure Cleared
  assert.equal(Number(inrSheetRow[15]), 150); // Remaining Direct Payable
  assert.equal(Number(inrSheetRow[17]), 1000); // Customer Receipts
  assert.equal(Number(inrSheetRow[18]), 650); // Net Project Cash

  const usdSheetRow = recSheet
    .getSheetValues()
    .find((r) => Array.isArray(r) && r[1] === "USD") as unknown[];
  assert.ok(usdSheetRow, "Commercial Excel must keep USD in its own row");
  assert.equal(Number(usdSheetRow[8]), 0); // Contractor Cleared
  assert.equal(Number(usdSheetRow[12]), 0); // Supplier Cleared
  assert.equal(Number(usdSheetRow[13]), 120); // Direct Expenditure (Posted)
  assert.equal(Number(usdSheetRow[14]), 120); // Direct Expenditure Cleared
  assert.equal(Number(usdSheetRow[15]), 0); // Remaining Direct Payable
  assert.equal(Number(usdSheetRow[17]), 500); // Customer Receipts
  assert.equal(Number(usdSheetRow[18]), 380); // Net Project Cash

  // 8. Reopen Control Tower PDF & IPC PDF and verify decompressed text matches exact labels, currency & figures
  const ctPdfRes = await fetch(
    `${origin}${base}/control-tower/export.pdf?projectId=${p}`,
    {
      headers: { Origin: origin, authorization: `Bearer ${owner.token}` },
    },
  );
  assert.equal(ctPdfRes.status, 200);
  const ctPdfText = extractPdfText(Buffer.from(await ctPdfRes.arrayBuffer()));
  assert.match(
    ctPdfText,
    /Currency:\s*INR[\s\S]{0,400}Budget:\s*Unavailable[\s\S]{0,400}Net Cash:\s*650\.00\s*\(In:\s*1000\.00,\s*Out:\s*350\.00\)/,
  );
  assert.match(
    ctPdfText,
    /Currency:\s*USD[\s\S]{0,400}Budget:\s*Unavailable[\s\S]{0,400}Net Cash:\s*380\.00\s*\(In:\s*500\.00,\s*Out:\s*120\.00\)/,
  );

  const ipcPdfRes = await fetch(
    `${origin}${base}/payment-certificates/${ipc.id}/export.pdf`,
    {
      headers: { Origin: origin, authorization: `Bearer ${owner.token}` },
    },
  );
  assert.equal(ipcPdfRes.status, 200);
  const ipcPdfText = extractPdfText(Buffer.from(await ipcPdfRes.arrayBuffer()));
  assert.match(
    ipcPdfText,
    /IPC-R3-200[\s\S]{0,800}Gross Certified Value[\s\S]{0,200}INR 200\.00/,
  );

  // 9. Reconcile PostgreSQL source rows directly against API cash-flow IDs (excluding voided entries)
  const dbInrOutflows = (
    await db.query(
      `SELECT id FROM payment_disbursement_register WHERE project_id=$1 AND currency='INR' AND status='cleared'
       UNION ALL
       SELECT id FROM supplier_payment_register WHERE project_id=$1 AND currency='INR' AND status='cleared'
       UNION ALL
       SELECT id FROM direct_expense_payment_register WHERE project_id=$1 AND currency='INR' AND status='cleared'`,
      [p],
    )
  ).rows.map((r) => r.id as string);
  assert.equal(dbInrOutflows.length, 3);
  const inrAllPeriods = await call(
    `${base}/cash-flow?currency=INR`,
    owner.token,
  );
  const entryIds = new Set(
    (inrAllPeriods.sources as Array<{ id: string }>).map((e) => e.id),
  );
  for (const srcId of dbInrOutflows) {
    assert.ok(
      entryIds.has(srcId),
      `Missing source outflow ${srcId} in cash-flow sources`,
    );
  }
}
