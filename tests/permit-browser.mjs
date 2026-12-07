import assert from "node:assert/strict";

export async function checkPermit(manager, field) {
  const button = (s, name) => s.getByRole("button", { name, exact: true });
  const pick = (s, name, label) =>
    s.getByLabel(name, { exact: true }).selectOption({ label });
  const record = (s) =>
    s.getByRole("article", { name: "Permit PTW-NORTH", exact: true });
  for (const page of [manager, field])
    await button(page, "Work permits").click();
  await manager
    .getByText("Issuing authorities (0 current)", { exact: true })
    .click();
  await button(manager, "Appoint an issuer").click();
  await pick(manager, "Named issuer", "Asha Shah");
  await manager.getByLabel("Permit type", { exact: true }).fill("Access");
  await manager
    .getByLabel("Appointment reason")
    .fill("Project issuer appointment for access requests");
  await button(manager, "Save appointment").click();
  await manager
    .getByText("Issuing authorities (1 current)", { exact: true })
    .waitFor();
  await button(field, "Request a permit").click();
  await field.getByLabel("Permit reference").fill("PTW-NORTH");
  await field.getByLabel("Permit type").fill("Access");
  await pick(field, "Permit location", "North pier");
  await pick(field, "Permit work package", "Substructure");
  await pick(field, "Permit holder", "Ravi Kumar");
  await field
    .getByLabel("Work description")
    .fill("Inspect the north access gate");
  await field
    .getByLabel("Identified hazards")
    .fill("See the gate inspection record");
  await field
    .getByLabel("Recorded controls")
    .fill("Supervisor review recorded");
  const stamp = (ms) => {
    const d = new Date(ms);
    return new Date(d.getTime() - 60000 * d.getTimezoneOffset())
      .toISOString()
      .slice(0, 16);
  };
  await field
    .getByLabel("Valid from (local)")
    .fill(stamp(Date.now() - 3600000));
  await field
    .getByLabel("Valid until (local)")
    .fill(stamp(Date.now() + 86400000));
  await pick(field, "Issued evidence", "Gate crew witness record · R1");
  await button(field, "Submit permit request").click();
  await record(field).getByText("Requested", { exact: true }).waitFor();
  assert.equal(await button(record(field), "Issue permit").count(), 0);
  await button(manager, "Refresh permits").click();
  await button(record(manager), "Issue permit").click();
  await manager
    .getByLabel("Decision record")
    .fill("Reviewed the issued project record");
  await pick(manager, "Issued evidence", "Gate crew witness record · R1");
  await button(manager, "Record decision").click();
  await record(manager)
    .getByText("Issued · awaiting holder", { exact: true })
    .waitFor();
  await button(field, "Refresh permits").click();
  await button(record(field), "Acknowledge permit").click();
  await field
    .getByLabel("Decision record")
    .fill("Holder received permit and checked limits");
  await button(field, "Record decision").click();
  await record(field).getByText("Active", { exact: true }).waitFor();
  await button(manager, "Revoke appointment").click();
  await manager
    .getByLabel("Appointment reason")
    .fill("Issuing appointment ended");
  await button(manager, "Save appointment").click();
  await record(manager)
    .getByText("On hold · issuing authority ended", { exact: true })
    .waitFor();
  await field.reload();
  await button(field, "Work permits").click();
  await record(field)
    .getByText("On hold · issuing authority ended", { exact: true })
    .waitFor();
  await record(field).getByText("Decision history (2)").click();
  await record(field)
    .getByText("Issuer appointment R1", { exact: true })
    .waitFor();
  await record(field)
    .getByText("Holder received permit and checked limits", { exact: true })
    .waitFor();
  const links = record(field).getByRole("link", {
    name: "Gate crew witness record · R1",
  });
  assert.equal(await links.count(), 2);
  const path = await links.last().getAttribute("href");
  assert.equal(
    (await field.request.get(new URL(path, field.url()).href)).status(),
    200,
  );
  const viewport = field.viewportSize();
  try {
    await field.setViewportSize({ width: 390, height: 844 });
    const card = await record(field).boundingBox();
    assert.ok(
      card && card.x >= 0 && card.x + card.width <= 391,
      "Permit fits the field viewport",
    );
    const summary = record(field).locator("summary");
    await summary.focus();
    await summary.press("Enter");
    assert.equal(
      await record(field).locator("details").getAttribute("open"),
      null,
    );
    await summary.press("Enter");
    await links.last().waitFor();
  } finally {
    if (viewport) await field.setViewportSize(viewport);
  }
  await record(field).screenshot({ path: "docs/design/web-work-permit.png" });
}
