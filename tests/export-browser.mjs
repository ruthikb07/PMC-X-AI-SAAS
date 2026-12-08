import assert from "node:assert/strict";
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
