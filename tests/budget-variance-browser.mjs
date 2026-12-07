import assert from "node:assert/strict";
import { imageFixture } from "./image.mjs";

export async function checkBudgetVarianceBrowser(page, posted) {
  const button = (name) => page.getByRole("button", { name, exact: true });
  await button("Budgets").click();
  const region = page.getByRole("region", {
    name: "Budget variance",
    exact: true,
  });
  const table = region.getByRole("table", {
    name: "INR budget variance by cost code",
    exact: true,
  });
  const row = table.getByRole("row").filter({
    has: page.getByRole("rowheader", { name: "EARTH", exact: true }),
  });
  const amount = posted ? "747.81" : "0.00";
  const balance = posted ? "-247.56" : "500.25";
  await row.getByRole("cell", { name: amount, exact: true }).waitFor();
  if (posted) {
    await row.getByRole("cell", { name: "500.25", exact: true }).waitFor();
    await row.getByRole("cell", { name: balance, exact: true }).waitFor();
    await row
      .getByText("EARTH expenditure entries (1)", { exact: true })
      .click();
    const evidence = row.getByRole("link", {
      name: "LABORATORY-INVOICE-52 evidence revision 1",
      exact: true,
    });
    const href = await evidence.getAttribute("href");
    const original = await page.request.get(new URL(href, page.url()).href);
    assert.equal(original.status(), 200);
    assert.deepEqual(
      await original.body(),
      Buffer.from(imageFixture("png", 93), "base64"),
    );
    await region.screenshot({ path: "docs/design/web-budget-variance.png" });
  } else {
    assert.equal(
      await row.getByRole("cell", { name: balance, exact: true }).count(),
      2,
    );
    await row.getByText("No posted entries", { exact: true }).waitFor();
    assert.equal(await row.getByText(/LABORATORY-INVOICE-52/).count(), 0);
  }
  await button("Expenditure").click();
  await page
    .getByRole("region", { name: "Actual expenditure", exact: true })
    .waitFor();
}
