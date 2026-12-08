import assert from "node:assert/strict";

export async function checkPhase5Browser(page, reviewer) {
  const selectTab = async (p, name) => {
    await p.getByRole("button", { name, exact: true }).click();
  };

  // Verify Supplier Offers commercial award recommendation UI under Enquiries
  await selectTab(page, "Enquiries");
  await page
    .getByRole("button", { name: "Open quotation comparison", exact: true })
    .first()
    .click();
  await page
    .getByText("Commercial award recommendation", { exact: true })
    .click();
  await page
    .getByLabel("Recommended quotation", { exact: true })
    .selectOption({ index: 1 });
  await page
    .getByLabel("Award recommendation rationale", { exact: true })
    .fill("Awarded based on technical compliance and lead time.");
  await page
    .getByRole("button", { name: "Recommend offer for award", exact: true })
    .click();
  await page.getByText(/Recorded award recommendation revision 1\./).waitFor();

  // Verify Multi-step approval policy UI under Purchase orders (in EUR so INR PO-1 remains untouched)
  await selectTab(page, "Purchase orders");
  await page.getByText("Multi-step approval policy", { exact: true }).click();
  await page.getByLabel("Policy currency", { exact: true }).selectOption("EUR");
  await page.getByLabel("Single-step ceiling", { exact: true }).fill("100.00");
  await page
    .getByLabel("Escalated two-step ceiling", { exact: true })
    .fill("1000.00");
  await page
    .getByLabel("Policy change reason", { exact: true })
    .fill("Multi-step EUR approval threshold");
  await page
    .getByRole("button", { name: "Save approval policy", exact: true })
    .click();
  await page.getByText(/Approval policy revision 1 saved\./).waitFor();

  await page.reload();
  await selectTab(page, "Purchase orders");
  await page.getByText("Multi-step approval policy", { exact: true }).click();
  await page
    .getByText(/EUR · Single-step 100\.00 · Escalated 1000\.00/)
    .waitFor();

  // Confirm second manager also sees the multi-step policy cleanly
  await selectTab(reviewer, "Purchase orders");
  await reviewer
    .getByText("Multi-step approval policy", { exact: true })
    .click();
  await reviewer
    .getByText(/EUR · Single-step 100\.00 · Escalated 1000\.00/)
    .waitFor();

  // Check 390px responsive fit
  await page.setViewportSize({ width: 390, height: 844 });
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth,
  );
  assert.ok(
    overflow <= 2,
    "Expected <=2px horizontal overflow at 390px, got " + overflow,
  );
  await page.setViewportSize({ width: 1440, height: 920 });
}
