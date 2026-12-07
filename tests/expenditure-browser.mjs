import assert from "node:assert/strict";
import { checkBudgetVarianceBrowser } from "./budget-variance-browser.mjs";
import {
  checkForecastReview,
  checkHistoricalForecast,
} from "./cost-forecast-browser.mjs";
import { imageFixture } from "./image.mjs";

export async function checkExpenditureBrowser(owner, reviewer) {
  const reference = "LABORATORY-INVOICE-52";
  const button = (view, name) =>
    view.getByRole("button", { name, exact: true });
  const article = (page) =>
    page.getByRole("article", { name: reference, exact: true });
  const status = (page, label) =>
    article(page)
      .getByRole("heading", { name: reference + " · " + label, exact: true })
      .waitFor();
  const decision = async (page, action, reason) => {
    await article(page)
      .getByLabel("Decision", { exact: true })
      .selectOption(action);
    await article(page).getByLabel("Decision reason").fill(reason);
    await button(article(page), "Record decision").click();
  };

  await button(owner, "Expenditure").click();
  await button(owner, "Record expenditure").click();
  await owner.getByLabel("Expenditure reference").fill(reference);
  await owner
    .getByLabel("Date incurred")
    .fill(new Date().toISOString().slice(0, 10));
  await owner.getByLabel("Cost code", { exact: true }).selectOption("EARTH");
  const sources = owner.getByLabel("Commercial source");
  const source = sources.getByRole("option", {
    name: /Supplier invoice.*CS-INV-52.*INR 747\.81/,
  });
  await sources.selectOption(await source.getAttribute("value"));
  await owner
    .getByRole("link", { name: "Original supplier invoice · Revision 1" })
    .waitFor();
  await owner
    .getByLabel("Expenditure basis")
    .fill("Receipt-backed supplier invoice for 2.5 bags.");
  await button(owner, "Submit expenditure").click();
  await status(owner, "Submitted");
  assert.equal(await button(article(owner), "Record decision").count(), 0);
  await button(reviewer, "Expenditure").click();
  await status(reviewer, "Submitted");
  await decision(
    reviewer,
    "post",
    "Matched external invoice to delivered cement.",
  );
  await status(reviewer, "Posted");
  const total = "Recognized expenditure · INR 747.81";
  await reviewer.getByText(total, { exact: true }).waitFor();
  await checkBudgetVarianceBrowser(reviewer, true);
  await checkForecastReview(owner, reviewer);
  await button(owner, "Refresh expenditure").click();
  await status(owner, "Posted");
  await article(owner)
    .getByText("Reverse posted expenditure", { exact: true })
    .click();
  await article(owner)
    .getByLabel("Reversal reason")
    .fill("The supplier credited the invoice.");
  await button(article(owner), "Request reversal").click();
  await status(owner, "Reversal requested");
  await owner.getByText(total, { exact: true }).waitFor();
  assert.equal(await button(article(owner), "Record decision").count(), 0);
  await button(reviewer, "Refresh expenditure").click();
  await decision(reviewer, "reverse", "Verified written supplier credit.");
  await status(reviewer, "Reversed");
  await owner.reload();
  await button(owner, "Expenditure").click();
  await status(owner, "Reversed");
  assert.equal(await owner.getByText(total, { exact: true }).count(), 0);
  await article(owner)
    .getByText(/Ravi Kumar.*Verified written supplier credit/)
    .waitFor();
  await article(owner)
    .getByText(/Asha Shah.*The supplier credited the invoice/)
    .waitFor();
  const sourceLink = await article(owner)
    .getByRole("link", { name: /Revision 1$/ })
    .getAttribute("href");
  const file = await owner.request.get(new URL(sourceLink, owner.url()).href);
  assert.equal(file.status(), 200);
  assert.deepEqual(
    await file.body(),
    Buffer.from(imageFixture("png", 93), "base64"),
  );
  await article(owner).screenshot({
    path: "docs/design/web-expenditure-review.png",
  });
  await checkBudgetVarianceBrowser(owner, false);
  await checkHistoricalForecast(owner);
}
