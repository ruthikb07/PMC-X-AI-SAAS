import assert from "node:assert/strict";
import { imageFixture } from "./image.mjs";

const btn = (page, name) => page.getByRole("button", { name, exact: true });
const label = (page, name) => page.getByLabel(name, { exact: true });
async function selectMatching(page, field, pattern) {
  const select = label(page, field);
  const option = select.locator("option").filter({ hasText: pattern });
  await option.waitFor({ state: "attached" });
  assert.equal(await option.count(), 1);
  await select.selectOption(await option.getAttribute("value"));
}
export async function checkVariationBrowser(owner, reviewer) {
  await btn(owner, "Variation orders").click();
  await owner.getByText("Variation approval limits", { exact: true }).click();
  await selectMatching(owner, "Variation reviewer", /Ravi Kumar/);
  await label(owner, "Authority currency").selectOption("INR");
  await label(owner, "Variation approval ceiling").fill("5.00");
  await label(owner, "Authority reason").fill(
    "Owner delegated facade rate changes",
  );
  await btn(owner, "Save variation limit").click();
  await selectMatching(owner, "Issued work order", /WO-001/);
  await btn(owner, "Prepare variation").click();
  await label(owner, "Variation reference").fill("VO-FIELD-01");
  await label(owner, "Scope change").fill(
    "Increase the rate for outstanding footing excavation",
  );
  await selectMatching(
    owner,
    "Supporting variation document",
    /Lift certificate.*R2/,
  );
  await label(owner, "Rate change for F-01").fill("1.0000");
  await btn(owner, "Preview variation").click();
  await btn(owner, "Submit variation").click();
  await owner
    .getByRole("heading", { name: "VO-FIELD-01 · Submitted", exact: true })
    .waitFor();
  assert.equal(await btn(owner, "Record variation decision").count(), 0);
  await btn(reviewer, "Variation orders").click();
  const pending = reviewer.locator("article").filter({
    has: reviewer.getByRole("heading", {
      name: "VO-FIELD-01 · Submitted",
      exact: true,
    }),
  });
  await label(pending, "Variation decision").selectOption("approved");
  await label(pending, "Review reason").fill(
    "Matched remaining excavation to the issued instruction",
  );
  await btn(pending, "Record variation decision").click();
  await reviewer
    .getByRole("heading", { name: "VO-FIELD-01 · Approved", exact: true })
    .waitFor();
  await owner.reload();
  await btn(owner, "Variation orders").click();
  const saved = owner.locator("article").filter({
    has: owner.getByRole("heading", {
      name: "VO-FIELD-01 · Approved",
      exact: true,
    }),
  });
  const source = saved.getByRole("link", {
    name: "VO-FIELD-01 supporting document",
    exact: true,
  });
  const href = await source.getAttribute("href");
  assert.ok(href);
  const file = await owner.request.get(new URL(href, owner.url()).href);
  assert.equal(file.status(), 200);
  assert.deepEqual(
    await file.body(),
    Buffer.from(imageFixture("png", 176), "base64"),
  );
  await saved.screenshot({ path: "docs/design/web-contractor-variation.png" });
  await btn(owner, "Work orders").click();
  await owner.getByText("INR 108.14 committed", { exact: true }).waitFor();
}
