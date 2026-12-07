import assert from "node:assert/strict";
import { imageFixture } from "./image.mjs";

export async function checkTransmittal(manager, field) {
  const btn = (p, name) => p.getByRole("button", { name, exact: true });
  const card = (p) =>
    p.getByRole("article", { name: "Transmittal TR-PIER", exact: true });
  const origin = new URL(manager.url()).origin;
  await btn(manager, "Transmittals").click();
  await btn(manager, "New transmittal").click();
  await manager.getByLabel("Transmittal reference").fill("TR-PIER");
  await manager
    .getByLabel("Subject", { exact: true })
    .fill("Pier access installation coordination");
  await manager
    .getByLabel("Purpose", { exact: true })
    .selectOption("coordination");
  await manager
    .getByLabel("Instructions")
    .fill("Review the revised gate detail before the coordination meeting.");
  await manager.getByLabel("Acknowledge by").fill("2027-03-20");
  await manager.getByLabel("Document source").selectOption("submittal");
  await manager
    .getByLabel("Accepted package")
    .selectOption({ label: "SUB-PIER · Pier access gate · R2" });
  await manager
    .getByRole("checkbox", { name: "Ravi Kumar", exact: true })
    .check();
  await btn(manager, "Issue transmittal").click();
  await card(manager).getByText("Source package SUB-PIER · R2").waitFor();
  await btn(field, "Transmittals").click();
  await card(field)
    .getByText("Issued · For coordination · 0 of 1 acknowledged")
    .waitFor();
  let drawingUrl;
  for (const [label, seed] of [
    ["Pier access detail · R2", 193],
    ["Gate product sheet · R1", 192],
  ]) {
    const link = card(field).getByRole("link", { name: label, exact: true });
    const url = new URL(await link.getAttribute("href"), origin).href;
    const res = await field.request.get(url);
    assert.equal(res.status(), 200);
    assert.deepEqual(
      await res.body(),
      Buffer.from(imageFixture("png", seed), "base64"),
    );
    if (seed === 193) drawingUrl = url;
  }
  await btn(card(field), "Acknowledge receipt").focus();
  await btn(card(field), "Acknowledge receipt").press("Enter");
  await field
    .getByLabel("Receipt note")
    .fill("Both coordination sheets received at site.");
  await btn(field, "Confirm receipt").click();
  await card(field)
    .getByText("Issued · For coordination · 1 of 1 acknowledged")
    .waitFor();
  await btn(manager, "Refresh transmittals").click();
  await card(manager)
    .getByText(/Ravi Kumar.*Both coordination sheets received at site/)
    .waitFor();
  await btn(card(manager), "Recall transmittal").click();
  await manager
    .getByLabel("Reason for recall")
    .fill("Alignment review reopened.");
  await btn(manager, "Confirm recall").click();
  await card(manager)
    .getByText("Recalled · For coordination · 1 of 1 acknowledged")
    .waitFor();
  for (const page of [field, manager]) {
    await page.reload();
    await btn(page, "Transmittals").click();
    await card(page)
      .getByText(/Recalled by Asha Shah.*Alignment review reopened/)
      .waitFor();
    await card(page)
      .getByText(/Ravi Kumar.*Both coordination sheets received at site/)
      .waitFor();
  }
  assert.equal(await card(field).getByRole("link").count(), 0);
  assert.equal((await field.request.get(drawingUrl)).status(), 409);
  const archived = await manager.request.get(drawingUrl);
  assert.equal(archived.status(), 200);
  assert.deepEqual(
    await archived.body(),
    Buffer.from(imageFixture("png", 193), "base64"),
  );
  const viewport = field.viewportSize();
  try {
    await field.setViewportSize({ width: 390, height: 844 });
    const bounds = await card(field).boundingBox();
    assert.ok(bounds && bounds.x >= 0 && bounds.x + bounds.width <= 391);
  } finally {
    if (viewport) await field.setViewportSize(viewport);
  }
  await card(manager).screenshot({ path: "docs/design/web-transmittal.png" });
}
