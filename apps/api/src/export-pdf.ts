import PDFDocument from "pdfkit";

export type PdfAllocation = {
  code: string;
  particulars: string;
  unit: string;
  quantity: string;
  rate: string;
  amount: string;
};

export type PdfTranche = {
  trancheNumber: number;
  paymentMode: string;
  instrumentReference: string;
  disbursedOn: string;
  settledOn: string | null;
  status: string;
  amount: string;
};

export type PdfEvent = {
  version: number;
  action: string;
  reason: string;
  name: string;
  at: string;
};

export type IpcPdfData = {
  companyName: string;
  projectName: string;
  orderReference: string;
  effectiveOrderAmount: string;
  contractorName: string;
  contractorCode: string;
  contractorTrade: string;
  billReference: string;
  certificateNumber: number;
  reference: string;
  status: string;
  periodFrom: string;
  periodTo: string;
  currency: string;
  grossCertified: string;
  taxPercent: string;
  taxAmount: string;
  grossIncludingTax: string;
  contractRetention: string;
  contractDeduction: string;
  advanceRecovery: string;
  tdsPercent: string;
  tdsAmount: string;
  gstTdsPercent: string;
  gstTdsAmount: string;
  labourCessPercent: string;
  labourCessAmount: string;
  totalRecoveries: string;
  withheldAmount: string;
  withheldReason: string | null;
  netPayable: string;
  clearedPaid: string;
  pendingDisbursement: string;
  outstandingPayable: string;
  documentName: string;
  documentRevision: number;
  note: string;
  preparer: string;
  submittedAt: string;
  certifierName: string | null;
  certifiedAt: string | null;
  certifiedCeiling: string | null;
  limitRevision: number | null;
  supersedesReference: string | null;
  digest: string;
  allocations: PdfAllocation[];
  tranches: PdfTranche[];
  events: PdfEvent[];
};

const norm = (value: string | null | undefined) =>
  (value ?? "").replace(/\r\n?/g, "\n").trim();

function ensureSpace(doc: PDFKit.PDFDocument, needed: number) {
  if (doc.y + needed > doc.page.height - doc.page.margins.bottom - 24) {
    doc.addPage();
  }
}

function drawKeyValueRow(
  doc: PDFKit.PDFDocument,
  label: string,
  value: string,
  bold = false,
) {
  ensureSpace(doc, 18);
  const y = doc.y;
  const left = doc.page.margins.left;
  const width = doc.page.width - doc.page.margins.left - doc.page.margins.right;
  const amountWidth = 140;
  const labelWidth = width - amountWidth - 10;

  doc
    .font(bold ? "Helvetica-Bold" : "Helvetica")
    .fontSize(9.5)
    .fillColor("#1a242b")
    .text(norm(label), left, y, { width: labelWidth });
  const afterLabelY = doc.y;
  doc
    .font(bold ? "Helvetica-Bold" : "Helvetica")
    .fontSize(9.5)
    .fillColor("#1a242b")
    .text(norm(value), left + labelWidth + 10, y, {
      width: amountWidth,
      align: "right",
    });
  doc.y = Math.max(afterLabelY, doc.y) + 2;
  doc
    .moveTo(left, doc.y)
    .lineTo(left + width, doc.y)
    .lineWidth(bold ? 1 : 0.4)
    .strokeColor(bold ? "#1f3a4d" : "#d0d8de")
    .stroke();
  doc.y += 4;
}

export async function renderIpcPdf(data: IpcPdfData): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({
      size: "A4",
      margin: 45,
      bufferPages: true,
    });
    const chunks: Buffer[] = [];
    doc.on("data", (c: Buffer) => chunks.push(c));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);

    const left = doc.page.margins.left;
    const width =
      doc.page.width - doc.page.margins.left - doc.page.margins.right;

    // Document Title Banner
    doc
      .font("Helvetica-Bold")
      .fontSize(15)
      .fillColor("#0f2433")
      .text("INTERIM PAYMENT CERTIFICATE (IPC)", left, doc.y, { width });
    doc
      .font("Helvetica")
      .fontSize(9.5)
      .fillColor("#425460")
      .text(
        `${norm(data.companyName)}  |  Project: ${norm(data.projectName)}`,
        { width },
      );
    doc.moveDown(0.6);

    // Header Summary Grid
    const headerLines: [string, string][] = [
      [
        "Certificate Ref / No.",
        `${norm(data.reference)}  (IPC #${data.certificateNumber})`,
      ],
      ["Certificate Status", norm(data.status).toUpperCase().replace("_", " ")],
      ["Billing Period", `${norm(data.periodFrom)} to ${norm(data.periodTo)}`],
      [
        "Contractor",
        `${norm(data.contractorName)} (${norm(data.contractorCode)} · ${norm(data.contractorTrade)})`,
      ],
      [
        "Work Order / Source Bill",
        `${norm(data.orderReference)} (Committed ${data.currency} ${data.effectiveOrderAmount})  |  RA Bill ${norm(data.billReference)}`,
      ],
      [
        "Supporting Evidence",
        `${norm(data.documentName)} · Revision ${data.documentRevision}`,
      ],
    ];
    if (data.supersedesReference) {
      headerLines.push([
        "Supersedes Certificate",
        norm(data.supersedesReference),
      ]);
    }
    for (const [k, v] of headerLines) {
      ensureSpace(doc, 16);
      const rowY = doc.y;
      doc
        .font("Helvetica-Bold")
        .fontSize(9)
        .fillColor("#33444f")
        .text(k, left, rowY, { width: 145 });
      const labelEndY = doc.y;
      doc
        .font("Helvetica")
        .fontSize(9)
        .fillColor("#11191f")
        .text(v, left + 150, rowY, { width: width - 150 });
      doc.y = Math.max(labelEndY, doc.y) + 2;
    }

    doc.moveDown(0.8);
    doc
      .font("Helvetica-Bold")
      .fontSize(11)
      .fillColor("#0f2433")
      .text("1. Financial Certification Statement", left, doc.y, { width });
    doc.moveDown(0.35);

    const cur = norm(data.currency);
    drawKeyValueRow(
      doc,
      "Gross Certified Value (accepted RA bill)",
      `${cur} ${data.grossCertified}`,
    );
    drawKeyValueRow(
      doc,
      `Add: GST / Tax (${data.taxPercent}% on gross before retention)`,
      `${cur} ${data.taxAmount}`,
    );
    drawKeyValueRow(
      doc,
      "Gross Certified Including Tax",
      `${cur} ${data.grossIncludingTax}`,
      true,
    );
    drawKeyValueRow(
      doc,
      "Less: Contract Retention",
      `-${cur} ${data.contractRetention}`,
    );
    drawKeyValueRow(
      doc,
      "Less: Agreed Contract Deduction",
      `-${cur} ${data.contractDeduction}`,
    );
    drawKeyValueRow(
      doc,
      "Less: Advance Recovery",
      `-${cur} ${data.advanceRecovery}`,
    );
    drawKeyValueRow(
      doc,
      `Less: Income-Tax TDS (${data.tdsPercent}%)`,
      `-${cur} ${data.tdsAmount}`,
    );
    drawKeyValueRow(
      doc,
      `Less: GST TDS (${data.gstTdsPercent}%)`,
      `-${cur} ${data.gstTdsAmount}`,
    );
    drawKeyValueRow(
      doc,
      `Less: BOCW Labour Cess (${data.labourCessPercent}%)`,
      `-${cur} ${data.labourCessAmount}`,
    );
    drawKeyValueRow(
      doc,
      "Total Contractual & Statutory Recoveries",
      `-${cur} ${data.totalRecoveries}`,
      true,
    );
    drawKeyValueRow(
      doc,
      `Less: Withheld Hold${data.withheldReason ? " (" + norm(data.withheldReason) + ")" : ""}`,
      `-${cur} ${data.withheldAmount}`,
    );
    drawKeyValueRow(
      doc,
      "NET PAYABLE CERTIFIED",
      `${cur} ${data.netPayable}`,
      true,
    );

    // Section 2: Disbursement Reconciliation
    doc.moveDown(0.7);
    ensureSpace(doc, 65);
    doc
      .font("Helvetica-Bold")
      .fontSize(11)
      .fillColor("#0f2433")
      .text("2. Disbursement & Settlement Reconciliation", left, doc.y, {
        width,
      });
    doc.moveDown(0.35);
    drawKeyValueRow(
      doc,
      "Cleared Paid Disbursements",
      `${cur} ${data.clearedPaid}`,
    );
    drawKeyValueRow(
      doc,
      "Pending In-Flight Disbursements",
      `${cur} ${data.pendingDisbursement}`,
    );
    drawKeyValueRow(
      doc,
      "Remaining Outstanding Payable Balance",
      `${cur} ${data.outstandingPayable}`,
      true,
    );
    if (data.tranches.length > 0) {
      doc.moveDown(0.3);
      for (const t of data.tranches) {
        ensureSpace(doc, 16);
        doc
          .font("Helvetica")
          .fontSize(8.5)
          .fillColor("#2b3b45")
          .text(
            `Tranche #${t.trancheNumber}  |  ${norm(t.paymentMode)} ${norm(t.instrumentReference)}  |  Disbursed ${norm(t.disbursedOn)}${t.settledOn ? " · Settled " + norm(t.settledOn) : ""}  |  ${norm(t.status).toUpperCase()}  |  ${cur} ${t.amount}`,
            left,
            doc.y,
            { width },
          );
      }
    }

    // Section 3: Certified Bill Measurement Allocations
    doc.moveDown(0.7);
    ensureSpace(doc, 50);
    doc
      .font("Helvetica-Bold")
      .fontSize(11)
      .fillColor("#0f2433")
      .text("3. Certified RA Bill Allocations", left, doc.y, { width });
    doc.moveDown(0.3);
    if (!data.allocations.length) {
      doc
        .font("Helvetica")
        .fontSize(9)
        .text("No measurement allocations recorded.", { width });
    } else {
      for (const a of data.allocations) {
        ensureSpace(doc, 22);
        doc
          .font("Helvetica")
          .fontSize(8.5)
          .fillColor("#1a242b")
          .text(
            `${norm(a.code)} · ${norm(a.particulars)}  |  ${a.quantity} ${norm(a.unit)} @ ${a.rate}  |  ${cur} ${a.amount}`,
            left,
            doc.y,
            { width },
          );
      }
    }

    // Section 4: Authorization, Note & Audit Sign-Off
    doc.moveDown(0.7);
    ensureSpace(doc, 80);
    doc
      .font("Helvetica-Bold")
      .fontSize(11)
      .fillColor("#0f2433")
      .text("4. Authorization & Audit Sign-Off", left, doc.y, { width });
    doc.moveDown(0.35);
    doc
      .font("Helvetica")
      .fontSize(9)
      .fillColor("#1a242b")
      .text(`Certification Note: ${norm(data.note)}`, left, doc.y, { width });
    doc
      .font("Helvetica")
      .fontSize(9)
      .text(
        `Prepared By: ${norm(data.preparer)} (${norm(data.submittedAt)})`,
        left,
        doc.y,
        { width },
      );
    doc
      .font("Helvetica")
      .fontSize(9)
      .text(
        data.certifierName
          ? `Certified By: ${norm(data.certifierName)} (${norm(data.certifiedAt)})${data.certifiedCeiling ? " · Authority Ceiling " + cur + " " + data.certifiedCeiling + " (R" + data.limitRevision + ")" : ""}`
          : "Certified By: Pending independent manager certification",
        left,
        doc.y,
        { width },
      );
    if (data.events.length > 0) {
      doc.moveDown(0.3);
      for (const ev of data.events) {
        ensureSpace(doc, 16);
        doc
          .font("Helvetica")
          .fontSize(8.5)
          .fillColor("#33444f")
          .text(
            `${ev.version}. ${norm(ev.action).toUpperCase()} · ${norm(ev.name)} · ${norm(ev.reason)} (${norm(ev.at)})`,
            left,
            doc.y,
            { width },
          );
      }
    }

    // Stamp diagonal watermark on non-certified states + "Page X of Y" footers safely
    const range = doc.bufferedPageRange();
    for (let i = range.start; i < range.start + range.count; i++) {
      doc.switchToPage(i);
      const origTop = doc.page.margins.top;
      const origBottom = doc.page.margins.bottom;
      doc.page.margins.top = 0;
      doc.page.margins.bottom = 0;

      if (data.status !== "certified") {
        const watermark =
          data.status === "submitted"
            ? "DRAFT - NOT CERTIFIED"
            : norm(data.status).toUpperCase().replace("_", " ");
        doc.save();
        doc.fillColor("#c9302c").opacity(0.18);
        doc.rotate(-38, {
          origin: [doc.page.width / 2, doc.page.height / 2],
        });
        doc
          .font("Helvetica-Bold")
          .fontSize(38)
          .text(watermark, 0, doc.page.height / 2 - 20, {
            width: doc.page.width,
            align: "center",
            lineBreak: false,
          });
        doc.restore();
      }

      doc
        .font("Helvetica")
        .fontSize(8)
        .fillColor("#5c6b75")
        .text(
          `Page ${i + 1 - range.start} of ${range.count}  |  ${norm(data.reference)}  |  SHA-256 ${data.digest.slice(0, 16)}`,
          45,
          doc.page.height - 28,
          {
            width: doc.page.width - 90,
            align: "center",
            lineBreak: false,
          },
        );

      doc.page.margins.top = origTop;
      doc.page.margins.bottom = origBottom;
    }

    doc.end();
  });
}

export type ControlTowerPdfData = {
  companyName: string;
  generatedAt: string;
  filtersSummary: string;
  digest: string;
  currencyTotals: {
    currency: string;
    budgetTotal: string | null;
    committedCost: string;
    actualCost: string;
    budgetVariance: string | null;
    forecastEac: string | null;
    forecastVariance: string | null;
    billedRevenueNet: string;
    collectedCash: string;
    clearedOutflows: string;
    netCashFlow: string;
    actualMargin: string;
    forecastMargin: string | null;
  }[];
  projects: {
    name: string;
    healthStatus: string;
    overdueTasks: number;
    ncrsOpen: number;
    shortages: number;
    finishVarianceDays: number | null;
  }[];
  kpiDictionary: {
    label: string;
    formula: string;
    dateBasis: string;
    missingDataRule: string;
  }[];
};

export async function renderControlTowerPdf(
  data: ControlTowerPdfData,
): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({
      size: "A4",
      margin: 45,
      bufferPages: true,
      info: {
        Title: `Control Tower Executive Report — ${norm(data.companyName)}`,
        Author: "Construction OS",
        Creator: "Construction OS Analytics Engine",
      },
    });
    const chunks: Buffer[] = [];
    doc.on("data", (c) => chunks.push(Buffer.from(c)));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);

    const left = 45;
    const width = doc.page.width - 90;

    doc
      .font("Helvetica-Bold")
      .fontSize(15)
      .fillColor("#173142")
      .text("CONSTRUCTION OS · CONTROL TOWER EXECUTIVE REPORT", left, 45, {
        width,
      });
    doc
      .font("Helvetica")
      .fontSize(9.5)
      .fillColor("#33444f")
      .text(
        `Organization: ${norm(data.companyName)}  |  Generated: ${norm(data.generatedAt)}`,
        left,
        doc.y + 4,
        { width },
      );
    doc.text(`Active filters: ${norm(data.filtersSummary)}`, left, doc.y + 2, {
      width,
    });
    doc.moveDown(0.8);

    doc
      .font("Helvetica-Bold")
      .fontSize(11)
      .fillColor("#173142")
      .text("PER-CURRENCY FINANCIAL & FORECAST TOTALS", left, doc.y, { width });
    doc.moveDown(0.3);
    if (!data.currencyTotals.length) {
      doc
        .font("Helvetica")
        .fontSize(9)
        .fillColor("#5c6b75")
        .text(
          "No financial records match the active filter selection.",
          left,
          doc.y,
          {
            width,
          },
        );
    } else {
      for (const cur of data.currencyTotals) {
        if (doc.y > 700) doc.addPage();
        doc
          .font("Helvetica-Bold")
          .fontSize(10)
          .fillColor("#173142")
          .text(`Currency: ${norm(cur.currency)}`, left, doc.y, { width });
        doc
          .font("Helvetica")
          .fontSize(8.8)
          .fillColor("#222b32")
          .text(
            `Budget: ${cur.budgetTotal ?? "Unavailable"} | Committed: ${cur.committedCost} | Actual: ${cur.actualCost} | Budget Var: ${cur.budgetVariance ?? "Unavailable"}`,
            left,
            doc.y + 2,
            { width },
          );
        doc.text(
          `Forecast EAC: ${cur.forecastEac ?? "No approved forecast"} | Forecast Var: ${cur.forecastVariance ?? "N/A"} | Earned Net: ${cur.billedRevenueNet}`,
          left,
          doc.y + 1,
          { width },
        );
        doc.text(
          `Actual Margin: ${cur.actualMargin} | Forecast Margin: ${cur.forecastMargin ?? "No approved forecast"} | Net Cash: ${cur.netCashFlow} (In: ${cur.collectedCash}, Out: ${cur.clearedOutflows})`,
          left,
          doc.y + 1,
          { width },
        );
        doc.moveDown(0.5);
      }
    }

    if (doc.y > 660) doc.addPage();
    doc
      .font("Helvetica-Bold")
      .fontSize(11)
      .fillColor("#173142")
      .text("PROJECT HEALTH & SCHEDULE VARIANCE", left, doc.y, { width });
    doc.moveDown(0.3);
    for (const p of data.projects) {
      if (doc.y > 720) doc.addPage();
      doc
        .font("Helvetica")
        .fontSize(9)
        .fillColor("#222b32")
        .text(
          `${norm(p.name)} — Health: ${norm(p.healthStatus).toUpperCase()} | Overdue tasks: ${p.overdueTasks} | Open NCRs: ${p.ncrsOpen} | Stock alerts: ${p.shortages} | Schedule var: ${p.finishVarianceDays === null ? "Unavailable" : `${p.finishVarianceDays}d`}`,
          left,
          doc.y + 2,
          { width },
        );
    }

    doc.moveDown(0.7);
    if (doc.y > 650) doc.addPage();
    doc
      .font("Helvetica-Bold")
      .fontSize(11)
      .fillColor("#173142")
      .text("KPI DEFINITIONS & MISSING-DATA RULES", left, doc.y, { width });
    doc.moveDown(0.3);
    for (const k of data.kpiDictionary) {
      if (doc.y > 710) doc.addPage();
      doc
        .font("Helvetica-Bold")
        .fontSize(8.8)
        .fillColor("#173142")
        .text(norm(k.label), left, doc.y + 2, { width });
      doc
        .font("Helvetica")
        .fontSize(8.3)
        .fillColor("#33444f")
        .text(
          `Formula: ${norm(k.formula)} | Date basis: ${norm(k.dateBasis)} | Missing: ${norm(k.missingDataRule)}`,
          left,
          doc.y + 1,
          { width },
        );
    }

    const range = doc.bufferedPageRange();
    for (let i = range.start; i < range.start + range.count; i++) {
      doc.switchToPage(i);
      const origTop = doc.page.margins.top;
      const origBottom = doc.page.margins.bottom;
      doc.page.margins.top = 0;
      doc.page.margins.bottom = 0;
      doc
        .font("Helvetica")
        .fontSize(8)
        .fillColor("#5c6b75")
        .text(
          `Page ${i + 1 - range.start} of ${range.count}  |  Control Tower Report  |  SHA-256 ${data.digest.slice(0, 16)}`,
          45,
          doc.page.height - 28,
          {
            width: doc.page.width - 90,
            align: "center",
            lineBreak: false,
          },
        );
      doc.page.margins.top = origTop;
      doc.page.margins.bottom = origBottom;
    }

    doc.end();
  });
}
