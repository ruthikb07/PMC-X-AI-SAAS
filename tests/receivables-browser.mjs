import assert from "node:assert/strict";
import { imageFixture } from "./image.mjs";

export async function checkReceivablesBrowser(owner, reviewer) {
  const button = (p, name) => p.getByRole("button", { name, exact: true });
  const card = (p, rev) =>
    p.getByRole("article", { name: "AR-100 R" + rev, exact: true });
  const status = (p, rev, state) =>
    card(p, rev)
      .getByRole("heading", {
        name: "AR-100 · R" + rev + " · " + state,
        exact: true,
      })
      .waitFor();
  const review = async (p, rev, action, reason) => {
    const view = card(p, rev);
    await view.getByLabel("Invoice decision").selectOption(action);
    await view.getByLabel("Decision reason").fill(reason);
    await button(view, "Record invoice decision").click();
  };
  await button(owner, "Receivables").click();
  await button(owner, "Register customer").click();
  await owner.getByLabel("Customer code").fill("HAR");
  await owner.getByLabel("Customer name").fill("Harbour Development");
  await button(owner, "Save customer").click();
  await button(owner, "Record customer invoice").click();
  await owner
    .getByLabel("Invoice customer")
    .selectOption({ label: "HAR · Harbour Development" });
  await owner.getByLabel("Invoice reference").fill("AR-100");
  await owner.getByLabel("Issue date", { exact: true }).fill("2025-12-01");
  await owner.getByLabel("Due date", { exact: true }).fill("2025-12-31");
  await owner.getByLabel("Net amount").fill("1000");
  await owner.getByLabel("Tax amount").fill("180");
  const evidenceName = "Lift certificate · R2";
  await owner
    .getByLabel("Issued invoice evidence")
    .selectOption({ label: evidenceName });
  await owner
    .getByLabel("Invoice basis")
    .fill("December field-test progress claim");
  await button(owner, "Submit invoice for review").click();
  await status(owner, 1, "Submitted");
  assert.equal(await card(owner, 1).getByLabel("Invoice decision").count(), 0);
  await button(reviewer, "Receivables").click();
  await review(reviewer, 1, "return", "Check the billed quantity");
  await status(reviewer, 1, "Returned");
  await button(owner, "Refresh invoices").click();
  await button(card(owner, 1), "Correct invoice").click();
  await owner.getByLabel("Net amount").fill("900");
  await owner.getByLabel("Tax amount").fill("162");
  await owner
    .getByLabel("Issued invoice evidence")
    .selectOption({ label: evidenceName });
  await owner
    .getByLabel("Correction reason")
    .fill("Corrected measured quantity");
  await button(owner, "Submit invoice for review").click();
  await status(owner, 2, "Submitted");
  await button(reviewer, "Refresh invoices").click();
  await review(
    reviewer,
    2,
    "post",
    "Verified the corrected bill against its evidence",
  );
  await status(reviewer, 2, "Posted");
  await owner.reload();
  await status(owner, 2, "Posted");
  await status(owner, 1, "Returned");
  const section = owner.getByRole("region", {
    name: "Customer receivables register",
  });
  await section
    .getByText("INR · Net 900.00 · Tax 162.00 · Gross 1062.00", { exact: true })
    .first()
    .waitFor();
  const evidence = card(owner, 2).getByRole("link", { name: evidenceName });
  const bytes = await owner.request.get(
    new URL(await evidence.getAttribute("href"), owner.url()).href,
  );
  assert.equal(bytes.status(), 200);
  assert.deepEqual(
    await bytes.body(),
    Buffer.from(imageFixture("png", 176), "base64"),
  );
  await owner.setViewportSize({ width: 390, height: 844 });
  for (const control of [
    section.getByRole("heading", { name: "Customer invoices", exact: true }),
    button(section, "Register customer"),
    button(section, "Record customer invoice"),
  ]) {
    const contained = await control.evaluate((el) => {
      const bounds = el.getBoundingClientRect(),
        parent = el.parentElement.getBoundingClientRect();
      return bounds.top >= parent.top - 1 && bounds.bottom <= parent.bottom + 1;
    });
    assert.ok(
      contained,
      "Invoice heading and actions must fit fully within their container.",
    );
  }
  assert.ok(
    await owner.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  );
  await owner.setViewportSize({ width: 1440, height: 920 });
  await section.screenshot({ path: "docs/design/web-receivables.png" });
}
