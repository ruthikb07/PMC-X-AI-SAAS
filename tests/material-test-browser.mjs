import assert from "node:assert/strict";
import { imageFixture } from "./image.mjs";

export async function checkMaterialTest(page, reviewer) {
  const button = (p, name) => p.getByRole("button", { name, exact: true });
  await button(page, "Drawings").click();
  const original = Buffer.from(imageFixture("png", 121), "base64");
  await page
    .getByLabel("Drawing name", { exact: true })
    .fill("Laboratory certificate LT-42");
  await page.getByLabel("JPEG or PNG file").setInputFiles({
    name: "lab-sheet.png",
    mimeType: "image/png",
    buffer: original,
  });
  await button(page, "Issue revision").click();
  await page
    .getByRole("heading", { name: "Laboratory certificate LT-42" })
    .waitFor();
  await button(page, "Material tests").click();
  await button(page, "Register sample").click();
  await page
    .getByLabel("Delivered batch")
    .selectOption({ label: "DN-52 · CEM-53 · LOT-01 · R3" });
  for (const [label, value] of [
    ["Sample reference", "QC-LT-42"],
    ["Property and test method", "Compressive strength"],
    ["Measurement unit", "MPa"],
    [
      "Specification clause or criteria source",
      "Project test schedule clause 4",
    ],
    ["Lower limit", "30"],
  ])
    await page.getByLabel(label, { exact: true }).fill(value);
  await button(page, "Save sample").click();
  const sample = page.getByRole("article", { name: "QC-LT-42" });
  await button(sample, "Enter laboratory result").click();
  await sample
    .getByLabel("Testing laboratory")
    .fill("Harbour materials laboratory");
  await sample.getByLabel("Measured value (MPa)").fill("29.999999");
  await sample
    .getByLabel("Issued report revision")
    .selectOption({ label: "Laboratory certificate LT-42 · R1" });
  await button(sample, "Submit laboratory result").click();
  await sample
    .getByRole("heading", { name: "Result R1 · Outside limits" })
    .waitFor();
  assert.equal(await button(sample, "Save lab review").count(), 0);
  await button(reviewer, "Material tests").click();
  const office = reviewer.getByRole("article", { name: "QC-LT-42" });
  const href = await office
    .getByRole("link", {
      name: "Original report · Laboratory certificate LT-42 R1",
    })
    .getAttribute("href");
  const report = await reviewer.request.get(new URL(href, reviewer.url()).href);
  assert.equal(report.status(), 200);
  assert.deepEqual(await report.body(), original);
  await office
    .getByLabel("Review reason")
    .fill(
      "Verified transcription. Measured strength remains below the project limit.",
    );
  await button(office, "Save lab review").click();
  await office.getByText(/Recorded by .*Verified transcription/).waitFor();
  await page.reload();
  await button(page, "Material tests").click();
  await sample.getByText(/Recorded by .*Verified transcription/).waitFor();
  await sample
    .getByRole("heading", { name: "Result R1 · Outside limits" })
    .waitFor();
  await page
    .getByRole("region", { name: "Material testing" })
    .screenshot({ path: "docs/design/web-material-tests.png" });
}
