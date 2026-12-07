import assert from "node:assert/strict";
import { imageFixture } from "./image.mjs";

export async function checkWarrantyBrowser(manager, field) {
  const button = (p, name) => p.getByRole("button", { name, exact: true });
  const fill = (name, value) =>
    manager.getByLabel(name, { exact: true }).fill(value);
  const original = Buffer.from(imageFixture("png", 133), "base64");
  await button(manager, "Drawings").click();
  await fill("Drawing name", "Pump warranty agreement");
  await manager.getByLabel("JPEG or PNG file").setInputFiles({
    name: "pump.png",
    mimeType: "image/png",
    buffer: original,
  });
  await button(manager, "Issue revision").click();
  await manager
    .getByText("Pump warranty agreement · Revision 1 issued.", { exact: true })
    .waitFor();
  await button(manager, "Warranties").click();
  await button(manager, "Record warranty").click();
  await fill("Warranty code", "PUMP-01");
  await fill("Asset or system", "North pier sump pump");
  await fill("Warranty issuer", "Pump service company");
  await fill("Issuer reference", "GU-301");
  await manager
    .getByLabel("Asset location")
    .selectOption({ label: "North pier" });
  await fill("Coverage starts", "2026-01-01");
  await fill("Coverage terms", "Replacement of motor and seals");
  await fill(
    "Claim instructions",
    "Quote serial N301 and attach inspection report",
  );
  await manager
    .getByLabel("Warranty source")
    .selectOption({ label: "Pump warranty agreement · R1" });
  await fill("Record reason", "Handover agreement received");
  await button(manager, "Save warranty revision").click();
  await manager
    .getByText("PUMP-01 revision 1 saved.", { exact: true })
    .waitFor();
  await button(manager, "Revise PUMP-01").click();
  await fill("Coverage ends (if recorded)", "2028-12-31");
  await fill("Record reason", "Issuer confirmed the end date");
  await button(manager, "Save warranty revision").click();
  await manager
    .getByText("PUMP-01 revision 2 saved.", { exact: true })
    .waitFor();
  await field.reload();
  await button(field, "Warranties").click();
  const record = field.getByRole("article", { name: "PUMP-01", exact: true });
  await record
    .getByText(/2026-01-01 to 2028-12-31/)
    .first()
    .waitFor();
  assert.equal(await button(field, "Record warranty").count(), 0);
  assert.equal(await button(field, "Revise PUMP-01").count(), 0);
  await record.getByText("Recorded revisions (2)").click();
  await record.getByText(/Handover agreement received/).waitFor();
  await record.getByText(/Issuer confirmed the end date/).waitFor();
  await record.getByText(/2026-01-01 to unspecified/).waitFor();
  const href = await record
    .getByRole("link", { name: "Pump warranty agreement · R1" })
    .last()
    .getAttribute("href");
  const bytes = await field.request.get(new URL(href, field.url()).href);
  assert.equal(bytes.status(), 200);
  assert.deepEqual(await bytes.body(), original);
  const viewport = field.viewportSize();
  try {
    await field.setViewportSize({ width: 390, height: 844 });
    const box = await record.boundingBox();
    assert.ok(box && box.x >= 0 && box.x + box.width <= 391);
    await record.screenshot({ path: "docs/design/web-handover-warranty.png" });
  } finally {
    if (viewport) await field.setViewportSize(viewport);
  }
}
