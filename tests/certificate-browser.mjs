import assert from "node:assert/strict";
import { imageFixture } from "./image.mjs";
export async function checkCertificateBrowser(manager, field) {
  const button = (page, name) =>
    page.getByRole("button", { name, exact: true });
  const fill = (name, value) =>
    manager.getByLabel(name, { exact: true }).fill(value);
  const bytes = (seed) => Buffer.from(imageFixture("png", seed), "base64");
  async function issue(name, seed, revision) {
    // On re-entry the search results can arrive before the revision register.
    // Hold the register request(s) until after checking the disabled button state.
    const pattern = /\/documents\?includePdf=true$/;
    let release;
    const handler = async (route) => {
      await hold;
      await route.continue().catch(() => {});
    };
    let hold;
    if (revision === 2) {
      hold = new Promise((resolve) => {
        release = resolve;
      });
      await manager.route(pattern, handler);
    }
    await button(manager, "Drawings").click();
    await fill("Drawing name", name);
    await manager.getByLabel("JPEG or PNG file").setInputFiles({
      name: "issuer.png",
      mimeType: "image/png",
      buffer: bytes(seed),
    });
    if (release) {
      try {
        assert.equal(
          await button(manager, "Issue revision").isDisabled(),
          true,
        );
      } finally {
        release();
        await manager.unroute(pattern, handler);
      }
    }
    await button(manager, "Issue revision").click();
    await manager
      .getByText(name + " · Revision " + revision + " issued.", { exact: true })
      .waitFor();
  }
  await issue("Lift certificate", 175, 1);
  await button(manager, "Certificates").click();
  await button(manager, "Record certificate").click();
  await fill("Register code", "LIFT-A");
  await fill("Certificate title", "Lift examination");
  await fill("Issuing authority", "Independent inspector");
  await fill("Issuer certificate number", "L-201");
  await fill("Certified scope", "Car A");
  await fill("Issue date", "2026-11-21");
  await manager
    .getByLabel("Work package", { exact: true })
    .selectOption({ label: "Substructure" });
  await manager
    .getByLabel("Issued certificate document")
    .selectOption({ label: "Lift certificate · R1" });
  await fill("Record reason", "Examiner issued the original");
  await Promise.all([
    manager.waitForResponse((r) =>
      r.url().endsWith("/documents?includePdf=true"),
    ),
    button(manager, "Save certificate revision").click(),
  ]);
  await manager
    .getByText("Certificate revision saved.", { exact: true })
    .waitFor();
  await issue("Lift certificate", 176, 2);
  await issue("Issuer withdrawal", 177, 1);
  await button(manager, "Certificates").click();
  await button(manager, "Revise LIFT-A").click();
  await fill("Issuer certificate number", "L-201/2");
  await fill("Expiry date (if stated)", "2027-11-21");
  await manager
    .getByLabel("Issued certificate document")
    .selectOption({ label: "Lift certificate · R2" });
  await fill("Record reason", "Revised validity received");
  await button(manager, "Save certificate revision").click();
  await button(manager, "Record withdrawal for LIFT-A").click();
  await manager
    .getByLabel("Issuer withdrawal notice")
    .selectOption({ label: "Issuer withdrawal · R1" });
  await fill(
    "Record reason",
    "Issuer has withdrawn the record pending reinspection",
  );
  await button(manager, "Save withdrawal").click();
  await manager.getByText("Withdrawal recorded.", { exact: true }).waitFor();
  await field.reload();
  await button(field, "Certificates").click();
  const record = field.getByRole("article", { name: "LIFT-A", exact: true });
  await record
    .getByRole("heading", { name: "Withdrawn", exact: true })
    .waitFor();
  await record
    .getByText("Issuer has withdrawn the record pending reinspection", {
      exact: true,
    })
    .waitFor();
  assert.equal(await button(field, "Revise LIFT-A").count(), 0);
  await record.getByText("Certificate history (2)", { exact: true }).click();
  for (const [label, link, seed] of [
    ["Certificate revision 1", "Lift certificate · R1", 175],
    ["Certificate revision 2", "Lift certificate · R2", 176],
    ["Withdrawal", "Issuer withdrawal · R1", 177],
  ]) {
    const section = record.getByRole("region", { name: label, exact: true });
    const href = await section
      .getByRole("link", { name: link, exact: true })
      .getAttribute("href");
    const res = await field.request.get(new URL(href, field.url()).href);
    assert.equal(res.status(), 200);
    assert.deepEqual(await res.body(), bytes(seed));
  }
  const viewport = field.viewportSize();
  try {
    await field.setViewportSize({ width: 390, height: 844 });
    const box = await record.boundingBox();
    assert.ok(box && box.x >= 0 && box.x + box.width <= 391);
    await record.screenshot({
      path: "docs/design/web-certificate-history.png",
    });
  } finally {
    if (viewport) await field.setViewportSize(viewport);
  }
}
