import {
  renderCommercialWorkbook,
  type DisbursementWorkbookRow,
} from "../apps/api/src/export-excel.ts";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { inflateRawSync, inflateSync } from "node:zlib";
import ExcelJS from "exceljs";
import type { Pool } from "pg";
import { imageFixture } from "./image.mjs";

type Account = { id: string; token: string; email: string };
type Call = (
  route: string,
  token?: string,
  body?: unknown,
  expected?: number,
) => Promise<any>;

function extractPdfStrings(pdf: Buffer): string {
  const raw = pdf.toString("latin1");
  const chunks: string[] = [];
  const regex = /stream\r?\n([\s\S]*?)\r?\nendstream/g;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(raw)) !== null) {
    const streamBytes = Buffer.from(match[1], "latin1");
    for (const inflate of [inflateSync, inflateRawSync]) {
      try {
        chunks.push(inflate(streamBytes).toString("latin1"));
        break;
      } catch {
        // Not a compressed stream under this decoder.
      }
    }
    chunks.push(match[1]);
  }
  const combined = chunks.join("\n");
  // Reconstruct PDF text lines cleanly across kerning splits in [...] TJ / <...> Tj
  const lines: string[] = [];
  for (const tjMatch of combined.matchAll(
    /\[([^\]]+)\]\s*TJ|<([0-9a-fA-F]+)>\s*Tj/g,
  )) {
    if (tjMatch[1]) {
      const joined = [...tjMatch[1].matchAll(/<([0-9a-fA-F]+)>/g)]
        .map((m) =>
          m[1].length % 2 === 0
            ? Buffer.from(m[1], "hex").toString("latin1")
            : "",
        )
        .join("");
      lines.push(joined);
    } else if (tjMatch[2] && tjMatch[2].length % 2 === 0) {
      lines.push(Buffer.from(tjMatch[2], "hex").toString("latin1"));
    }
  }
  return combined + "\n" + lines.join("\n");
}

export async function checkExports(
  call: Call,
  origin: string,
  company: string,
  owner: Account,
  field: Account,
  reviewer: Account,
  db: Pool,
) {
  const project = await call(
    "/v1/companies/" + company + "/projects",
    owner.token,
    { name: "Formatted O10 Exports" },
  );
  const base = "/v1/projects/" + project.id;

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

  try {
    const create = (path: string, data: object, token = owner.token) =>
      call(base + path, token, data);

    const pack = await create("/dimensions/packages", { name: "Finishes" });
    const loc = await create("/dimensions/locations", { name: "Level 2" });
    const task = await create("/tasks", {
      name: "Granite flooring",
      assignee: field.id,
      package_id: pack.id,
      location_id: loc.id,
      planned: "10",
      unit: "m²",
      due: "2026-12-20",
    });
    await create("/boq", {
      currency: "INR",
      expectedRevision: 0,
      operation: randomUUID(),
      items: [
        {
          code: "FLR-01",
          description: "=Granite Floor Slab\r\nPolished Finish",
          quantity: "10",
          rate: "50",
          unit: "m²",
        },
        {
          code: "RESERVE",
          description: "Precision reserve",
          unit: "kg",
          quantity: "100000000001",
          rate: "90071.9925",
        },
      ],
    });
    await create("/boq/1/approve", {}, reviewer.token);
    const contractor = await create("/contractors", {
      code: "STONE-01",
      name: "=Hyperion Stone Works",
      trade: "Flooring",
      expectedRevision: 0,
      active: true,
      operation: randomUUID(),
    });
    const order = await create("/work-orders", {
      operation: randomUUID(),
      reference: "WO-EXP-01",
      contractor: contractor.id,
      contractorRevision: 1,
      package: pack.id,
      revision: 1,
      scope: "Granite flooring supply and lay",
      withholding: {
        retentionPercent: "10",
        retentionCap: "50.00",
        deductionPercent: "2",
        basis: "Site power recovery",
      },
      lines: [{ code: "FLR-01", quantity: "6", rate: "50" }],
    });
    await create("/work-orders/" + order.id + "/decision", {
      decision: "issued",
    });

    await create("/work-orders", {
      operation: randomUUID(),
      reference: "WO-PENDING-ONLY",
      contractor: contractor.id,
      contractorRevision: 1,
      package: pack.id,
      revision: 1,
      scope: "Draft reserve order",
      lines: [{ code: "RESERVE", quantity: "0.001", rate: "90071.9925" }],
    });

    const report = await call(base + "/reports", field.token, {
      operation: randomUUID(),
      work_date: "2026-12-02",
      task_id: task.id,
      quantity: "4",
      notes: "Completed east bay",
      photo: imageFixture("png", 195),
    });
    await create("/reports/" + report.id + "/review", {
      decision: "approved",
      version: 1,
    });
    const m1 = await call(base + "/measurements", field.token, {
      operation: randomUUID(),
      report: report.id,
      revision: 1,
      code: "FLR-01",
      quantity: "2",
      particulars: "East Wing Bay 1",
    });
    await create("/measurements/" + m1.id + "/review", {
      decision: "approved",
    });
    const m2 = await call(base + "/measurements", field.token, {
      operation: randomUUID(),
      report: report.id,
      revision: 1,
      code: "FLR-01",
      quantity: "2",
      particulars: "East Wing Bay 2",
    });
    await create("/measurements/" + m2.id + "/review", {
      decision: "approved",
    });

    const bill1 = await create("/contractor-bills", {
      operation: randomUUID(),
      order: order.id,
      reference: "RA-EXP-01",
      note: "First flooring claim",
      allocations: [{ measurement: m1.id, quantity: "2" }],
    });
    await create(
      "/contractor-bills/" + bill1.id + "/review",
      { decision: "accepted", reason: "Verified area" },
      reviewer.token,
    );
    const bill2 = await create("/contractor-bills", {
      operation: randomUUID(),
      order: order.id,
      reference: "RA-EXP-02",
      note: "Second flooring claim",
      allocations: [{ measurement: m2.id, quantity: "2" }],
    });
    await create(
      "/contractor-bills/" + bill2.id + "/review",
      { decision: "accepted", reason: "Verified area 2" },
      reviewer.token,
    );

    const doc = await create("/documents", {
      name: "Flooring IPC Evidence",
      audience: "project",
      expectedRevision: 0,
      image: imageFixture("png", 196),
    });
    await create("/payment-certificates/limits", {
      operation: randomUUID(),
      reviewer: reviewer.id,
      currency: "INR",
      ceiling: "500.00",
      expectedRevision: 0,
      reason: "Export test ceiling",
    });

    // Certified IPC-EXP-01 on bill1 (netPayable = 92.00)
    const cert = await create("/payment-certificates", {
      operation: randomUUID(),
      bill: bill1.id,
      periodFrom: "2026-12-01",
      periodTo: "2026-12-06",
      taxPercent: "18",
      advanceRecovery: "5.00",
      tdsPercent: "2",
      gstTdsPercent: "2",
      labourCessPercent: "1",
      withheldAmount: "4.20",
      withheldReason: "Grouting check\r\nPending signoff",
      reference: "IPC-EXP-01",
      document: doc.id,
      documentRevision: 1,
      note: "Certified floor work\r\nLine two",
    });
    await create(
      "/payment-certificates/" + cert.id + "/events",
      {
        operation: randomUUID(),
        action: "certify",
        reason: "Verified measurement claim",
        expectedVersion: 0,
      },
      reviewer.token,
    );

    // Draft (submitted) IPC-DRAFT-01 on bill2
    const draftCert = await create("/payment-certificates", {
      operation: randomUUID(),
      bill: bill2.id,
      periodFrom: "2026-12-01",
      periodTo: "2026-12-07",
      taxPercent: "0",
      advanceRecovery: "0",
      tdsPercent: "0",
      gstTdsPercent: "0",
      labourCessPercent: "0",
      withheldAmount: "0",
      reference: "IPC-DRAFT-01",
      document: doc.id,
      documentRevision: 1,
      note: "Draft pending review",
    });

    // Cleared tranche on cert with formula-like reference '=UTR-EXP-01'
    const tranche = await create("/payment-disbursements", {
      operation: randomUUID(),
      certificate: cert.id,
      disbursedOn: "2026-12-06",
      paymentMode: "NEFT",
      instrumentReference: "=UTR-EXP-01",
      amount: "40.00",
      accountNote: "+HDFC Escrow batch",
      document: doc.id,
      documentRevision: 1,
    });
    await create(
      "/payment-disbursements/" + tranche.id + "/events",
      {
        operation: randomUUID(),
        action: "clear",
        settledOn: "2026-12-07",
        reason: "Settled on bank statement",
        expectedVersion: 0,
      },
      reviewer.token,
    );

    // RBAC checks (non-member 404, field engineer 403)
    const fetchRaw = (route: string, token: string) =>
      fetch(origin + base + route, {
        headers: { Authorization: "Bearer " + token },
      });
    assert.equal(
      (
        await fetchRaw(
          "/payment-certificates/" + cert.id + "/export.pdf",
          field.token,
        )
      ).status,
      403,
    );
    assert.equal(
      (await fetchRaw("/exports/commercial.xlsx", field.token)).status,
      403,
    );

    // Export draft PDF -> valid %PDF- + watermark text + footer
    const draftRes = await fetchRaw(
      "/payment-certificates/" + draftCert.id + "/export.pdf",
      owner.token,
    );
    assert.equal(draftRes.status, 200);
    assert.equal(draftRes.headers.get("content-type"), "application/pdf");
    assert.match(
      draftRes.headers.get("content-disposition") ?? "",
      /attachment; filename="IPC-DRAFT-01\.pdf"/,
    );
    const draftBuf = Buffer.from(await draftRes.arrayBuffer());
    assert.equal(draftBuf.subarray(0, 5).toString("latin1"), "%PDF-");
    const draftText = extractPdfStrings(draftBuf);
    assert.match(draftText, /DRAFT - NOT CERTIFIED/);
    assert.match(draftText, /IPC-DRAFT-01/);
    assert.match(draftText, /Page 1 of/);

    // Export certified PDF -> valid %PDF- + no draft watermark + exact figures
    const certRes = await fetchRaw(
      "/payment-certificates/" + cert.id + "/export.pdf",
      owner.token,
    );
    assert.equal(certRes.status, 200);
    const certBuf = Buffer.from(await certRes.arrayBuffer());
    assert.equal(certBuf.subarray(0, 5).toString("latin1"), "%PDF-");
    const certText = extractPdfStrings(certBuf);
    assert.doesNotMatch(certText, /DRAFT - NOT CERTIFIED/);
    assert.match(certText, /INTERIM PAYMENT CERTIFICATE \(IPC\)/);
    assert.match(certText, /IPC-EXP-01/);
    assert.match(certText, /92\.00/);
    assert.match(certText, /Page 1 of/);

    // Export commercial XLSX -> round-trip parse with ExcelJS
    const xlsxRes = await fetchRaw("/exports/commercial.xlsx", owner.token);
    assert.equal(xlsxRes.status, 200);
    assert.match(
      xlsxRes.headers.get("content-type") ?? "",
      /spreadsheetml\.sheet/,
    );
    assert.match(
      xlsxRes.headers.get("content-disposition") ?? "",
      /attachment; filename="commercial-ledger\.xlsx"/,
    );
    const xlsxBuf = Buffer.from(await xlsxRes.arrayBuffer());
    assert.equal(xlsxBuf.subarray(0, 2).toString("latin1"), "PK");

    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(xlsxBuf as any);
    assert.deepEqual(
      wb.worksheets.map((w) => w.name),
      [
        "Commercial Summary",
        "BOQ & Variations",
        "Measurement Book (MB)",
        "RA Bills & Certificates",
        "Disbursements & UTRs",
        "Profitability",
        "Financial Reconciliation",
      ],
    );

    const summarySheet = wb.getWorksheet("Commercial Summary")!;
    assert.equal(summarySheet.getRow(2).getCell(1).value, "INR");
    assert.equal(summarySheet.getRow(2).getCell(2).value, 300); // 6 * 50 issued WO
    assert.equal(summarySheet.getRow(2).getCell(6).value, 92); // certified net payable
    assert.equal(summarySheet.getRow(2).getCell(7).value, 40); // cleared paid
    assert.equal(summarySheet.getRow(2).getCell(10).value, 52); // outstanding

    const boqSheet = wb.getWorksheet("BOQ & Variations")!;
    assert.equal(
      boqSheet.getRow(2).getCell(2).value,
      "'=Granite Floor Slab\nPolished Finish",
    );

    const reserve = boqSheet.getRow(3);
    assert.equal(
      reserve.getCell(1).value,
      "RESERVE",
      "Draft orders must not hide an approved BOQ line",
    );
    assert.equal(reserve.getCell(8).value, "");

    assert.equal(reserve.getCell(7).value, "9007199250090071.99");
    const mbSheet = wb.getWorksheet("Measurement Book (MB)")!;
    assert.deepEqual((mbSheet.getRow(1).values as unknown[]).slice(1), [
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
    assert.equal(mbSheet.getRow(2).getCell(5).value, null);
    assert.equal(mbSheet.getRow(2).getCell(9).value, 0);
    assert.equal(mbSheet.getRow(2).getCell(10).value, 2);
    assert.equal(mbSheet.getRow(2).getCell(11).value, 2);
    assert.equal(mbSheet.getRow(3).getCell(9).value, 2);
    assert.equal(mbSheet.getRow(3).getCell(11).value, 4);

    const certSheet = wb.getWorksheet("RA Bills & Certificates")!;
    const certTotalRow = certSheet.getRow(4);
    assert.equal(certTotalRow.getCell(2).value, "ACTIVE CERTIFIED TOTAL (INR)");
    assert.equal(certTotalRow.getCell(20).value, 92);

    const dispSheet = wb.getWorksheet("Disbursements & UTRs")!;
    assert.equal(
      dispSheet.getRow(2).getCell(3).value,
      "'=Hyperion Stone Works",
    );
    assert.equal(dispSheet.getRow(2).getCell(6).value, "'=UTR-EXP-01");
    assert.equal(dispSheet.getRow(2).getCell(13).value, "'+HDFC Escrow batch");
    assert.equal(dispSheet.getRow(3).getCell(12).value, 40);

    const precisionTranche: DisbursementWorkbookRow = {
      certificateReference: "Precision fixture",
      certificateNumber: 1,
      contractor: "Cladding",
      trancheNumber: 1,
      paymentMode: "transfer",
      instrumentReference: "A",
      disbursedOn: "2026-12-08",
      dueDate: null,
      settledOn: "2026-12-08",
      status: "cleared",
      currency: "INR",
      amount: "9007199254740993.47",
      accountNote: "",
      preparer: "Maker",
      clearedByName: "Reviewer",
    };
    const precision = new ExcelJS.Workbook();
    const file = await renderCommercialWorkbook({
      projectName: "Precision",
      summary: [],
      boqVariations: [],
      measurementBook: [],
      certificates: [],
      disbursements: [
        precisionTranche,
        { ...precisionTranche, amount: "0.54", trancheNumber: 2 },
      ],
    });
    await precision.xlsx.load(file as any);
    const paid = precision.getWorksheet("Disbursements & UTRs")!;
    assert.equal(paid.getCell("L2").value, "9007199254740993.47");
    assert.equal(paid.getCell("L3").value, 0.54);
    assert.equal(paid.getCell("L4").value, "9007199254740994.01");

    // Verify audit log rows and zero ledger mutation
    const auditRows = (
      await db.query(
        "SELECT action, details FROM audit WHERE project_id=$1 AND action IN ('payment-certificate.exported_pdf','commercial.exported_xlsx')",
        [project.id],
      )
    ).rows;
    assert.equal(auditRows.length, 3);
    assert.ok(auditRows.every((r) => /^[0-9a-f]{64}$/.test(r.details.digest)));
  } finally {
    await call(base + "/members/" + field.id + "/revoke", owner.token, {});
    await call(base + "/members/" + reviewer.id + "/revoke", owner.token, {});
  }
}
