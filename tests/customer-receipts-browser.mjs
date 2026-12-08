import assert from "node:assert/strict";
import { imageFixture } from "./image.mjs";
export async function checkCustomerReceiptsBrowser(owner, reviewer) {
  const button = (view, name) =>
    view.getByRole("button", { name, exact: true });
  const project = new URL(owner.url()).searchParams.get("project");
  assert.ok(project);
  const photo = imageFixture("png", 214),
    origin = new URL(owner.url()).origin;
  const issued = await owner.request.post(
    origin + "/v1/projects/" + project + "/documents",
    {
      headers: { Origin: origin },
      data: {
        name: "Bank advice CR-025",
        expectedRevision: 0,
        audience: "procurement",
        image: photo,
      },
    },
  );
  assert.equal(issued.status(), 201);
  await button(owner, "Customer receipts").click();
  await button(owner, "Record bank receipt").click();
  await owner
    .getByLabel("Customer and currency")
    .selectOption({ label: "Harbour Development · INR" });
  await owner.getByLabel("Bank reference", { exact: true }).fill("CR-025");
  await owner.getByLabel("Date received").fill("2026-12-01");
  await owner.getByLabel("Receipt amount").fill("400.25");
  await owner
    .getByLabel("Payment evidence")
    .selectOption({ label: "Bank advice CR-025 · R1" });
  await owner.getByLabel("Allocate to AR-100 R2").fill("400.25");
  await button(owner, "Submit bank receipt").click();
  const card = (p) => p.getByRole("article", { name: "CR-025", exact: true });
  await card(owner)
    .getByRole("heading", { name: "CR-025 · Awaiting clearance" })
    .waitFor();
  assert.equal(await card(owner).getByLabel("Receipt decision").count(), 0);
  await button(reviewer, "Customer receipts").click();
  await card(reviewer).getByLabel("Receipt decision").selectOption("clear");
  await card(reviewer).getByLabel("Bank settlement date").fill("2026-12-03");
  await card(reviewer)
    .getByLabel("Review reason")
    .fill("Matched incoming transfer on the bank statement");
  await button(card(reviewer), "Save bank decision").click();
  await card(reviewer)
    .getByRole("heading", { name: "CR-025 · Cleared" })
    .waitFor();
  await owner.reload();
  await card(owner)
    .getByRole("heading", { name: "CR-025 · Cleared" })
    .waitFor();
  const balance = owner
    .getByRole("table", { name: "Customer invoice balances" })
    .getByRole("row")
    .filter({ hasText: "AR-100 R2" });
  assert.deepEqual(await balance.getByRole("cell").allTextContents(), [
    "2025-12-31",
    "INR",
    "1062.00",
    "0.00",
    "400.25",
    "661.75",
    "661.75",
  ]);
  await owner.setViewportSize({ width: 390, height: 844 });
  assert.ok(
    await owner.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  );
  await owner.setViewportSize({ width: 1440, height: 920 });
  await owner
    .getByRole("region", { name: "Customer receipt register" })
    .screenshot({ path: "docs/design/web-customer-receipts.png" });
  await button(owner, "Cash flow").click();
  const monthly = owner
    .getByRole("table", { name: "Monthly cash flow" })
    .getByRole("row")
    .filter({ hasText: "2026-12" });
  await monthly.getByRole("cell", { name: "375.25", exact: true }).waitFor();
  await button(monthly, "Show sources for 2026-12 INR").click();
  const evidence = owner.getByRole("link", {
    name: "CR-025 evidence revision 1",
    exact: true,
  });
  const bytes = await owner.request.get(
    new URL(await evidence.getAttribute("href"), owner.url()).href,
  );
  assert.equal(bytes.status(), 200);
  assert.deepEqual(await bytes.body(), Buffer.from(photo, "base64"));
}
