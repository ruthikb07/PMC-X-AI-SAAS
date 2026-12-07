import assert from "node:assert/strict";
export async function checkCostClassification(page) {
  const button = (name) => page.getByRole("button", { name, exact: true });
  await button("Cost codes").click();
  await button("Create cost code").click();
  await page.getByLabel("Cost code", { exact: true }).fill("EARTH");
  await page.getByLabel("Cost code name", { exact: true }).fill("Earthworks");
  await button("Save cost code").click();
  await page.getByText("Unclassified · INR 137.56", { exact: true }).waitFor();
  await button("Classify F-01").click();
  await page
    .getByLabel("Assign cost code", { exact: true })
    .selectOption("EARTH");
  await page
    .getByLabel("Classification reason")
    .fill("Allocate excavation to earthworks");
  await button("Save classification").click();
  await page.getByText("EARTH · INR 137.56", { exact: true }).waitFor();
  await button("Revise EARTH").click();
  await page
    .getByLabel("Cost code name", { exact: true })
    .fill("Bulk excavation");
  await button("Save cost code").click();
  await page
    .getByRole("heading", { name: "EARTH · Bulk excavation", exact: true })
    .waitFor();
  await button("Classify F-01").click();
  await page.getByLabel("Assign cost code").selectOption(":none");
  await page
    .getByLabel("Classification reason")
    .fill("Referred to quantity surveyor");
  await button("Save classification").click();
  await page.getByText("Unclassified · INR 137.56", { exact: true }).waitFor();
  await page.reload();
  await button("Cost codes").click();
  await page.getByLabel("Classification history").selectOption("1");
  await page.getByText("EARTH · INR 137.56", { exact: true }).waitFor();
  const line = page.getByRole("article", {
    name: "BOQ line F-01",
    exact: true,
  });
  await line
    .getByText("INR 137.56 · EARTH · Earthworks R1", { exact: true })
    .waitFor();
  assert.equal(await button("Classify F-01").count(), 0);
  await page
    .locator("section")
    .filter({
      has: page.getByRole("heading", {
        name: "Project cost codes",
        exact: true,
      }),
    })
    .last()
    .screenshot({ path: "docs/design/web-cost-classification.png" });
  await button("Commercial").click();
}
