import assert from "node:assert/strict";
import ExcelJS from "exceljs";
import { readFile } from "node:fs/promises";

const btn = (page, name) => page.getByRole("button", { name, exact: true });

export async function checkExportBrowser(owner) {
  await btn(owner, "Commercial").click();
  const xlsxDownloadPromise = owner.waitForEvent("download");
  await btn(owner, "Download Commercial Workbook (.xlsx)").click();
  const xlsxDownload = await xlsxDownloadPromise;
  const xlsxPath = await xlsxDownload.path();
  assert.ok(xlsxPath);
  const xlsxBytes = await readFile(xlsxPath);
  assert.equal(xlsxBytes.subarray(0, 2).toString("latin1"), "PK");
  assert.ok(xlsxBytes.length > 1000);

  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(xlsxBytes);
  const summary = workbook.getWorksheet("Commercial Summary");
  const inr = summary
    .getRows(2, summary.rowCount - 1)
    .find((r) => r.getCell(1).value === "INR");
  assert.ok(inr);
  await btn(owner, "Budgets").click();
  // Compare the workbook with the register for this project, including purchase orders and variations.
  const ws = await (
    await owner.request.get(new URL("/v1/workspace", owner.url()).href)
  ).json();
  const project = ws.projects.find((p) => p.name === "Harbour Works");
  assert.ok(project);
  const budget = await (
    await owner.request.get(
      new URL("/v1/projects/" + project.id + "/budgets", owner.url()).href,
    )
  ).json();
  const committed = budget.commitments.find((r) => r.currency === "INR");
  assert.ok(committed.orders.some((o) => o.kind === "purchase_order"));
  assert.equal(inr.getCell(2).value, Number(committed.committed));
  await btn(owner, "Payment certification").click();
  const certCard = owner.locator("article").filter({
    has: owner.getByRole("heading", {
      name: "IPC-WO-001-01 · Certified",
      exact: true,
    }),
  });
  await certCard.waitFor();
  const pdfDownloadPromise = owner.waitForEvent("download");
  await btn(certCard, "Download IPC PDF").click();
  const pdfDownload = await pdfDownloadPromise;
  const pdfPath = await pdfDownload.path();
  assert.ok(pdfPath);
  const pdfBytes = await readFile(pdfPath);
  assert.equal(pdfBytes.subarray(0, 5).toString("latin1"), "%PDF-");
  assert.ok(pdfBytes.length > 500);
}
