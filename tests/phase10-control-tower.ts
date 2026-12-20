import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import ExcelJS from "exceljs";
import type { Pool } from "pg";
import { imageFixture } from "./image.mjs";

type Call = (
  path: string,
  token?: string,
  body?: unknown,
  expected?: number,
) => Promise<any>;

export async function checkPhase10ControlTower(
  call: Call,
  origin: string,
  _db: Pool,
  accounts: {
    owner: { id: string; token: string; email: string };
    manager: { id: string; token: string; email: string };
    engineer: { id: string; token: string; email: string };
    outsider: { id: string; token: string; email: string };
    restrictedApprover: { id: string; token: string; email: string };
  },
  companyId: string,
) {
  const { owner, manager, engineer, outsider, restrictedApprover } = accounts;
  const todayUtc = new Date().toISOString().slice(0, 10);
  const photo = imageFixture("png", 251);

  async function setupProject(
    name: string,
    currency: "INR" | "USD",
    inviteMgr: boolean,
  ) {
    const p = (
      await call("/v1/companies/" + companyId + "/projects", owner.token, {
        name,
      })
    ).id as string;
    const base = "/v1/projects/" + p;
    const approver = inviteMgr ? manager : restrictedApprover;
    const inv = await call(base + "/invitations", owner.token, {
      email: approver.email,
      role: "manager",
    });
    await call("/v1/join", approver.token, { code: inv.code });
    const engInv = await call(base + "/invitations", owner.token, {
      email: engineer.email,
      role: "engineer",
    });
    await call("/v1/join", engineer.token, { code: engInv.code });
    const doc = await call(base + "/documents", owner.token, {
      name: "Control Tower Spec",
      expectedRevision: 0,
      audience: "project",
      image: photo,
    });
    await call(base + "/boq", owner.token, {
      operation: randomUUID(),
      expectedRevision: 0,
      currency,
      items: [
        {
          code: "CW-01",
          description: "Civil Works Package",
          unit: "m³",
          quantity: "100.000",
          rate: "1000.0000",
        },
      ],
    });
    await call(base + "/boq/1/approve", approver.token, {});
    if (!inviteMgr)
      await call(base + "/members/" + approver.id + "/revoke", owner.token, {});
    await call(base + "/cost-codes", owner.token, {
      operation: randomUUID(),
      code: "CIV-01",
      name: "Civil Foundation Cost",
      description: "Civil site works",
      active: true,
      expectedRevision: 0,
    });
    return { id: p, base, docId: doc.id as string };
  }

  // Project A: INR with approved forecast, expenditure, receivable, cleared receipt, calendar/schedule variance
  const projA = await setupProject("CT-Alpha-INR", "INR", true);
  await call(projA.base + "/budgets/limits", owner.token, {
    operation: randomUUID(),
    reviewer: manager.id,
    currency: "INR",
    ceiling: "500000.00",
    expectedRevision: 0,
    reason: "INR budget authority",
  });
  const bgtA = await call(projA.base + "/budgets", owner.token, {
    operation: randomUUID(),
    currency: "INR",
    expectedRevision: 0,
    basis: "Project A budget INR 100,000",
    lines: [{ code: "CIV-01", revision: 1, amount: "100000.00" }],
  });
  const expA = await call(projA.base + "/expenditures", owner.token, {
    operation: randomUUID(),
    reference: "EXP-CT-A1",
    incurredOn: todayUtc,
    currency: "INR",
    amount: "25000.00",
    code: "CIV-01",
    codeRevision: 1,
    document: projA.docId,
    documentRevision: 1,
    basis: "Site dewatering & formwork direct cost",
    sourceKind: null,
    sourceId: null,
  });
  await call(
    projA.base + "/expenditures/" + expA.id + "/events",
    manager.token,
    {
      operation: randomUUID(),
      action: "post",
      reason: "Post Alpha direct expenditure",
      expectedVersion: 0,
    },
  );
  const pending = await call(
    projA.base + "/control-tower?projectId=" + projA.id,
    manager.token,
  );
  for (const row of [
    pending.projects[0].currencies[0],
    pending.currencyTotals[0],
  ]) {
    assert.equal(row.actualCost, "25000.00");
    assert.equal(row.budgetTotal, null);
    assert.equal(row.budgetVariance, null);
    assert.equal(row.forecastVariance, null);
  }
  await call(projA.base + "/budgets/" + bgtA.id + "/review", manager.token, {
    operation: randomUUID(),
    decision: "approved",
    reason: "Approve Alpha INR budget",
  });
  const custA = await call(projA.base + "/receivables/customers", owner.token, {
    operation: randomUUID(),
    code: "CLIENT-CT",
    name: "Metro Rail Corp",
  });
  const invA = await call(projA.base + "/receivables", owner.token, {
    operation: randomUUID(),
    customer: custA.id,
    reference: "AR-CT-01",
    issuedOn: todayUtc,
    dueOn: "2099-01-01",
    currency: "INR",
    net: "60000.00",
    tax: "10800.00",
    document: projA.docId,
    documentRevision: 1,
    basis: "Alpha Milestone 1",
    replaces: null,
  });
  await call(
    projA.base + "/receivables/" + invA.id + "/events",
    manager.token,
    {
      operation: randomUUID(),
      expectedVersion: 0,
      action: "post",
      reason: "Post Alpha claim",
    },
  );
  const rcptA = await call(projA.base + "/customer-receipts", owner.token, {
    operation: randomUUID(),
    customer: custA.id,
    currency: "INR",
    reference: "CR-CT-01",
    receivedOn: todayUtc,
    amount: "40000.00",
    document: projA.docId,
    documentRevision: 1,
    allocations: [{ invoice: invA.id, amount: "40000.00" }],
  });
  await call(
    projA.base + "/customer-receipts/" + rcptA.id + "/events",
    manager.token,
    {
      operation: randomUUID(),
      expectedVersion: 0,
      action: "clear",
      settledOn: todayUtc,
      reason: "Bank settlement cleared",
    },
  );
  const unpaid = await call(
    projA.base + "/control-tower?projectId=" + projA.id,
    manager.token,
  );
  assert.equal(
    unpaid.currencyTotals.find((t: any) => t.currency === "INR").netCashFlow,
    "40000.00",
  );
  const directPayment = await call(
    projA.base + "/expenditures/" + expA.id + "/payments",
    owner.token,
    {
      operation: randomUUID(),
      reference: "BANK-ALPHA-01",
      amount: "25000.00",
      settledOn: todayUtc,
      document: projA.docId,
      documentRevision: 1,
    },
  );
  const directEvents =
    projA.base + "/expenditures/payments/" + directPayment.id + "/events";
  await call(directEvents, manager.token, {
    operation: randomUUID(),
    expectedVersion: 0,
    action: "clear",
    reason: "Bank advice verified",
  });
  const dated = await call(
    projA.base +
      "/control-tower?projectId=" +
      projA.id +
      "&from=" +
      todayUtc +
      "&to=" +
      todayUtc,
    manager.token,
  );
  assert.equal(
    dated.currencyTotals.find((t: any) => t.currency === "INR").netCashFlow,
    "15000.00",
  );
  const fcBasisA = (
    await call(projA.base + "/cost-forecasts", owner.token)
  ).bases.find((b: any) => b.currency === "INR");
  const fcA = await call(projA.base + "/cost-forecasts", owner.token, {
    operation: randomUUID(),
    currency: "INR",
    expectedRevision: 0,
    basisKey: fcBasisA.basisKey,
    assumptions: "Remaining slab work ETC INR 65,000",
    document: projA.docId,
    documentRevision: 1,
    lines: fcBasisA.lines.map((l: any) => ({
      code: l.code,
      revision: l.revision,
      etc: "65000.00",
      assumption: "Remaining concrete cost",
    })),
  });
  await call(
    projA.base + "/cost-forecasts/" + fcA.id + "/review",
    manager.token,
    {
      operation: randomUUID(),
      decision: "approved",
      reason: "Approve EAC INR 90,000",
    },
  );

  // Schedule baseline + activity slip on Alpha (2d duration increase -> schedule variance +2d)
  await call(projA.base + "/calendars", owner.token, {
    operation: randomUUID(),
    code: "CT-CAL",
    name: "Standard 6-day site week",
    timeZone: "Asia/Kolkata",
    workingDays: [1, 2, 3, 4, 5, 6],
    exceptions: [],
    expectedRevision: 0,
    reason: "Project calendar setup",
  });
  await call(projA.base + "/activity-network", owner.token, {
    operation: randomUUID(),
    code: "CT-SLAB",
    name: "Foundation Pour",
    task: null,
    calendar: "CT-CAL",
    calendarRevision: 1,
    earliestStart: "2027-02-01",
    duration: 5,
    predecessors: [],
    dependencyLinks: [],
    expectedRevision: 0,
    reason: "Initial baseline activity",
  });
  const netA = await call(projA.base + "/activity-network", owner.token);
  const baseSubA = await call(
    projA.base + "/activity-network/baselines",
    owner.token,
    {
      operation: randomUUID(),
      name: "Alpha Baseline V1",
      reason: "Freeze baseline v1",
      networkHash: netA.networkHash,
    },
  );
  await call(
    projA.base + "/activity-network/baselines/reviews",
    manager.token,
    {
      operation: randomUUID(),
      version: baseSubA.version,
      decision: "approved",
      reason: "Approve baseline v1",
    },
  );
  await call(projA.base + "/activity-network", owner.token, {
    operation: randomUUID(),
    code: "CT-SLAB",
    name: "Foundation Pour",
    task: null,
    calendar: "CT-CAL",
    calendarRevision: 1,
    earliestStart: "2027-02-01",
    duration: 7,
    predecessors: [],
    dependencyLinks: [],
    expectedRevision: 1,
    reason: "Scope duration increased by 2 working days",
  });

  // Project B: USD without approved forecast (verifies explicit missing-data handling)
  const projB = await setupProject("CT-Beta-USD", "USD", true);
  const expB = await call(projB.base + "/expenditures", owner.token, {
    operation: randomUUID(),
    reference: "EXP-CT-B1",
    incurredOn: todayUtc,
    currency: "USD",
    amount: "10000.00",
    code: "CIV-01",
    codeRevision: 1,
    document: projB.docId,
    documentRevision: 1,
    basis: "Beta site mobilization",
    sourceKind: null,
    sourceId: null,
  });
  const unposted = await call(
    projB.base + "/control-tower?projectId=" + projB.id,
    manager.token,
  );
  assert.deepEqual(unposted.projects[0].currencies, []);
  await call(
    projB.base + "/expenditures/" + expB.id + "/events",
    manager.token,
    {
      operation: randomUUID(),
      action: "post",
      reason: "Post Beta expenditure",
      expectedVersion: 0,
    },
  );

  // An expense-only project must agree exactly with the full ledger plan.
  // The combined read includes Alpha's forecast, receipt and approved budget.
  const betaQuery = projB.base + "/control-tower?projectId=" + projB.id;
  const betaOnly = async (suffix = "") => {
    const snapshot = await call(betaQuery + suffix, manager.token);
    assert.equal(snapshot.projects.length, 1);
    return snapshot.projects[0];
  };
  const direct = await betaOnly();
  const combined = await call(projB.base + "/control-tower", manager.token);
  assert.deepEqual(
    direct,
    combined.projects.find((row: { id: string }) => row.id === projB.id),
  );
  assert.equal(direct.currencies[0].actualCost, "10000.00");
  assert.equal(direct.currencies[0].budgetTotal, null);
  assert.deepEqual((await betaOnly("&currency=INR")).currencies, []);
  assert.equal(
    (await betaOnly("&from=2099-01-01")).currencies[0].actualCost,
    "0.00",
  );

  await call(projB.base + "/budgets/limits", owner.token, {
    operation: randomUUID(),
    reviewer: manager.id,
    currency: "USD",
    ceiling: "100000.00",
    expectedRevision: 0,
    reason: "USD budget authority",
  });
  const bgtB = await call(projB.base + "/budgets", owner.token, {
    operation: randomUUID(),
    currency: "USD",
    expectedRevision: 0,
    basis: "Project B budget USD 50,000",
    lines: [{ code: "CIV-01", revision: 1, amount: "50000.00" }],
  });
  await call(projB.base + "/budgets/" + bgtB.id + "/review", manager.token, {
    operation: randomUUID(),
    decision: "approved",
    reason: "Approve Beta USD budget",
  });
  const afterBudget = await betaOnly();
  assert.equal(afterBudget.currencies[0].budgetTotal, "50000.00");
  assert.equal(afterBudget.currencies[0].budgetVariance, "40000.00");
  const withOtherLedgers = await call(
    projB.base + "/control-tower",
    manager.token,
  );
  assert.deepEqual(
    afterBudget,
    withOtherLedgers.projects.find(
      (row: { id: string }) => row.id === projB.id,
    ),
  );

  // Project C: Restricted project (INR 999,999 budget -> owner ONLY, manager NOT member)
  const projC = await setupProject("CT-Gamma-Restricted", "INR", false);
  await call(projC.base + "/budgets/limits", owner.token, {
    operation: randomUUID(),
    reviewer: owner.id,
    currency: "INR",
    ceiling: "2000000.00",
    expectedRevision: 0,
    reason: "Owner-only budget ceiling",
  });
  // Second manager needed to approve budget in real flow: invite another manager or owner posts & check isolation via unapproved/restricted!
  // Actually add mgr outsider? No, keep Project C isolated from `manager` (mgr can NEVER access projC)!
  await call(projC.base + "/expenditures", owner.token, {
    operation: randomUUID(),
    reference: "EXP-CT-C1",
    incurredOn: todayUtc,
    currency: "INR",
    amount: "111111.00",
    code: "CIV-01",
    codeRevision: 1,
    document: projC.docId,
    documentRevision: 1,
    basis: "Restricted cost",
    sourceKind: null,
    sourceId: null,
  });

  // RBAC: engineer gets 403, outsider gets 404
  await call(projA.base + "/control-tower", engineer.token, undefined, 403);
  await call(projA.base + "/control-tower", outsider.token, undefined, 404);
  // Manager filtering for restricted Project C gets 404
  await call(
    projA.base + "/control-tower?projectId=" + projC.id,
    manager.token,
    undefined,
    404,
  );

  // Verify manager sees Project A (INR) + Project B (USD), excluded from Project C
  const ct = await call(projA.base + "/control-tower", manager.token);
  assert.ok(ct.kpiDictionary.length >= 8);
  assert.equal(ct.projects.length, 2);
  assert.ok(!ct.projects.some((p: any) => p.id === projC.id));

  const inrTot = ct.currencyTotals.find((c: any) => c.currency === "INR");
  const usdTot = ct.currencyTotals.find((c: any) => c.currency === "USD");
  assert.ok(inrTot && usdTot);
  assert.equal(inrTot.budgetTotal, "100000.00");
  assert.equal(inrTot.actualCost, "25000.00");
  assert.equal(inrTot.budgetVariance, "75000.00");
  assert.equal(inrTot.forecastEac, "90000.00");
  assert.equal(inrTot.forecastVariance, "10000.00");
  assert.equal(inrTot.billedRevenueNet, "60000.00");
  assert.equal(inrTot.actualMargin, "35000.00");
  assert.equal(inrTot.forecastMargin, "-30000.00");
  const windowed = await call(
    projA.base + "/control-tower?currency=INR&from=2099-01-01",
    manager.token,
  );
  assert.equal(windowed.currencyTotals[0].forecastMargin, null);
  assert.equal(
    windowed.projects.find((p: any) => p.id === projA.id).currencies[0]
      .forecastMargin,
    null,
  );
  assert.equal(inrTot.netCashFlow, "15000.00");

  // USD has no approved cost forecast -> explicit null (never 0)
  assert.equal(usdTot.budgetTotal, "50000.00");
  assert.equal(usdTot.actualCost, "10000.00");
  assert.equal(usdTot.forecastEac, null);
  assert.equal(usdTot.forecastMargin, null);
  const ctBeta = ct.projects.find((p: any) => p.id === projB.id);
  assert.equal(ctBeta.currencies[0].hasApprovedForecast, false);
  assert.equal(
    ctBeta.currencies[0].missingForecastReason,
    "No approved cost forecast in this currency",
  );

  // Alpha schedule slip (+2d duration on 6d cal >= +2 calendar days -> critical health)
  const ctAlpha = ct.projects.find((p: any) => p.id === projA.id);
  assert.ok(ctAlpha.finishVarianceDays > 0);
  assert.equal(ctAlpha.healthStatus, "critical");

  // Verify Excel (.xlsx) and PDF (.pdf) exports reconcile to active currency=INR filter
  const xlsxRes = await fetch(
    origin + projA.base + "/control-tower/export.xlsx?currency=INR",
    { headers: { Origin: origin, Authorization: "Bearer " + manager.token } },
  );
  assert.equal(xlsxRes.status, 200);
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(Buffer.from(await xlsxRes.arrayBuffer()) as any);
  const totSheet = wb.getWorksheet("Currency Totals")!;
  assert.equal(totSheet.rowCount, 2); // header + 1 INR row ONLY (USD excluded!)
  assert.equal(totSheet.getRow(2).getCell(1).value, "INR");
  assert.equal(totSheet.getRow(2).getCell(2).value, 100000);
  assert.equal(totSheet.getRow(2).getCell(4).value, 25000);
  assert.equal(totSheet.getRow(2).getCell(6).value, 90000);
  assert.equal(totSheet.getRow(2).getCell(12).value, 15000);
  assert.equal(totSheet.getRow(2).getCell(14).value, -30000);

  const pdfRes = await fetch(
    origin + projA.base + "/control-tower/export.pdf?currency=INR",
    { headers: { Origin: origin, Authorization: "Bearer " + manager.token } },
  );
  assert.equal(pdfRes.status, 200);
  const pdfBuf = Buffer.from(await pdfRes.arrayBuffer());
  assert.ok(pdfBuf.subarray(0, 5).toString("ascii") === "%PDF-");
  assert.ok(pdfBuf.length > 1000);

  // Invalid date range rejected
  await call(
    projA.base + "/control-tower?from=2027-05-02&to=2027-05-01",
    manager.token,
    undefined,
    400,
  );

  await call(directEvents, owner.token, {
    operation: randomUUID(),
    expectedVersion: 1,
    action: "request_void",
    reason: "Duplicate bank entry",
  });
  await call(
    directEvents,
    owner.token,
    {
      operation: randomUUID(),
      expectedVersion: 2,
      action: "void",
      reason: "Self review denied",
    },
    403,
  );
  await call(directEvents, manager.token, {
    operation: randomUUID(),
    expectedVersion: 2,
    action: "void",
    reason: "Verified bank correction",
  });
  // Late correction: reverse Project A INR expenditure (25,000) -> verify Control Tower & export update
  await call(projA.base + "/expenditures/" + expA.id + "/events", owner.token, {
    operation: randomUUID(),
    action: "request_reversal",
    reason: "Entered under wrong project",
    expectedVersion: 1,
  });
  await call(
    projA.base + "/expenditures/" + expA.id + "/events",
    manager.token,
    {
      operation: randomUUID(),
      action: "reverse",
      reason: "Confirm expenditure reversal",
      expectedVersion: 2,
    },
  );
  const ctAfterRev = await call(
    projA.base + "/control-tower?currency=INR",
    manager.token,
  );
  const inrAfterRev = ctAfterRev.currencyTotals[0];
  assert.equal(inrAfterRev.actualCost, "0.00");
  assert.equal(inrAfterRev.budgetVariance, "100000.00");
  assert.equal(inrAfterRev.actualMargin, "60000.00");
  assert.equal(inrAfterRev.netCashFlow, "40000.00");

  // Grant revocation: revoke manager from Project B -> USD disappears immediately
  await call(
    projB.base + "/members/" + manager.id + "/revoke",
    owner.token,
    {},
  );
  const overview = projA.base + "/control-tower";
  const [ctAfterGrantRev, ownerOverview] = await Promise.all([
    call(overview, manager.token),
    call(overview, owner.token),
    call(overview, engineer.token, undefined, 403),
    call(overview, outsider.token, undefined, 404),
  ]);
  const beta = ownerOverview.projects.find(
    (p: { id: string }) => p.id === projB.id,
  );
  assert.ok(beta);
  assert.equal(
    beta.currencies.find((c: { currency: string }) => c.currency === "USD")
      .actualCost,
    "10000.00",
  );
  assert.deepEqual(
    ctAfterGrantRev.availableProjects.map((p: { id: string }) => p.id),
    [projA.id],
  );
  assert.equal(ctAfterGrantRev.projects.length, 1);
  assert.equal(ctAfterGrantRev.currencyTotals.length, 1);
  assert.equal(ctAfterGrantRev.currencyTotals[0].currency, "INR");
  await call(
    projA.base + "/control-tower?projectId=" + projB.id,
    manager.token,
    undefined,
    404,
  );
}
