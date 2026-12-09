import assert from "node:assert/strict";

export async function checkPhase11Browser(page, { photo, reportUrl, taskId }) {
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
  await checkVoiceDraftQuantities(page, taskId);

  await page.getByLabel("Photo target task").selectOption(taskId);
  await page.getByLabel("Photo file", { exact: true }).setInputFiles({
    name: "site-concrete.jpg",
    mimeType: "image/jpeg",
    buffer: photo,
  });
  await page.getByRole("button", { name: "Analyze photo for draft" }).click();
  const matched = page.getByRole("region", {
    name: "Field reports using this photograph",
  });
  const matchingLink = matched
    .locator("a")
    .filter({ hasText: "original photograph" });
  await matchingLink.first().waitFor();
  const link = await matchingLink.evaluateAll(
    (items, url) =>
      items.find((a) => a.href === url)?.closest("li")?.textContent,
    reportUrl,
  );
  assert.match(link ?? "", /9\.500 m³ reported · approved/);
  const original = await page.request.get(reportUrl);
  assert.equal(original.status(), 200);
  assert.deepEqual(await original.body(), photo);
  await page.getByLabel("Photo target task").selectOption("");
  await matched.waitFor({ state: "hidden" });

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

export async function checkVoiceDraftQuantities(page, taskId) {
  await page
    .getByLabel("Voice target task", { exact: true })
    .selectOption(taskId);
  const reviewedQuantity = page.getByLabel("Human-reviewed quantity", {
    exact: true,
  });
  for (const [transcript, expected] of [
    ["Placed 8 m3 on 2026-12-09", "8"],
    ["Between 5 and 8 m3", ""],
    ["Will install 8 m3", ""],
    ["Placed 14.5 m3 tomorrow", ""],
  ]) {
    await page.getByLabel("Voice transcript", { exact: true }).fill(transcript);
    await page
      .getByRole("button", { name: "Generate voice draft", exact: true })
      .click();
    await page
      .locator('[aria-label="Voice draft review"]')
      .getByText("Clean notes: " + transcript, { exact: true })
      .waitFor();
    assert.equal(await reviewedQuantity.inputValue(), expected, transcript);
  }
}
