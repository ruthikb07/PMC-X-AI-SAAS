import assert from "node:assert/strict";

export async function checkPhase11Browser(page) {
  await page
    .getByRole("button", { name: "AI intelligence", exact: true })
    .click();
  await page
    .getByRole("region", {
      name: "Project AI Intelligence Workspace",
      exact: true,
    })
    .waitFor();
  await page.getByText(/read_only_draft_assistant/).waitFor();

  // Ask grounded project manager assistant
  await page
    .getByLabel("Assistant role", { exact: true })
    .selectOption("project_manager");
  await page
    .getByLabel("Question or search query", { exact: true })
    .fill("commercial budget task");
  await page
    .getByRole("button", { name: "Ask grounded assistant", exact: true })
    .click();
  await page
    .getByRole("region", { name: "Assistant grounded response", exact: true })
    .or(page.locator('[aria-label="Assistant grounded response"]'))
    .waitFor();
  await page.getByText(/approve financial=false/).waitFor();

  // Run isolated commercial simulation
  await page
    .getByLabel("Scenario name", { exact: true })
    .fill("UI Cement Buffer Scenario");
  await page.getByLabel("Cost delta", { exact: true }).fill("1500.00");
  await page.getByLabel("Revenue delta", { exact: true }).fill("0.00");
  await page.getByLabel("Delay (days)", { exact: true }).fill("2");
  await page
    .getByLabel("Assumptions", { exact: true })
    .fill("Isolated browser scenario check");
  await page
    .getByRole("button", { name: "Run isolated simulation", exact: true })
    .click();
  await page.getByText("UI Cement Buffer Scenario", { exact: true }).waitFor();

  // Generate voice draft with mandatory human confirmation
  await page
    .getByLabel("Voice transcript", { exact: true })
    .fill("Completed 12.5 m3 pour on site today");
  await page
    .getByRole("button", { name: "Generate voice draft", exact: true })
    .click();
  await page.locator('[aria-label="Voice draft review"]').waitFor();
  await page.getByText(/Requires Human Confirmation:\s*true/).waitFor();

  // 390px narrow viewport zero horizontal overflow
  await page.setViewportSize({ width: 390, height: 844 });
  const overflow = await page.evaluate(
    () =>
      document.documentElement.scrollWidth >
      document.documentElement.clientWidth,
  );
  assert.equal(overflow, false);
  await page.setViewportSize({ width: 1280, height: 800 });
}
