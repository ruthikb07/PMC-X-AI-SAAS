import assert from "node:assert/strict";
import { imageFixture } from "./image.mjs";

export async function checkPhase9Browser(page, reviewer) {
  await page.getByRole("button", { name: "Drawings", exact: true }).click();
  await page.getByText("Create repository folder", { exact: true }).click();
  await page.getByLabel("Folder code", { exact: true }).fill("WI-EDGE");
  await page
    .getByLabel("Folder name", { exact: true })
    .fill("Field Work Instructions");
  await page.getByRole("button", { name: "Save folder", exact: true }).click();
  await page.getByText("Repository folder created.", { exact: true }).waitFor();

  // Issue Work Instruction R1 in Drawings
  const buf1 = Buffer.from(imageFixture("png", 241), "base64");
  const buf2 = Buffer.from(imageFixture("png", 242), "base64");
  await page.getByLabel("Drawing name", { exact: true }).fill("WI-EDGE-POUR");
  await page
    .getByLabel("PDF, JPEG or PNG file", { exact: true })
    .setInputFiles({
      name: "wi-pour-r1.png",
      mimeType: "image/png",
      buffer: buf1,
    });
  await page
    .getByRole("button", { name: "Issue revision", exact: true })
    .click();
  await page
    .getByText("WI-EDGE-POUR · Revision 1 issued.", { exact: true })
    .waitFor();

  // Issue controlled copy distribution of R1 to reviewer
  await page
    .getByText("Issue controlled copy distribution", { exact: true })
    .click();
  await page
    .getByLabel("Current document revision", { exact: true })
    .selectOption({ label: "WI-EDGE-POUR · Current R1" });
  await page.getByLabel("Copy series code", { exact: true }).fill("CC-EDGE-01");
  await page
    .getByLabel("Acknowledge by date", { exact: true })
    .fill("2027-07-15");
  await page
    .getByLabel("Distribution instruction", { exact: true })
    .fill("Execute slab pour per R1 controlled copy");
  await page.locator('input[name="distMember"]').first().check();
  await page
    .getByRole("button", { name: "Issue controlled copy", exact: true })
    .click();
  await page
    .getByText("Controlled copy distribution issued.", { exact: true })
    .waitFor();

  // Issue Revision 2 of WI-EDGE-POUR, then confirm superseded banner appears on R1 controlled copy
  await page.getByLabel("Drawing name", { exact: true }).fill("WI-EDGE-POUR");
  await page
    .getByLabel("PDF, JPEG or PNG file", { exact: true })
    .setInputFiles({
      name: "wi-pour-r2.png",
      mimeType: "image/png",
      buffer: buf2,
    });
  await page
    .getByRole("button", { name: "Issue revision", exact: true })
    .click();
  await page
    .getByText("WI-EDGE-POUR · Revision 2 issued.", { exact: true })
    .waitFor();
  await page
    .getByText(
      "SUPERSEDED — R1 replaced by R2. Do not use for active site work.",
      { exact: true },
    )
    .waitFor();

  // Verify visual workflow builder in Document approvals
  await page
    .getByRole("button", { name: "Document approvals", exact: true })
    .click();
  await page.getByText("Review policy", { exact: true }).click();
  await page
    .getByRole("region", { name: "Visual workflow pipeline", exact: true })
    .waitFor();
  await page.getByText("Visual workflow builder", { exact: true }).waitFor();

  // Verify 390px mobile viewport fits Document approvals & Drawings without horizontal overflow
  await page.setViewportSize({ width: 390, height: 844 });
  const overflowApprovals = await page.evaluate(
    () =>
      document.documentElement.scrollWidth >
      document.documentElement.clientWidth,
  );
  assert.equal(overflowApprovals, false);
  await page.getByRole("button", { name: "Drawings", exact: true }).click();
  await page
    .getByRole("region", {
      name: "Document repository filing and controlled distribution",
      exact: true,
    })
    .waitFor();
  const overflowDrawings = await page.evaluate(
    () =>
      document.documentElement.scrollWidth >
      document.documentElement.clientWidth,
  );
  assert.equal(overflowDrawings, false);
  await page.setViewportSize({ width: 1280, height: 800 });

  // Second authorized manager sees persisted repository folder & controlled distribution status after reload
  await reviewer.reload();
  await reviewer.getByRole("button", { name: "Drawings", exact: true }).click();
  await reviewer
    .getByLabel("Repository folder filter", { exact: true })
    .locator("option", { hasText: "WI-EDGE · Field Work Instructions" })
    .waitFor({ state: "attached" });
  await reviewer
    .getByRole("article", { name: "Controlled copy CC-EDGE-01" })
    .waitFor();
}
