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

  // Verify stale pending draft response never overwrites newer user edits (P18 race guard)
  let releaseDelayed;
  const delayedGate = new Promise((resolve) => {
    releaseDelayed = resolve;
  });
  let interceptedFirst = false;
  await page.route("**/intelligence/voice-draft", async (route) => {
    if (!interceptedFirst) {
      interceptedFirst = true;
      await delayedGate;
    }
    await route.continue();
  });
  try {
    await page
      .getByLabel("Voice transcript", { exact: true })
      .fill("Placed 6 m3");
    await page
      .getByRole("button", { name: "Generate voice draft", exact: true })
      .click();
    await page
      .getByLabel("Voice transcript", { exact: true })
      .fill("Placed 14.5 m3");
    releaseDelayed();
    await page.waitForTimeout(250);
    assert.equal(
      await page.getByLabel("Voice transcript", { exact: true }).inputValue(),
      "Placed 14.5 m3",
    );
    assert.equal(
      await page.locator('[aria-label="Voice draft review"]').count(),
      0,
    );
  } finally {
    await page.unroute("**/intelligence/voice-draft");
  }

  // Generate draft for newer transcript cleanly and verify manager read-only guidance
  await page
    .getByRole("button", { name: "Generate voice draft", exact: true })
    .click();
  await page
    .locator('[aria-label="Voice draft review"]')
    .getByText("Clean notes: Placed 14.5 m3", { exact: true })
    .waitFor();
  assert.equal(await reviewedQuantity.inputValue(), "14.5");
  await page
    .locator('[aria-label="Voice draft review"]')
    .getByText(/requires the assigned engineer account/)
    .waitFor();
}

export async function checkEngineerVoicePersistence(fieldPage, taskId) {
  await fieldPage
    .getByRole("button", { name: "Draft a report", exact: true })
    .click();
  await fieldPage
    .getByLabel("Voice target task", { exact: true })
    .selectOption(taskId);
  await fieldPage
    .getByLabel("Voice transcript", { exact: true })
    .fill("Placed 14.5 m3");
  await fieldPage
    .getByRole("button", { name: "Generate voice draft", exact: true })
    .click();
  await fieldPage
    .locator('[aria-label="Voice draft review"]')
    .getByText("Clean notes: Placed 14.5 m3", { exact: true })
    .waitFor();
  const reviewedQuantity = fieldPage.getByLabel("Human-reviewed quantity", {
    exact: true,
  });
  assert.equal(await reviewedQuantity.inputValue(), "14.5");
  await reviewedQuantity.fill("12.25");
  await fieldPage
    .getByLabel("Confirmed site notes", { exact: true })
    .fill("Human-confirmed slab pour 12.25 m3");
  await fieldPage
    .getByLabel("Confirmed report photo", { exact: true })
    .setInputFiles({
      name: "voice-confirm.png",
      mimeType: "image/png",
      buffer: Buffer.from(
        "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
        "base64",
      ),
    });
  // Commit the real first request, then lose its acknowledgement at the client.
  const endpoint = "**/v1/projects/*/reports";
  const submit = fieldPage.getByRole("button", {
    name: "Confirm and submit field report",
    exact: true,
  });
  let firstReportId;
  let firstOperation;
  await fieldPage.route(
    endpoint,
    async (route) => {
      firstOperation = route.request().postDataJSON().operation;
      const saved = await route.fetch();
      assert.equal(saved.status(), 201);
      firstReportId = (await saved.json()).id;
      await route.abort("failed");
    },
    { times: 1 },
  );
  await submit.click();
  await fieldPage.getByRole("alert").waitFor();
  const [reportRes] = await Promise.all([
    fieldPage.waitForResponse(
      (r) =>
        r.request().method() === "POST" &&
        /\/v1\/projects\/[^/]+\/reports$/.test(new URL(r.url()).pathname),
    ),
    fieldPage
      .getByRole("button", {
        name: "Confirm and submit field report",
        exact: true,
      })
      .click(),
  ]);
  assert.equal(reportRes.status(), 201);
  const createdReport = await reportRes.json();
  assert.ok(firstReportId);
  assert.equal(
    createdReport.id,
    firstReportId,
    "A retry must recover the first persisted report",
  );
  assert.equal(reportRes.request().postDataJSON().operation, firstOperation);
  await fieldPage
    .locator('[aria-label="Confirmed field report status"]')
    .getByText(createdReport.id)
    .waitFor();
  assert.equal(await submit.isEnabled(), false);
  await fieldPage.reload();
  await fieldPage.getByRole("button", { name: "Reports", exact: true }).click();
  await fieldPage
    .getByText(/12\.25.*Human-confirmed slab pour 12\.25 m3/)
    .waitFor();
}
