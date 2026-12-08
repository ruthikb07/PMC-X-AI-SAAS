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

export async function checkPaymentCertificationBrowser(owner, reviewer) {
  // Prepare an accepted RA-002 bill on WO-001 (since RA-001 was reversed earlier in web.mjs)
  await owner
    .getByRole("button", { name: "Contractor bills", exact: true })
    .click();
  await selectMatching(owner, "Issued work order", /WO-001/);
  await label(owner, "Bill reference").fill("RA-002");
  await label(owner, "Allocation basis").fill(
    "Certified excavation valuation for IPC testing",
  );
  await label(owner, "Quantity to bill").fill("1.000");
  await btn(owner, "Preview bill valuation").click();
  await owner.getByText("Net valuation", { exact: false }).first().waitFor();
  await btn(owner, "Submit bill for review").click();
  await owner.getByText("RA-002 · submitted", { exact: true }).waitFor();

  await reviewer
    .getByRole("button", { name: "Contractor bills", exact: true })
    .click();
  await reviewer.getByText("Review RA-002", { exact: true }).click();
  await reviewer
    .getByLabel("Bill decision", { exact: true })
    .selectOption("accepted");
  await btn(reviewer, "Record bill decision").click();
  await reviewer.getByText("RA-002 · accepted", { exact: true }).waitFor();

  // Navigate to Payment certification and check URL reload persistence
  await btn(owner, "Payment certification").click();
  await owner.waitForFunction(() =>
    new URLSearchParams(window.location.search)
      .get("tab")
      ?.includes("Payment certification"),
  );
  await owner.reload();
  await owner
    .getByRole("heading", { name: "Payment certification", exact: true })
    .waitFor();

  // Owner delegates certification authority ceiling to Ravi Kumar
  await owner
    .getByText("Certification approval limits", { exact: true })
    .click();
  await selectMatching(owner, "Certification reviewer", /Ravi Kumar/);
  await label(owner, "Authority currency").selectOption("INR");
  await label(owner, "Certification ceiling").fill("500.00");
  await label(owner, "Authority reason").fill(
    "Delegated RA bill certification limit",
  );
  await btn(owner, "Save certification limit").click();
  await owner
    .getByText("Certification authority ceiling updated.", { exact: true })
    .waitFor();

  // Draft & preview IPC-WO-001-01
  await selectMatching(owner, "Accepted RA bill", /RA-002/);
  await label(owner, "Certificate reference").fill("IPC-WO-001-01");
  await label(owner, "Period start").fill("2026-12-01");
  await label(owner, "Period end").fill("2026-12-08");
  await label(owner, "GST / Tax (%)").fill("18");
  await label(owner, "Advance recovery").fill("5.00");
  await label(owner, "Income-tax TDS (%)").fill("2");
  await label(owner, "GST TDS (%)").fill("2");
  await label(owner, "Labour cess (%)").fill("1");
  await label(owner, "Withheld hold").fill("4.00");
  await label(owner, "Withhold reason").fill(
    "Pending joint rectification check",
  );
  await selectMatching(
    owner,
    "Supporting certificate document",
    /Lift certificate.*R2/,
  );
  await label(owner, "Certification note").fill(
    "Interim certificate for approved RA-002 claim",
  );
  await btn(owner, "Preview certificate").click();
  await owner
    .getByRole("heading", { name: /Preview IPC #1 · RA-002/ })
    .waitFor();
  await btn(owner, "Submit for certification").click();
  await owner
    .getByRole("heading", { name: "IPC-WO-001-01 · Submitted", exact: true })
    .waitFor();

  // Preparer cannot certify own submission
  const ownerDraft = owner.locator("article").filter({
    has: owner.getByRole("heading", {
      name: "IPC-WO-001-01 · Submitted",
      exact: true,
    }),
  });
  assert.equal(
    await btn(ownerDraft, "Record certification decision").count(),
    0,
  );

  // Reviewer certifies IPC-WO-001-01
  await btn(reviewer, "Payment certification").click();
  const pending = reviewer.locator("article").filter({
    has: reviewer.getByRole("heading", {
      name: "IPC-WO-001-01 · Submitted",
      exact: true,
    }),
  });
  await label(pending, "Certificate decision").selectOption("certify");
  await label(pending, "Decision reason").fill(
    "Matched accepted RA-002 gross and statutory recoveries",
  );
  await btn(pending, "Record certification decision").click();
  await reviewer
    .getByRole("heading", { name: "IPC-WO-001-01 · Certified", exact: true })
    .waitFor();

  // Reload and confirm certified summary, card, and exact supporting evidence bytes
  await owner.reload();
  await btn(owner, "Payment certification").click();
  const certifiedCard = owner.locator("article").filter({
    has: owner.getByRole("heading", {
      name: "IPC-WO-001-01 · Certified",
      exact: true,
    }),
  });
  await certifiedCard.waitFor();
  const evidenceLink = certifiedCard.getByRole("link", {
    name: "IPC-WO-001-01 supporting evidence",
    exact: true,
  });
  const href = await evidenceLink.getAttribute("href");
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
    path: "docs/design/web-payment-certificate.png",
    fullPage: true,
  });
}
