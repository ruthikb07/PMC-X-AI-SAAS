import assert from "node:assert/strict";
export async function checkBudgetBrowser(owner, manager) {
  const button = (p, name) => p.getByRole("button", { name, exact: true });
  const row = (p, n) =>
    p.getByRole("article", { name: "Budget revision " + n, exact: true });
  await button(owner, "Budgets").click();
  await button(owner, "Set budget review limit").click();
  await owner
    .getByLabel("Reviewing manager")
    .selectOption({ label: "Ravi Kumar" });
  await owner.getByLabel("New approval ceiling").fill("500.00");
  await owner.getByLabel("Authority reason").fill("Project budget delegation");
  await button(owner, "Save budget limit").click();
  await button(owner, "Prepare budget proposal").click();
  async function submit(basis, amount) {
    await owner.getByLabel("Budget basis").fill(basis);
    await owner
      .getByLabel("Allowance 1 cost code")
      .selectOption({ label: "EARTH · Bulk excavation" });
    await owner.getByLabel("Allowance 1 amount").fill(amount);
    await owner
      .getByText("Proposed total · INR " + amount, { exact: true })
      .waitFor();
    await button(owner, "Submit budget for review").click();
  }
  async function review(n, decision, reason) {
    await button(manager, "Refresh budget").click();
    const r = row(manager, n);
    await r.getByLabel("Budget decision").selectOption(decision);
    await r.getByLabel("Review reason").fill(reason);
    await button(r, "Record budget decision").click();
    await r
      .getByRole("heading", {
        name: "Revision " + n + " · " + decision,
        exact: true,
      })
      .waitFor();
  }
  await submit("Initial excavation allowance", "500.25");
  await row(owner, 1)
    .getByText("INR 500.25 · Asha Shah", { exact: true })
    .waitFor();
  assert.equal(
    await button(row(owner, 1), "Record budget decision").count(),
    0,
  );
  await button(manager, "Budgets").click();
  const pending = row(manager, 1);
  await pending.getByLabel("Budget decision").selectOption("approved");
  await pending.getByLabel("Review reason").fill("Check delegated ceiling");
  await button(pending, "Record budget decision").click();
  await manager
    .getByRole("alert")
    .filter({ hasText: "exceeds your current approval authority" })
    .waitFor();
  await pending
    .getByRole("heading", { name: "Revision 1 · submitted", exact: true })
    .waitFor();
  await button(owner, "Set budget review limit").click();
  await owner
    .getByLabel("Reviewing manager")
    .selectOption({ label: "Ravi Kumar" });
  await owner.getByLabel("New approval ceiling").fill("700.00");
  await owner.getByLabel("Authority reason").fill("Revised budget delegation");
  await button(owner, "Save budget limit").click();
  await button(owner, "Set budget review limit").waitFor();
  await review(1, "approved", "Checked excavation rates");
  await button(owner, "Refresh budget").click();
  await owner.getByText("Revision 1 · INR 500.25", { exact: true }).waitFor();
  await button(owner, "Prepare budget proposal").click();
  await submit("Potential groundworks revision", "650.95");
  await row(owner, 2)
    .getByRole("heading", { name: "Revision 2 · submitted", exact: true })
    .waitFor();
  await owner.getByText("Revision 1 · INR 500.25", { exact: true }).waitFor();
  await review(2, "returned", "Clarify proposed groundworks");
  await owner.reload();
  await button(owner, "Budgets").click();
  await row(owner, 2)
    .getByText(/Clarify proposed groundworks/)
    .waitFor();
  await row(owner, 2)
    .getByText("Change from approved R1 · INR 150.70", { exact: true })
    .waitFor();
  await owner.getByText("Revision 1 · INR 500.25", { exact: true }).waitFor();
  await row(owner, 1).getByText("Budget allowances", { exact: true }).click();
  await row(owner, 1)
    .getByText("EARTH · Bulk excavation R2 · INR 500.25", { exact: true })
    .waitFor();
  await owner
    .getByRole("region", { name: "Project budget", exact: true })
    .screenshot({ path: "docs/design/web-project-budget.png" });
  // Exercise the previous API contract while keeping the authenticated project's real budget.
  const route = "**/v1/projects/*/budgets";
  await owner.route(route, async (request) => {
    const response = await request.fetch();
    assert.equal(response.status(), 200);
    const data = await response.json();
    delete data.commitments;
    await request.fulfill({ response, json: data });
  });
  try {
    await button(owner, "Refresh budget").click();
    await owner
      .getByText(
        "Issued order totals are unavailable from the current backend.",
      )
      .waitFor();
    await owner.getByText("Revision 1 · INR 500.25", { exact: true }).waitFor();
  } finally {
    await owner.unroute(route);
  }
}
