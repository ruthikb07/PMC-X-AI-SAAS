import assert from "node:assert/strict";
import { imageFixture } from "./image.mjs";

const button = (view, name) => view.getByRole("button", { name, exact: true });
const article = (page) =>
  page.getByRole("article", { name: "INR forecast R1", exact: true });

async function amounts(page) {
  const table = article(page).getByRole("table", {
    name: "INR forecast R1 cost codes",
    exact: true,
  });
  const row = table.getByRole("row").filter({ hasText: "EARTH" });
  for (const amount of ["500.25", "747.81", "80.30", "828.11", "-327.86"]) {
    await row.getByRole("cell", { name: amount, exact: true }).waitFor();
  }
}
export async function checkForecastReview(owner, reviewer) {
  await button(owner, "Cost forecasts").click();
  await button(owner, "Prepare forecast").click();
  await owner
    .getByLabel("Forecast assumptions", { exact: true })
    .fill("Inclusive outstanding costs after invoice CS-INV-52");
  await owner
    .getByLabel("Supporting forecast document", { exact: true })
    .selectOption({ label: "Lift certificate · R2" });
  await owner
    .getByLabel("Remaining cost for EARTH", { exact: true })
    .fill("80.30");
  await owner
    .getByLabel("Assumption for EARTH", { exact: true })
    .fill("Includes all outstanding assigned and unassigned work.");
  await button(owner, "Submit forecast").click();
  await article(owner)
    .getByRole("heading", { name: "INR forecast R1 · Submitted", exact: true })
    .waitFor();
  assert.equal(
    await button(article(owner), "Record forecast decision").count(),
    0,
  );
  await button(reviewer, "Cost forecasts").click();
  await article(reviewer)
    .getByLabel("Forecast decision", { exact: true })
    .selectOption("approved");
  await article(reviewer)
    .getByLabel("Review reason", { exact: true })
    .fill("Reviewed inclusive estimate against issued orders");
  await button(article(reviewer), "Record forecast decision").click();
  await article(reviewer)
    .getByRole("heading", { name: "INR forecast R1 · Approved", exact: true })
    .waitFor();
  await button(owner, "Expenditure").click();
  await button(reviewer, "Expenditure").click();
}
export async function checkHistoricalForecast(page) {
  await page.reload();
  await button(page, "Cost forecasts").click();
  const saved = article(page);
  await saved
    .getByRole("heading", { name: "INR forecast R1 · Approved", exact: true })
    .waitFor();
  await saved.getByText("Frozen cost details", { exact: true }).click();
  await amounts(page);
  await saved.getByText("Issued order references", { exact: true }).click();
  await saved
    .getByText("Issued orders · INR 6154.77", { exact: true })
    .waitFor();
  await saved.getByText(/WO-001 · North Civil · INR 107.02/).waitFor();
  await saved.getByText(/PO-1 · Coastal Supply · INR 6047.75/).waitFor();
  const source = saved.getByRole("link", {
    name: "INR forecast R1 supporting document",
    exact: true,
  });
  const response = await page.request.get(
    new URL(await source.getAttribute("href"), page.url()).href,
  );
  assert.equal(response.status(), 200);
  assert.deepEqual(
    await response.body(),
    Buffer.from(imageFixture("png", 176), "base64"),
  );
  await saved.screenshot({ path: "docs/design/web-cost-forecast.png" });
  await button(page, "Expenditure").click();
}
