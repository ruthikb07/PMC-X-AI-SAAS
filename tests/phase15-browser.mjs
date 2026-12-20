import assert from "node:assert/strict";

export async function checkPhase15Browser(page) {
  // 1. WBS, Subtasks, Kanban & Relationship Graph tab (B15, C01, C02, C05, C06)
  await page.getByRole("button", { name: "WBS & Kanban", exact: true }).click();
  await page
    .getByRole("heading", {
      name: "WBS hierarchy, Kanban board & relationship graph",
      exact: true,
    })
    .waitFor();

  await page.getByLabel("WBS code", { exact: true }).fill("1.0");
  await page
    .getByLabel("WBS title", { exact: true })
    .fill("Substructure Works");
  await page
    .getByRole("button", { name: "Save WBS node", exact: true })
    .click();
  await page.getByText("WBS node 1.0 saved.", { exact: true }).waitFor();

  await page
    .getByLabel("Subtask title", { exact: true })
    .fill("Verify starter bar cover");
  await page.getByRole("button", { name: "Add subtask", exact: true }).click();
  await page.getByText("Subtask added.", { exact: true }).waitFor();
  await page
    .getByRole("button", { name: /\[ \] Verify starter bar cover/ })
    .click();
  await page.getByText("Subtask marked complete.", { exact: true }).waitFor();

  await page
    .getByLabel("Move Place pile cap concrete column", { exact: true })
    .selectOption("in_progress");
  await page.getByText("Task moved to in_progress.", { exact: true }).waitFor();

  await page
    .getByRole("button", { name: "Inspect relationship graph", exact: true })
    .click();
  await page
    .getByRole("heading", {
      name: "Unified project relationship graph",
      exact: true,
    })
    .waitFor();
  await page.getByText(/Nodes: \d+ · Edges: \d+/).waitFor();

  // 2. Project Issues, Site Instructions, Work Log & Collaboration tab (C08, C09, J03, J06, J07)
  await page
    .getByRole("button", { name: "Issues & site log", exact: true })
    .click();
  await page
    .getByRole("heading", {
      name: "Site diary and issues",
      exact: true,
    })
    .waitFor();

  await page
    .getByLabel("Issue title", { exact: true })
    .fill("Pier boxout alignment");
  await page
    .getByLabel("Issue description", { exact: true })
    .fill("Boxout shifted 12mm prior to rebar cage lower.");
  await page.getByRole("button", { name: "Submit issue", exact: true }).click();
  await page.getByText("Issue ISS-101 opened.", { exact: true }).waitFor();
  await page
    .getByRole("button", { name: "Resolve issue", exact: true })
    .click();
  await page.getByText("Issue updated (resolved).", { exact: true }).waitFor();
  await page.getByRole("button", { name: "Close issue", exact: true }).click();
  await page.getByText("Issue updated (closed).", { exact: true }).waitFor();

  await page
    .getByLabel("Instruction title", { exact: true })
    .fill("Check embed plate torque");
  await page
    .getByLabel("Instruction details", { exact: true })
    .fill("Torque check anchor nuts prior to concrete cover.");
  await page
    .getByRole("button", { name: "Issue site instruction", exact: true })
    .click();
  await page
    .getByText("Site instruction SI-101 issued.", { exact: true })
    .waitFor();
  await page
    .getByRole("button", { name: "Acknowledge instruction", exact: true })
    .click();
  await page
    .getByText("Site instruction acknowledged.", { exact: true })
    .waitFor();

  await page
    .getByRole("combobox", { name: "Shift", exact: true })
    .selectOption("day");
  await page.getByLabel("Weather condition").fill("Dry");
  await page.getByLabel("Crew count", { exact: true }).fill("8");
  await page.getByLabel("Equipment count", { exact: true }).fill("0");
  await page
    .getByLabel("Work summary", { exact: true })
    .fill("Placed podium falsework bays 1-4; dry site.");
  await page
    .getByRole("button", { name: "Record work log", exact: true })
    .click();
  await page.getByText("Daily work log saved.", { exact: true }).waitFor();

  await page
    .getByLabel("Comment note", { exact: true })
    .fill("Confirmed alignment resolved with site team.");
  await page
    .getByRole("button", { name: "Post collaboration note", exact: true })
    .click();
  await page.getByText("Collaboration note posted.", { exact: true }).waitFor();

  await page.setViewportSize({ width: 390, height: 844 });
  const overflow = await page.evaluate(
    () =>
      document.documentElement.scrollWidth >
      document.documentElement.clientWidth,
  );
  assert.equal(overflow, false);
  await page.setViewportSize({ width: 1280, height: 800 });
}
