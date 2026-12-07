import assert from "node:assert/strict";
import { imageFixture } from "./image.mjs";

export async function checkIncident(manager, engineer) {
  const btn = (s, name) => s.getByRole("button", { name, exact: true });
  const item = (p) =>
    p.getByRole("article", { name: "NM-GATE-01", exact: true });
  const choose = (s, label, option) =>
    s.getByLabel(label, { exact: true }).selectOption({ label: option });
  const photo = Buffer.from(imageFixture("png", 141), "base64");
  await btn(engineer, "Incident reports").click();
  await btn(engineer, "Report an incident").click();
  await engineer.getByLabel("Incident reference").fill("NM-GATE-01");
  await choose(engineer, "Incident category", "Near miss");
  await choose(engineer, "Incident location", "North pier");
  await choose(engineer, "Incident work package", "Substructure");
  await engineer.getByLabel("Occurrence time (local)").fill("2026-11-21T09:30");
  await choose(
    engineer,
    "Related observation (optional)",
    "Loose gate at north access",
  );
  await engineer
    .getByLabel("What happened")
    .fill("Access gate swung open during inspection");
  await engineer
    .getByLabel("Actual impact")
    .fill("Gate stopped before reaching the crew");
  await engineer
    .getByLabel("Immediate response")
    .fill("Supervisor isolated the entrance");
  await engineer
    .getByLabel("Incident photograph (optional)")
    .setInputFiles({ name: "gate.png", mimeType: "image/png", buffer: photo });
  await btn(engineer, "Submit incident").click();
  await item(engineer)
    .getByText("Prior observation · Loose gate at north access")
    .waitFor();
  await btn(manager, "Incident reports").click();
  const original = await item(manager)
    .getByRole("link", { name: "Original incident photograph" })
    .getAttribute("href");
  const file = await manager.request.get(new URL(original, manager.url()).href);
  assert.equal(file.status(), 200);
  assert.deepEqual(await file.body(), photo);
  const origin = new URL(manager.url()).origin,
    base = original.split("/safety-incidents/")[0];
  const evidence = Buffer.from(imageFixture("png", 142), "base64");
  const doc = await manager.request.post(origin + base + "/documents", {
    headers: { Origin: origin },
    data: {
      name: "Gate crew witness record",
      image: evidence.toString("base64"),
      expectedRevision: 0,
    },
  });
  assert.equal(doc.status(), 201);
  await btn(item(manager), "Appoint investigator").click();
  await item(manager)
    .getByLabel("Decision note")
    .fill("Speak with the shift crew");
  await choose(item(manager), "Investigator", "Ravi Kumar");
  await item(manager).getByLabel("Investigation due").fill("2026-11-25");
  await btn(item(manager), "Save investigation record").click();
  async function history(p, n) {
    await item(p)
      .getByText("Investigation history (" + n + ")", { exact: true })
      .waitFor();
  }
  await history(manager, 1);
  async function submit(findings, n) {
    await btn(engineer, "Refresh incidents").click();
    await btn(item(engineer), "Submit investigation").click();
    await item(engineer).getByLabel("Investigation findings").fill(findings);
    await item(engineer)
      .getByLabel("Corrective action")
      .fill("Replace the latch and record the pre-shift check");
    await choose(
      item(engineer),
      "Issued investigation evidence",
      "Gate crew witness record · R1",
    );
    await btn(item(engineer), "Save investigation record").click();
    await history(engineer, n);
    await btn(manager, "Refresh incidents").click();
  }
  await submit("Latch did not engage", 2);
  await btn(item(manager), "Return investigation").click();
  await item(manager).getByLabel("Decision note").fill("Record both witnesses");
  await btn(item(manager), "Save investigation record").click();
  await history(manager, 3);
  await submit("Both witnesses observed the latch fail to engage", 4);
  await btn(item(manager), "Review investigation").click();
  await item(manager)
    .getByLabel("Decision note")
    .fill("Witness accounts and evidence checked");
  await btn(item(manager), "Save investigation record").click();
  await history(manager, 5);
  await manager.reload();
  await btn(manager, "Incident reports").click();
  await item(manager)
    .getByText("Investigation history (5)", { exact: true })
    .click();
  await item(manager)
    .getByText("Record both witnesses", { exact: true })
    .waitFor();
  await item(manager)
    .getByText("Witness accounts and evidence checked", { exact: true })
    .waitFor();
  const links = item(manager).getByRole("link", {
    name: "Gate crew witness record · R1",
    exact: true,
  });
  assert.equal(await links.count(), 2);
  const link = await links.first().getAttribute("href");
  const issued = await manager.request.get(new URL(link, manager.url()).href);
  assert.equal(issued.status(), 200);
  assert.deepEqual(await issued.body(), evidence);
  await item(manager).screenshot({
    path: "docs/design/web-incident-investigation.png",
  });
  const viewport = manager.viewportSize();
  try {
    await manager.setViewportSize({ width: 390, height: 844 });
    const bounds = await item(manager).boundingBox();
    assert.ok(
      bounds && bounds.x >= 0 && bounds.x + bounds.width <= 391,
      "Incident history fits a narrow viewport",
    );
    const summary = item(manager).locator("summary");
    await summary.focus();
    await summary.press("Enter");
    assert.equal(
      await item(manager).locator("details").getAttribute("open"),
      null,
    );
    await summary.press("Enter");
    await links.first().waitFor();
  } finally {
    if (viewport) await manager.setViewportSize(viewport);
  }
}
