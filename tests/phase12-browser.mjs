import assert from "node:assert/strict";

export async function checkPhase12Browser(page) {
  // 1. Organization Admin & Webhooks tab (A08, A13, A09, Q16)
  await page
    .getByRole("button", { name: "Enterprise & webhooks", exact: true })
    .click();
  await page
    .getByRole("region", {
      name: "Organization admin, master data, entitlements and webhooks",
      exact: true,
    })
    .waitFor();

  const exportToggle = page.getByRole("checkbox", {
    name: "Allow external exports",
  });
  await exportToggle.uncheck();
  await page.getByLabel("Retention days", { exact: true }).fill("3650");
  await page
    .getByRole("button", { name: "Save organization settings", exact: true })
    .click();
  await page
    .getByText("Organization settings revision saved.", { exact: true })
    .waitFor();

  const save = page.getByRole("button", {
    name: "Save organization settings",
    exact: true,
  });
  async function saveSettings() {
    const done = page.waitForResponse(
      (res) =>
        res.url().endsWith("/enterprise/settings") &&
        res.request().method() === "POST",
    );
    await save.click();
    assert.equal((await done).status(), 201);
    await page
      .getByText("Organization settings revision saved.", { exact: true })
      .waitFor();
    await page.waitForFunction(
      () =>
        !document.querySelector(
          'form[aria-label="Organization settings form"] button[type="submit"]',
        )?.disabled,
    );
  }
  assert.equal(await exportToggle.isChecked(), false);
  await page.getByLabel("Timezone", { exact: true }).fill("Asia/Colombo");
  await saveSettings();
  assert.equal(await exportToggle.isChecked(), false);
  await exportToggle.check();
  await saveSettings();

  await page
    .getByRole("button", { name: "Save master data revision", exact: true })
    .click();
  await page
    .getByText("Master data revision saved.", { exact: true })
    .waitFor();

  await page
    .getByRole("button", { name: "Issue scoped external API key", exact: true })
    .click();
  await page.getByText(/One-time API key:/).waitFor();

  await page.setViewportSize({ width: 390, height: 844 });
  const overflowEnt = await page.evaluate(
    () =>
      document.documentElement.scrollWidth >
      document.documentElement.clientWidth,
  );
  assert.equal(overflowEnt, false);
  await page.setViewportSize({ width: 1280, height: 800 });

  // 2. Handover Packages & Project Archival tab (N06, N07)
  await page
    .getByRole("button", { name: "Handover packages", exact: true })
    .click();
  await page
    .getByRole("region", {
      name: "Handover packages and project archival",
      exact: true,
    })
    .waitFor();

  await page.getByLabel("Package code", { exact: true }).fill("HO-UI-01");
  await page
    .getByLabel("Package title", { exact: true })
    .fill("Harbour Works Final Handover Package");
  await page
    .getByRole("button", { name: "Compile handover package", exact: true })
    .click();
  await page.getByText("HO-UI-01", { exact: true }).waitFor();

  await page
    .getByRole("row", { name: /HO-UI-01/ })
    .getByRole("button", { name: "Verify manifest", exact: true })
    .click();
  await page
    .locator('[aria-label="Verified handover manifest summary"]')
    .waitFor();
  await page.getByText("Package integrity verified", { exact: true }).waitFor();
  const summary = page.locator(
    '[aria-label="Verified handover manifest summary"]',
  );
  const files = summary.getByRole("listitem");
  await files.first().waitFor();
  const count = await files.count();
  await summary
    .getByText(`Verified files: ${count} of ${count}`, { exact: true })
    .waitFor();
  for (const row of await files.all())
    assert.match(await row.innerText(), / \(revision \d+\): verified$/);

  // Archive project -> confirm read-only banner -> restore active cleanly
  await page
    .getByLabel("Archival / restore reason", { exact: true })
    .fill("Browser archival verification");
  await page
    .getByRole("button", { name: "Archive project (read-only)", exact: true })
    .click();
  await page.getByText(/Project archived \(read-only\):/).waitFor();

  await page
    .getByLabel("Archival / restore reason", { exact: true })
    .fill("Restore active for remaining checks");
  await page
    .getByRole("button", { name: "Restore project to active", exact: true })
    .click();
  await page
    .getByText("Project restored to active status.", { exact: true })
    .waitFor();

  await page.setViewportSize({ width: 390, height: 844 });
  const overflowHo = await page.evaluate(
    () =>
      document.documentElement.scrollWidth >
      document.documentElement.clientWidth,
  );
  assert.equal(overflowHo, false);
  await page.setViewportSize({ width: 1280, height: 800 });
}
