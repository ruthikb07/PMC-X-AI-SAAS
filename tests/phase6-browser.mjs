import assert from "node:assert/strict";

export async function checkPhase6Browser(page, reviewer) {
  await page.getByRole("button", { name: "Schedule", exact: true }).click();
  await page.getByText("Manage activities", { exact: true }).click();

  // Create activity with non-default dependency type (SS + 1d lag)
  await page.getByLabel("Activity code", { exact: true }).fill("FINISH_PREP");
  await page
    .getByLabel("Activity name", { exact: true })
    .fill("Curing & Finish Prep");
  await page
    .getByLabel("Working calendar", { exact: true })
    .selectOption("SITE · Revision 1 · America/New_York");
  await page
    .getByLabel("Earliest permitted start", { exact: true })
    .fill("2027-03-12");
  await page.getByLabel("Duration in working days", { exact: true }).fill("1");
  await page
    .getByRole("checkbox", { name: "POUR · Place concrete", exact: true })
    .check();
  await page
    .getByLabel("Relationship for POUR", { exact: true })
    .selectOption("SS");
  await page.getByLabel("Lag days for POUR", { exact: true }).fill("1");
  await page
    .getByLabel("Activity change reason", { exact: true })
    .fill("Start-to-start overlap curing check");
  await page
    .getByRole("button", { name: "Save activity revision", exact: true })
    .click();
  await page
    .getByText("Saved FINISH_PREP revision 1.", { exact: true })
    .waitFor();

  // Inspect persisted Gantt timeline & detail readout
  await page.reload();
  await page.getByRole("button", { name: "Schedule", exact: true }).click();
  await page
    .getByRole("button", {
      name: "FINISH_PREP · Curing & Finish Prep",
      exact: true,
    })
    .click();
  await page
    .getByText("Predecessors · POUR (SS +1d)", { exact: true })
    .waitFor();

  // Second authorized user / reviewer sees the same persisted Gantt dependency label
  await reviewer.getByRole("button", { name: "Schedule", exact: true }).click();
  await reviewer
    .getByRole("button", {
      name: "FINISH_PREP · Curing & Finish Prep",
      exact: true,
    })
    .click();
  await reviewer
    .getByText("Predecessors · POUR (SS +1d)", { exact: true })
    .waitFor();

  // Narrow-screen 390px layout check on Schedule
  await page.setViewportSize({ width: 390, height: 844 });
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth,
  );
  assert.ok(
    overflow <= 2,
    "Expected <=2px horizontal overflow at 390px on Schedule, got " + overflow,
  );
  await page.setViewportSize({ width: 1440, height: 920 });
}
