import ExcelJS from "exceljs";

export type SummaryCurrencyRow = {
  currency: string;
  issuedCommitment: string;
  uncertifiedBills: number;
  uncertifiedGross: string;
  certifiedCount: number;
  certifiedPayable: string;
  clearedPaid: string;
  pendingDisbursement: string;
  pastDueInFlight: string;
  outstandingPayable: string;
};

export type BoqVariationRow = {
  code: string;
  description: string;
  unit: string;
  currency: string;
  boqQty: string;
  boqRate: string;
  boqAmount: string;
  orderReference: string | null;
  issuedQty: string | null;
  effectiveQty: string | null;
  effectiveRate: string | null;
  effectiveAmount: string | null;
  qtyDelta: string | null;
  amountDelta: string | null;
};

export type MeasurementBookRow = {
  itemCode: string;
  description: string;
  unit: string;
  locationReference: string;
  previousQty: string;
  currentQty: string;
  cumulativeQty: string;
  rate: string;
  amount: string;
  billStatus: string;
};

export type CertificateWorkbookRow = {
  certificateNumber: number;
  reference: string;
  billReference: string;
  orderReference: string;
  contractor: string;
  period: string;
  currency: string;
  grossCertified: string;
  taxPercent: string;
  taxAmount: string;
  grossIncludingTax: string;
  contractRetention: string;
  contractDeduction: string;
  advanceRecovery: string;
  tdsAmount: string;
  gstTdsAmount: string;
  labourCessAmount: string;
  totalRecoveries: string;
  withheldAmount: string;
  netPayable: string;
  status: string;
  preparer: string;
  certifierName: string | null;
};

export type DisbursementWorkbookRow = {
  certificateReference: string;
  certificateNumber: number;
  contractor: string;
  trancheNumber: number;
  paymentMode: string;
  instrumentReference: string;
  disbursedOn: string;
  dueDate: string | null;
  settledOn: string | null;
  status: string;
  currency: string;
  amount: string;
  accountNote: string;
  preparer: string;
  clearedByName: string | null;
};

export type ProfitabilityWorkbookRow = {
  currency: string;
  estimateTotal: string | null;
  budgetTotal: string | null;
  committedCost: string;
  actualCost: string;
  billedRevenueNet: string;
  billedRevenueTax: string;
  collectedCash: string;
  clearedCashOutflows: string;
  actualMargin: string;
  actualMarginPercent: string | null;
  cashMargin: string;
  forecastEac: string | null;
  forecastMargin: string | null;
};

export type ReconciliationWorkbookRow = {
  currency: string;
  boqTotal: string;
  estimateTotal: string;
  budgetTotal: string;
  totalCommitments: string;
  acceptedBillsGross: string;
  certifiedIpcNet: string;
  contractorClearedPaid: string;
  retentionWithheld: string;
  retentionClearedPaid: string;
  matchedSupplierInvoices: string;
  supplierClearedPaid: string;
  postedDirectExpenditure: string;
  clearedDirectExpenditure: string;
  remainingDirectPayable: string;
  receivableGross: string;
  customerReceiptsCleared: string;
  netProjectCash: string;
};

export type CommercialWorkbookData = {
  projectName: string;
  summary: SummaryCurrencyRow[];
  boqVariations: BoqVariationRow[];
  measurementBook: MeasurementBookRow[];
  certificates: CertificateWorkbookRow[];
  disbursements: DisbursementWorkbookRow[];
  profitability?: ProfitabilityWorkbookRow[];
  reconciliation?: ReconciliationWorkbookRow[];
};

const CURRENCY_FMT = "#,##0.00";
const QTY_FMT = "#,##0.000";
const RATE_FMT = "#,##0.0000";
const PCT_FMT = "0.000";

function safeText(value: string | null | undefined): string {
  if (!value) return "";
  const normalized = String(value).replace(/\r\n?/g, "\n");
  return /^\s*[=+\-@\t\r]/.test(normalized) ? `'${normalized}` : normalized;
}

// Excel retains 15 significant decimal digits in a numeric cell. Preserve the
// original decimal as text when a workbook number would change ledger values.
function num(value: string | null | undefined): number | string | null {
  if (value == null || value === "") return null;
  const digits = value.replace(/[-.]/g, "").replace(/^0+|0+$/g, "");
  return digits.length > 15 ? value : Number(value);
}

function styleAndFitSheet(
  sheet: ExcelJS.Worksheet,
  numericFormats: Record<number, string>,
) {
  sheet.views = [{ state: "frozen", ySplit: 1 }];
  const header = sheet.getRow(1);
  header.font = { bold: true, color: { argb: "FFFFFFFF" } };
  header.fill = {
    type: "pattern",
    pattern: "solid",
    fgColor: { argb: "FF173142" },
  };
  header.alignment = { vertical: "middle" };
  header.height = 22;

  sheet.eachRow((row, rowNumber) => {
    if (rowNumber === 1) return;
    for (const [colIdx, fmt] of Object.entries(numericFormats)) {
      const cell = row.getCell(Number(colIdx));
      if (typeof cell.value === "number") {
        cell.numFmt = fmt;
      }
    }
  });

  sheet.columns.forEach((col) => {
    let max = 10;
    col.eachCell?.({ includeEmpty: false }, (cell) => {
      const len = String(cell.value ?? "").length;
      if (len > max) max = len;
    });
    col.width = Math.min(48, Math.max(12, max + 3));
  });
}

function cents(value: string): bigint {
  const [whole, fraction = ""] = value.replace(/^-/, "").split(".");
  const amount = BigInt(whole) * 100n + BigInt(fraction.padEnd(2, "0"));
  return value.startsWith("-") ? -amount : amount;
}

function totalCell(value: bigint) {
  const amount = value < 0n ? -value : value;
  return num(
    (value < 0n ? "-" : "") +
      (amount / 100n).toString() +
      "." +
      (amount % 100n).toString().padStart(2, "0"),
  );
}

export async function renderCommercialWorkbook(
  data: CommercialWorkbookData,
): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = "Construction OS";
  wb.created = new Date();

  // 1. Commercial Summary
  const summarySheet = wb.addWorksheet("Commercial Summary");
  summarySheet.addRow([
    "Currency",
    "Issued Commitment",
    "Uncertified Bills",
    "Uncertified Gross",
    "Certified IPCs",
    "Certified Net Payable",
    "Cleared Paid",
    "Pending In-Flight",
    "Overdue In-Flight",
    "Remaining Outstanding",
  ]);
  for (const r of data.summary) {
    summarySheet.addRow([
      safeText(r.currency),
      num(r.issuedCommitment),
      r.uncertifiedBills,
      num(r.uncertifiedGross),
      r.certifiedCount,
      num(r.certifiedPayable),
      num(r.clearedPaid),
      num(r.pendingDisbursement),
      num(r.pastDueInFlight),
      num(r.outstandingPayable),
    ]);
  }
  styleAndFitSheet(summarySheet, {
    2: CURRENCY_FMT,
    3: "#,##0",
    4: CURRENCY_FMT,
    5: "#,##0",
    6: CURRENCY_FMT,
    7: CURRENCY_FMT,
    8: CURRENCY_FMT,
    9: CURRENCY_FMT,
    10: CURRENCY_FMT,
  });

  // 2. BOQ & Variations
  const boqSheet = wb.addWorksheet("BOQ & Variations");
  boqSheet.addRow([
    "BOQ Code",
    "Description",
    "Unit",
    "Currency",
    "BOQ Qty",
    "BOQ Rate",
    "BOQ Amount",
    "WO Ref",
    "Issued WO Qty",
    "Effective WO Qty",
    "Effective WO Rate",
    "Effective WO Amount",
    "Net Qty Delta",
    "Net Amount Delta",
  ]);
  for (const r of data.boqVariations) {
    boqSheet.addRow([
      safeText(r.code),
      safeText(r.description),
      safeText(r.unit),
      safeText(r.currency),
      num(r.boqQty),
      num(r.boqRate),
      num(r.boqAmount),
      safeText(r.orderReference),
      num(r.issuedQty),
      num(r.effectiveQty),
      num(r.effectiveRate),
      num(r.effectiveAmount),
      num(r.qtyDelta),
      num(r.amountDelta),
    ]);
  }
  styleAndFitSheet(boqSheet, {
    5: QTY_FMT,
    6: RATE_FMT,
    7: CURRENCY_FMT,
    9: QTY_FMT,
    10: QTY_FMT,
    11: RATE_FMT,
    12: CURRENCY_FMT,
    13: QTY_FMT,
    14: CURRENCY_FMT,
  });

  // 3. Measurement Book (MB)
  const mbSheet = wb.addWorksheet("Measurement Book (MB)");
  mbSheet.addRow([
    "Item Code",
    "Description",
    "Unit",
    "Location / Reference",
    "Nos.",
    "L",
    "B",
    "D",
    "Previous Qty",
    "Current Qty",
    "Cumulative Qty",
    "Rate",
    "Amount",
    "Bill / Status",
  ]);
  for (const r of data.measurementBook) {
    mbSheet.addRow([
      safeText(r.itemCode),
      safeText(r.description),
      safeText(r.unit),
      safeText(r.locationReference),
      null,
      null,
      null,
      null,
      num(r.previousQty),
      num(r.currentQty),
      num(r.cumulativeQty),
      num(r.rate),
      num(r.amount),
      safeText(r.billStatus),
    ]);
  }
  styleAndFitSheet(mbSheet, {
    9: QTY_FMT,
    10: QTY_FMT,
    11: QTY_FMT,
    12: RATE_FMT,
    13: CURRENCY_FMT,
  });

  // 4. RA Bills & Certificates
  const certSheet = wb.addWorksheet("RA Bills & Certificates");
  certSheet.addRow([
    "IPC #",
    "Certificate Ref",
    "Bill Ref",
    "Work Order",
    "Contractor",
    "Period",
    "Currency",
    "Gross Certified",
    "Tax %",
    "Tax Amount",
    "Gross incl. Tax",
    "Contract Retention",
    "Contract Deduction",
    "Advance Recovery",
    "Income-tax TDS",
    "GST TDS",
    "Labour Cess",
    "Total Recoveries",
    "Withheld Hold",
    "Net Payable",
    "Status",
    "Preparer",
    "Certifier",
  ]);
  const certTotalsByCurrency = new Map<
    string,
    {
      gross: bigint;
      tax: bigint;
      recoveries: bigint;
      withheld: bigint;
      net: bigint;
    }
  >();
  for (const r of data.certificates) {
    certSheet.addRow([
      r.certificateNumber,
      safeText(r.reference),
      safeText(r.billReference),
      safeText(r.orderReference),
      safeText(r.contractor),
      safeText(r.period),
      safeText(r.currency),
      num(r.grossCertified),
      num(r.taxPercent),
      num(r.taxAmount),
      num(r.grossIncludingTax),
      num(r.contractRetention),
      num(r.contractDeduction),
      num(r.advanceRecovery),
      num(r.tdsAmount),
      num(r.gstTdsAmount),
      num(r.labourCessAmount),
      num(r.totalRecoveries),
      num(r.withheldAmount),
      num(r.netPayable),
      safeText(r.status),
      safeText(r.preparer),
      safeText(r.certifierName),
    ]);
    if (r.status === "certified" || r.status === "void_requested") {
      const acc = certTotalsByCurrency.get(r.currency) ?? {
        gross: 0n,
        tax: 0n,
        recoveries: 0n,
        withheld: 0n,
        net: 0n,
      };
      acc.gross += cents(r.grossCertified);
      acc.tax += cents(r.taxAmount);
      acc.recoveries += cents(r.totalRecoveries);
      acc.withheld += cents(r.withheldAmount);
      acc.net += cents(r.netPayable);
      certTotalsByCurrency.set(r.currency, acc);
    }
  }
  for (const [currency, tot] of [...certTotalsByCurrency.entries()].sort()) {
    const totalRow = certSheet.addRow([
      null,
      `ACTIVE CERTIFIED TOTAL (${currency})`,
      null,
      null,
      null,
      null,
      safeText(currency),
      totalCell(tot.gross),
      null,
      totalCell(tot.tax),
      totalCell(tot.gross + tot.tax),
      null,
      null,
      null,
      null,
      null,
      null,
      totalCell(tot.recoveries),
      totalCell(tot.withheld),
      totalCell(tot.net),
      null,
      null,
      null,
    ]);
    totalRow.font = { bold: true };
  }
  styleAndFitSheet(certSheet, {
    1: "#,##0",
    8: CURRENCY_FMT,
    9: PCT_FMT,
    10: CURRENCY_FMT,
    11: CURRENCY_FMT,
    12: CURRENCY_FMT,
    13: CURRENCY_FMT,
    14: CURRENCY_FMT,
    15: CURRENCY_FMT,
    16: CURRENCY_FMT,
    17: CURRENCY_FMT,
    18: CURRENCY_FMT,
    19: CURRENCY_FMT,
    20: CURRENCY_FMT,
  });

  // 5. Disbursements & UTRs
  const dispSheet = wb.addWorksheet("Disbursements & UTRs");
  dispSheet.addRow([
    "Certificate Ref",
    "IPC #",
    "Contractor",
    "Tranche #",
    "Mode",
    "Instrument / UTR Ref",
    "Disbursed On",
    "Due Date",
    "Settled On",
    "Status",
    "Currency",
    "Amount",
    "Account Note",
    "Preparer",
    "Verified By",
  ]);
  const dispTotalsByCurrency = new Map<string, bigint>();
  for (const r of data.disbursements) {
    dispSheet.addRow([
      safeText(r.certificateReference),
      r.certificateNumber,
      safeText(r.contractor),
      r.trancheNumber,
      safeText(r.paymentMode),
      safeText(r.instrumentReference),
      safeText(r.disbursedOn),
      safeText(r.dueDate),
      safeText(r.settledOn),
      safeText(r.status),
      safeText(r.currency),
      num(r.amount),
      safeText(r.accountNote),
      safeText(r.preparer),
      safeText(r.clearedByName),
    ]);
    if (r.status !== "returned" && r.status !== "voided") {
      dispTotalsByCurrency.set(
        r.currency,
        (dispTotalsByCurrency.get(r.currency) ?? 0n) + cents(r.amount),
      );
    }
  }
  for (const [currency, tot] of [...dispTotalsByCurrency.entries()].sort()) {
    const totalRow = dispSheet.addRow([
      `ACTIVE DISBURSED TOTAL (${currency})`,
      null,
      null,
      null,
      null,
      null,
      null,
      null,
      null,
      null,
      safeText(currency),
      totalCell(tot),
      null,
      null,
      null,
    ]);
    totalRow.font = { bold: true };
  }
  styleAndFitSheet(dispSheet, {
    2: "#,##0",
    4: "#,##0",
    12: CURRENCY_FMT,
  });

  if (data.profitability?.length) {
    const profSheet = wb.addWorksheet("Profitability");
    profSheet.addRow([
      "Currency",
      "Approved Estimate",
      "Approved Budget",
      "Committed Cost",
      "Actual Cost",
      "Billed Revenue (Net)",
      "Output Tax",
      "Collected Cash",
      "Cleared Outflows",
      "Actual Margin",
      "Actual Margin %",
      "Cash Margin",
      "Forecast EAC",
      "Forecast Margin",
    ]);
    for (const r of data.profitability) {
      profSheet.addRow([
        safeText(r.currency),
        num(r.estimateTotal),
        num(r.budgetTotal),
        num(r.committedCost),
        num(r.actualCost),
        num(r.billedRevenueNet),
        num(r.billedRevenueTax),
        num(r.collectedCash),
        num(r.clearedCashOutflows),
        num(r.actualMargin),
        num(r.actualMarginPercent),
        num(r.cashMargin),
        num(r.forecastEac),
        num(r.forecastMargin),
      ]);
    }
    styleAndFitSheet(profSheet, {
      2: CURRENCY_FMT,
      3: CURRENCY_FMT,
      4: CURRENCY_FMT,
      5: CURRENCY_FMT,
      6: CURRENCY_FMT,
      7: CURRENCY_FMT,
      8: CURRENCY_FMT,
      9: CURRENCY_FMT,
      10: CURRENCY_FMT,
      11: "0.00",
      12: CURRENCY_FMT,
      13: CURRENCY_FMT,
      14: CURRENCY_FMT,
    });
  }

  if (data.reconciliation?.length) {
    const recSheet = wb.addWorksheet("Financial Reconciliation");
    recSheet.addRow([
      "Currency",
      "BOQ Total",
      "Approved Estimate",
      "Approved Budget",
      "Total Commitments",
      "Accepted RA Bills",
      "Certified IPC Net",
      "Contractor Cleared",
      "Retention Withheld",
      "Retention Paid",
      "Matched Supplier Inv",
      "Supplier Cleared",
      "Direct Expenditure (Posted)",
      "Direct Expenditure Cleared",
      "Remaining Direct Payable",
      "Customer Invoiced",
      "Customer Receipts",
      "Net Project Cash",
    ]);
    for (const r of data.reconciliation) {
      recSheet.addRow([
        safeText(r.currency),
        num(r.boqTotal),
        num(r.estimateTotal),
        num(r.budgetTotal),
        num(r.totalCommitments),
        num(r.acceptedBillsGross),
        num(r.certifiedIpcNet),
        num(r.contractorClearedPaid),
        num(r.retentionWithheld),
        num(r.retentionClearedPaid),
        num(r.matchedSupplierInvoices),
        num(r.supplierClearedPaid),
        num(r.postedDirectExpenditure),
        num(r.clearedDirectExpenditure),
        num(r.remainingDirectPayable),
        num(r.receivableGross),
        num(r.customerReceiptsCleared),
        num(r.netProjectCash),
      ]);
    }
    styleAndFitSheet(recSheet, {
      2: CURRENCY_FMT,
      3: CURRENCY_FMT,
      4: CURRENCY_FMT,
      5: CURRENCY_FMT,
      6: CURRENCY_FMT,
      7: CURRENCY_FMT,
      8: CURRENCY_FMT,
      9: CURRENCY_FMT,
      10: CURRENCY_FMT,
      11: CURRENCY_FMT,
      12: CURRENCY_FMT,
      13: CURRENCY_FMT,
      14: CURRENCY_FMT,
      15: CURRENCY_FMT,
      16: CURRENCY_FMT,
      17: CURRENCY_FMT,
      18: CURRENCY_FMT,
    });
  }

  return Buffer.from(await wb.xlsx.writeBuffer());
}

export type ControlTowerCurrencyRow = {
  currency: string;
  budgetTotal: string | null;
  committedCost: string;
  actualCost: string;
  budgetVariance: string | null;
  forecastEac: string | null;
  forecastEtc: string | null;
  forecastVariance: string | null;
  billedRevenueNet: string;
  collectedCash: string;
  clearedOutflows: string;
  netCashFlow: string;
  actualMargin: string;
  forecastMargin: string | null;
  poCommitted: string;
  supplierOutstanding: string;
};

export type ControlTowerProjectFinanceRow = ControlTowerCurrencyRow & {
  projectId: string;
  projectName: string;
  healthStatus: string;
  budgetRevision: number | null;
  forecastRevision: number | null;
  hasApprovedForecast: boolean;
  missingForecastReason: string | null;
  baselineFinish: string | null;
  forecastFinish: string | null;
  finishVarianceDays: number | null;
};

export type ControlTowerKpiMeta = {
  key: string;
  label: string;
  formula: string;
  dateBasis: string;
  sourceRecords: string;
  correctionRule: string;
  missingDataRule: string;
};

export type ControlTowerProcurementRow = {
  projectName: string;
  currency: string;
  requisitionCount: number;
  issuedPoCount: number;
  poCommitted: string;
  matchedInvoiceTotal: string;
  supplierOutstanding: string;
  onTimeLines: number;
  lateLines: number;
  overdueLines: number;
  onTimePercent: string | null;
  reorderAlerts: number;
};

export type ControlTowerContractorRow = {
  projectName: string;
  code: string;
  name: string;
  trade: string;
  currency: string;
  effectiveOrderValue: string;
  approvedVariationsCount: number;
  reversedBillsCount: number;
  certifiedNetPayable: string;
  clearedPaid: string;
  tasksOverdue: number;
  ncrOpen: number;
  defectsTotal: number;
};

export type ControlTowerOperationalRow = {
  projectName: string;
  healthStatus: string;
  tasksTotal: number;
  overdueTasks: number;
  reportsPending: number;
  inspectionsOpen: number;
  ncrsOpen: number;
  defectsOpen: number;
  incidentsOpen: number;
  activePermits: number;
  openRfis: number;
  shortages: number;
};

export type ControlTowerWorkbookData = {
  companyName: string;
  generatedAt: string;
  filtersSummary: string;
  kpiDictionary: ControlTowerKpiMeta[];
  currencyTotals: ControlTowerCurrencyRow[];
  projectForecasts: ControlTowerProjectFinanceRow[];
  procurement: ControlTowerProcurementRow[];
  contractors: ControlTowerContractorRow[];
  operations: ControlTowerOperationalRow[];
};

export async function renderControlTowerWorkbook(
  data: ControlTowerWorkbookData,
): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = "Construction OS Control Tower";
  wb.created = new Date();

  const totalsSheet = wb.addWorksheet("Currency Totals");
  totalsSheet.addRow([
    "Currency",
    "Approved Budget",
    "Committed Cost",
    "Actual Cost",
    "Budget Variance",
    "Approved Forecast EAC",
    "Remaining ETC",
    "Forecast Budget Variance",
    "Earned Revenue (Net)",
    "Collected Cash",
    "Cleared Outflows",
    "Net Cash Flow",
    "Actual Margin",
    "Forecast Margin",
    "PO Committed",
    "Supplier Outstanding",
    "Filter Scope",
  ]);
  for (const r of data.currencyTotals) {
    totalsSheet.addRow([
      safeText(r.currency),
      num(r.budgetTotal),
      num(r.committedCost),
      num(r.actualCost),
      num(r.budgetVariance),
      num(r.forecastEac),
      num(r.forecastEtc),
      num(r.forecastVariance),
      num(r.billedRevenueNet),
      num(r.collectedCash),
      num(r.clearedOutflows),
      num(r.netCashFlow),
      num(r.actualMargin),
      num(r.forecastMargin),
      num(r.poCommitted),
      num(r.supplierOutstanding),
      safeText(data.filtersSummary),
    ]);
  }
  styleAndFitSheet(totalsSheet, {
    2: CURRENCY_FMT,
    3: CURRENCY_FMT,
    4: CURRENCY_FMT,
    5: CURRENCY_FMT,
    6: CURRENCY_FMT,
    7: CURRENCY_FMT,
    8: CURRENCY_FMT,
    9: CURRENCY_FMT,
    10: CURRENCY_FMT,
    11: CURRENCY_FMT,
    12: CURRENCY_FMT,
    13: CURRENCY_FMT,
    14: CURRENCY_FMT,
    15: CURRENCY_FMT,
    16: CURRENCY_FMT,
  });

  const forecastSheet = wb.addWorksheet("Portfolio & Forecasts");
  forecastSheet.addRow([
    "Project",
    "Health",
    "Currency",
    "Budget Rev",
    "Approved Budget",
    "Committed Cost",
    "Actual Cost",
    "Budget Variance",
    "Forecast Rev",
    "Forecast EAC",
    "Forecast ETC",
    "Forecast Variance",
    "Earned Revenue Net",
    "Actual Margin",
    "Forecast Margin",
    "Missing Forecast Status",
    "Baseline Finish",
    "Forecast Finish",
    "Schedule Var (Days)",
  ]);
  for (const r of data.projectForecasts) {
    forecastSheet.addRow([
      safeText(r.projectName),
      safeText(r.healthStatus),
      safeText(r.currency),
      r.budgetRevision,
      num(r.budgetTotal),
      num(r.committedCost),
      num(r.actualCost),
      num(r.budgetVariance),
      r.forecastRevision,
      num(r.forecastEac),
      num(r.forecastEtc),
      num(r.forecastVariance),
      num(r.billedRevenueNet),
      num(r.actualMargin),
      num(r.forecastMargin),
      safeText(r.missingForecastReason ?? "Approved forecast available"),
      safeText(r.baselineFinish ?? ""),
      safeText(r.forecastFinish ?? ""),
      r.finishVarianceDays,
    ]);
  }
  styleAndFitSheet(forecastSheet, {
    5: CURRENCY_FMT,
    6: CURRENCY_FMT,
    7: CURRENCY_FMT,
    8: CURRENCY_FMT,
    10: CURRENCY_FMT,
    11: CURRENCY_FMT,
    12: CURRENCY_FMT,
    13: CURRENCY_FMT,
    14: CURRENCY_FMT,
    15: CURRENCY_FMT,
  });

  const procSheet = wb.addWorksheet("Procurement Analytics");
  procSheet.addRow([
    "Project",
    "Currency",
    "Requisitions",
    "Issued POs",
    "PO Committed",
    "Matched Supplier Invoices",
    "Supplier Outstanding",
    "On-Time Lines",
    "Late Lines",
    "Overdue Lines",
    "On-Time %",
    "Reorder Alerts",
  ]);
  for (const r of data.procurement) {
    procSheet.addRow([
      safeText(r.projectName),
      safeText(r.currency),
      r.requisitionCount,
      r.issuedPoCount,
      num(r.poCommitted),
      num(r.matchedInvoiceTotal),
      num(r.supplierOutstanding),
      r.onTimeLines,
      r.lateLines,
      r.overdueLines,
      num(r.onTimePercent),
      r.reorderAlerts,
    ]);
  }
  styleAndFitSheet(procSheet, {
    5: CURRENCY_FMT,
    6: CURRENCY_FMT,
    7: CURRENCY_FMT,
    11: "0.00",
  });

  const contSheet = wb.addWorksheet("Contractor Performance");
  contSheet.addRow([
    "Project",
    "Code",
    "Contractor",
    "Trade",
    "Currency",
    "Effective Order Value",
    "Approved Variations",
    "Reversed Bills",
    "Certified Net Payable",
    "Cleared Paid",
    "Overdue Tasks",
    "Open NCRs",
    "Defects",
  ]);
  for (const r of data.contractors) {
    contSheet.addRow([
      safeText(r.projectName),
      safeText(r.code),
      safeText(r.name),
      safeText(r.trade),
      safeText(r.currency),
      num(r.effectiveOrderValue),
      r.approvedVariationsCount,
      r.reversedBillsCount,
      num(r.certifiedNetPayable),
      num(r.clearedPaid),
      r.tasksOverdue,
      r.ncrOpen,
      r.defectsTotal,
    ]);
  }
  styleAndFitSheet(contSheet, {
    6: CURRENCY_FMT,
    9: CURRENCY_FMT,
    10: CURRENCY_FMT,
  });

  const opsSheet = wb.addWorksheet("Operational Reports");
  opsSheet.addRow([
    "Project",
    "Health",
    "Total Tasks",
    "Overdue Tasks",
    "Pending Reports",
    "Open Inspections",
    "Open NCRs",
    "Open Defects",
    "Open Incidents",
    "Active Permits",
    "Open RFIs",
    "Stock Alerts",
  ]);
  for (const r of data.operations) {
    opsSheet.addRow([
      safeText(r.projectName),
      safeText(r.healthStatus),
      r.tasksTotal,
      r.overdueTasks,
      r.reportsPending,
      r.inspectionsOpen,
      r.ncrsOpen,
      r.defectsOpen,
      r.incidentsOpen,
      r.activePermits,
      r.openRfis,
      r.shortages,
    ]);
  }
  styleAndFitSheet(opsSheet, {});

  const kpiSheet = wb.addWorksheet("KPI Dictionary");
  kpiSheet.addRow([
    "Key",
    "KPI Label",
    "Formula",
    "Date Basis",
    "Source Records",
    "Correction Handling",
    "Missing-Data Behavior",
  ]);
  for (const k of data.kpiDictionary) {
    kpiSheet.addRow([
      safeText(k.key),
      safeText(k.label),
      safeText(k.formula),
      safeText(k.dateBasis),
      safeText(k.sourceRecords),
      safeText(k.correctionRule),
      safeText(k.missingDataRule),
    ]);
  }
  styleAndFitSheet(kpiSheet, {});

  return Buffer.from(await wb.xlsx.writeBuffer());
}
