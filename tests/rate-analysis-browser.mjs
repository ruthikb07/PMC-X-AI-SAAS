import assert from "node:assert/strict";

export async function checkRateAnalysis(page) {
  const analysis = page.getByRole("region", { name: "BOQ unit rate analysis" });
  const button = (name) => analysis.getByRole("button", { name, exact: true });
  await button("Prepare rate analysis").click();
  await analysis
    .getByLabel("Analysis basis")
    .fill("Per cubic metre of footing excavation");
  const resource = analysis.getByRole("group", {
    name: "Resource 1",
    exact: true,
  });
  await resource.getByLabel("Resource type").selectOption("equipment");
  await resource.getByLabel("Resource name").fill("Excavator");
  await resource.getByLabel("Resource unit", { exact: true }).fill("h");
  await resource.getByLabel("Consumption per BOQ unit").fill("0.125");
  await resource.getByLabel("Resource unit price").fill("640");
  await resource.getByLabel("Price source").fill("Hire quotation EQ-1");
  await button("Save rate analysis").click();
  await analysis
    .getByText("Quoted INR 100.0400 · Analysed less quoted INR -20.0400")
    .waitFor();
  await button("Revise rate analysis").click();
  await analysis.getByLabel("Analysis basis").fill("Revised plant allowance");
  await analysis.getByLabel("Consumption per BOQ unit").fill("0.175");
  await button("Save rate analysis").click();
  await analysis
    .getByText("Quoted INR 100.0400 · Analysed less quoted INR 11.9600")
    .waitFor();
  await page.reload();
  await analysis
    .getByText("Analysis R2 · INR 112.0000 per m³", { exact: true })
    .waitFor();
  await analysis
    .getByText("Analysis R1 · INR 80.0000 per m³", { exact: true })
    .click();
  await analysis
    .getByRole("table", { name: "Resources for analysis R1" })
    .getByText("Hire quotation EQ-1")
    .waitFor();
  const size = page.viewportSize();
  await page.setViewportSize({ width: 390, height: 844 });
  assert.ok(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  );
  if (size) await page.setViewportSize(size);
  await analysis.screenshot({ path: "docs/design/web-rate-analysis.png" });
}
