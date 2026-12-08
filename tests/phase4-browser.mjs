import assert from "node:assert/strict";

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

async function assertZeroOverflow390(page) {
  await page.setViewportSize({ width: 390, height: 844 });
  const overflow = await page.evaluate(
    () =>
      document.documentElement.scrollWidth -
      document.documentElement.clientWidth,
  );
  assert.equal(overflow, 0);
  await page.setViewportSize({ width: 1440, height: 920 });
}

export async function checkPhase4Browser(owner, reviewer) {
  // 1. Estimates (E04): submit and approve estimate R1
  await btn(owner, "Estimates").click();
  await btn(owner, "Prepare estimate revision").click();
  await label(owner, "Estimate title").fill("Control Estimate R1");
  await label(owner, "Indirect / overhead (%)").fill("10.000");
  await label(owner, "Contingency (%)").fill("5.000");
  await selectMatching(
    owner,
    "Supporting estimate document",
    /Lift certificate · R2/,
  );
  await label(owner, "Estimation basis & assumptions").fill(
    "Approved BOQ baseline with standard 10% overhead and 5% contingency.",
  );
  await btn(owner, "Submit estimate").click();
  await owner
    .getByRole("article", { name: "Estimate R1" })
    .getByRole("heading", { name: /Submitted/ })
    .waitFor();
  await btn(reviewer, "Estimates").click();
  const estCard = reviewer.getByRole("article", { name: "Estimate R1" });
  await label(estCard, "Review reason").fill(
    "Verified estimate quantities and contingencies",
  );
  await btn(estCard, "Record estimate decision").click();
  await estCard.getByRole("heading", { name: /Approved/ }).waitFor();
  await assertZeroOverflow390(reviewer);

  // 2. Contracts (H02): register contract agreement and approve by 2nd manager
  await btn(owner, "Contracts").click();
  await btn(owner, "Register contract agreement").click();
  await label(owner, "Contract reference").fill("CT-HARBOUR-01");
  await label(owner, "Contract title").fill("Lift & Electrical Subcontract");
  await selectMatching(owner, "Contractor", /North Civil/);
  await selectMatching(owner, "Work package", /Substructure/);
  await label(owner, "Contract sum").fill("2500.00");
  await label(owner, "Commencement date").fill("2026-01-01");
  await label(owner, "Completion date").fill("2026-12-31");
  await label(owner, "Deduction clause & basis").fill(
    "Clause 9 power & water recovery",
  );
  await selectMatching(
    owner,
    "Signed contract agreement document",
    /Lift certificate · R2/,
  );
  await label(owner, "Contract scope").fill(
    "Subcontract covering structural & lift works",
  );
  await btn(owner, "Submit contract agreement").click();
  await owner
    .getByRole("article", { name: "CT-HARBOUR-01" })
    .getByRole("heading", { name: /Submitted/ })
    .waitFor();
  await btn(reviewer, "Contracts").click();
  const ctCard = reviewer.getByRole("article", { name: "CT-HARBOUR-01" });
  await label(ctCard, "Contract decision reason").fill(
    "Signed agreement executed and checked",
  );
  await btn(ctCard, "Record contract decision").click();
  await ctCard.getByRole("heading", { name: /Active/ }).waitFor();
  await assertZeroOverflow390(reviewer);

  // 3. Supplier payments (E14): record & clear supplier payment against CS-INV-52
  await btn(owner, "Supplier payments").click();
  await selectMatching(owner, "Matched supplier invoice", /CS-INV-52/);
  await label(owner, "Payment date").fill("2026-11-20");
  await label(owner, "Supplier UTR / Bank reference").fill(
    "SUP-UTR-HARBOUR-100",
  );
  await label(owner, "Payment amount").fill("100.00");
  await label(owner, "Treasury account note").fill(
    "Partial supplier payment tranche 1",
  );
  await selectMatching(
    owner,
    "Supplier payment advice document",
    /Lift certificate · R2/,
  );
  await btn(owner, "Record supplier payment").click();
  await owner
    .getByRole("article", { name: "SUP-UTR-HARBOUR-100" })
    .getByRole("heading", { name: /Recorded/ })
    .waitFor();
  await btn(reviewer, "Supplier payments").click();
  const spCard = reviewer.getByRole("article", { name: "SUP-UTR-HARBOUR-100" });
  await label(spCard, "Bank settlement date").fill("2026-11-22");
  await label(spCard, "Settlement review reason").fill(
    "Bank transfer confirmed on statement",
  );
  await btn(spCard, "Record supplier payment decision").click();
  await spCard.getByRole("heading", { name: /Cleared/ }).waitFor();
  await assertZeroOverflow390(reviewer);

  // 4. Retention deduction register & cash payout (E13)
  await btn(owner, "Retention").click();
  await owner
    .getByRole("table", { name: "Project deductions and withholdings" })
    .waitFor();
  await assertZeroOverflow390(owner);

  // 5. Profitability (E15), Financial Reconciliation (E16), Final Accounts (H06), Contractor Performance (H08)
  await btn(owner, "Profitability").click();
  await owner
    .getByRole("table", { name: "INR profitability breakdown" })
    .waitFor();
  await owner.getByText(/Earned \/ Billed Revenue/).waitFor();
  await assertZeroOverflow390(owner);

  await btn(owner, "Reconciliation").click();
  await owner
    .getByRole("table", { name: "Financial reconciliation by currency" })
    .waitFor();
  await owner
    .getByRole("table", { name: "Reconciliation exceptions" })
    .waitFor();
  await assertZeroOverflow390(owner);

  await btn(owner, "Final accounts").click();
  await owner
    .getByRole("table", { name: "Work order closeout readiness" })
    .waitFor();
  await assertZeroOverflow390(owner);

  await btn(owner, "Contractor performance").click();
  await owner
    .getByRole("table", { name: "Contractor performance metrics" })
    .waitFor();
  await selectMatching(owner, "Evaluated contractor", /North Civil/);
  await label(owner, "Evaluation period start").fill("2026-01-01");
  await label(owner, "Evaluation period end").fill("2026-12-08");
  await selectMatching(
    owner,
    "Evaluation evidence document",
    /Lift certificate · R2/,
  );
  await label(owner, "Performance review summary").fill(
    "Source-linked periodic review verified",
  );
  await btn(owner, "Submit performance review").click();
  await owner
    .getByRole("heading", { name: /North Civil.*Submitted/ })
    .waitFor();
  await btn(reviewer, "Contractor performance").click();
  const perfCard = reviewer
    .locator("article")
    .filter({ hasText: "Source-linked periodic review verified" });
  await label(perfCard, "Evaluation review reason").fill(
    "Approved periodic performance evaluation",
  );
  await btn(perfCard, "Record performance decision").click();
  await reviewer
    .getByRole("heading", { name: /North Civil.*Approved/ })
    .waitFor();
  await assertZeroOverflow390(reviewer);
}
