import assert from "node:assert/strict";
import { imageFixture } from "./image.mjs";

const btn = (page, name) => page.getByRole("button", { name, exact: true });
const label = (page, name) => page.getByLabel(name, { exact: true });

async function selectMatching(page, field, pattern) {
  const select = label(page, field);
  const option = select.locator("option").filter({ hasText: pattern });
  await option.first().waitFor({ state: "attached" });
  const value = await option.first().getAttribute("value");
  assert.ok(value);
  await select.selectOption(value);
}

export async function checkPaymentDisbursementBrowser(owner, reviewer) {
  await btn(owner, "Payment tracking").click();
  await owner.waitForFunction(() =>
    new URLSearchParams(window.location.search)
      .get("tab")
      ?.includes("Payment tracking"),
  );
  await owner.reload();
  await owner
    .getByRole("heading", { name: "Payment tracking", exact: true })
    .waitFor();

  // Verify certified IPC-WO-001-01 balance shows in table
  await owner
    .getByRole("table", { name: "Certified certificate balances" })
    .getByText(/IPC-WO-001-01/)
    .waitFor();

  // Record a partial NEFT tranche against IPC-WO-001-01
  await selectMatching(owner, "Certified payment certificate", /IPC-WO-001-01/);
  await label(owner, "Disbursement date").fill("2026-12-07");
  await label(owner, "Payment mode").selectOption("NEFT");
  await label(owner, "Bank / UTR / Cheque reference").fill("UTR-20261208-001");
  await label(owner, "Disbursement amount").fill("25.00");
  await label(owner, "Account / Treasury note").fill(
    "Partial milestone transfer against IPC-WO-001-01",
  );
  await selectMatching(
    owner,
    "Payment advice document",
    /Lift certificate.*R2/,
  );
  await btn(owner, "Record disbursement tranche").click();
  await owner
    .getByRole("heading", {
      name: "UTR-20261208-001 · Recorded (in-flight)",
      exact: true,
    })
    .waitFor();

  // Preparer cannot verify/clear own tranche
  const ownerCard = owner.locator("article").filter({
    has: owner.getByRole("heading", {
      name: "UTR-20261208-001 · Recorded (in-flight)",
      exact: true,
    }),
  });
  assert.equal(await btn(ownerCard, "Record settlement decision").count(), 0);

  // Second manager verifies bank settlement (clears tranche)
  await btn(reviewer, "Payment tracking").click();
  const pending = reviewer.locator("article").filter({
    has: reviewer.getByRole("heading", {
      name: "UTR-20261208-001 · Recorded (in-flight)",
      exact: true,
    }),
  });
  await label(pending, "Settlement decision").selectOption("clear");
  await label(pending, "Bank settlement date").fill("2026-12-08");
  await label(pending, "Settlement reason").fill(
    "Confirmed credit on project bank statement",
  );
  await btn(pending, "Record settlement decision").click();
  await reviewer
    .getByRole("heading", {
      name: "UTR-20261208-001 · Cleared",
      exact: true,
    })
    .waitFor();

  // Reload and confirm cleared reconciliation, evidence bytes, and 390px layout
  await owner.reload();
  await btn(owner, "Payment tracking").click();
  const clearedCard = owner.locator("article").filter({
    has: owner.getByRole("heading", {
      name: "UTR-20261208-001 · Cleared",
      exact: true,
    }),
  });
  await clearedCard.waitFor();
  await owner.getByText("Cleared paid · INR 25.00", { exact: true }).waitFor();
  const adviceLink = clearedCard.getByRole("link", {
    name: "UTR-20261208-001 payment advice",
    exact: true,
  });
  const href = await adviceLink.getAttribute("href");
  assert.ok(href);
  const file = await owner.request.get(new URL(href, owner.url()).href);
  assert.equal(file.status(), 200);
  assert.deepEqual(
    await file.body(),
    Buffer.from(imageFixture("png", 176), "base64"),
  );
  await owner.setViewportSize({ width: 390, height: 844 });
  const overflow = await owner.evaluate(
    () =>
      document.documentElement.scrollWidth -
      document.documentElement.clientWidth,
  );
  assert.equal(overflow, 0);
  await owner.setViewportSize({ width: 1440, height: 920 });
  await owner.screenshot({
    path: "docs/design/web-payment-disbursement.png",
    fullPage: true,
  });
  await btn(owner, "Cash flow").click();
  await label(owner, "Cash flow currency").selectOption("INR");
  await label(owner, "From month").fill("2026-12");
  await label(owner, "Through month").fill("2026-12");
  await btn(owner, "Apply filters").click();
  const monthly = owner.getByRole("table", { name: "Monthly cash flow" });
  const december = monthly.getByRole("row").filter({ hasText: "2026-12" });
  await december.getByRole("cell", { name: "25.00", exact: true }).waitFor();
  await btn(december, "Show sources for 2026-12 INR").click();
  const evidence = owner.getByRole("link", {
    name: "UTR-20261208-001 evidence revision 2",
  });
  const source = await owner.request.get(
    new URL(await evidence.getAttribute("href"), owner.url()).href,
  );
  assert.equal(source.status(), 200);
  assert.deepEqual(await source.body(), await file.body());
  await owner.setViewportSize({ width: 390, height: 844 });
  assert.equal(
    await owner.evaluate(
      () =>
        document.documentElement.scrollWidth -
        document.documentElement.clientWidth,
    ),
    0,
  );
  await owner.setViewportSize({ width: 1440, height: 920 });
  await owner.screenshot({
    path: "docs/design/web-cash-flow.png",
    fullPage: true,
  });
}
