import assert from "node:assert/strict";
import { imageFixture } from "./image.mjs";
export async function checkFinalWalkdown(manager, field) {
  const btn = (p, name) => p.getByRole("button", { name, exact: true });
  const plan = (p) =>
    p.getByRole("article", { name: "Final inspection FI-GATE", exact: true });
  await btn(manager, "Inspections").click();
  await btn(manager, "Schedule final inspection").click();
  await manager.getByLabel("Appointment reference").fill("FI-GATE");
  await manager
    .getByLabel("Final inspection checklist")
    .selectOption({ label: "Pier finish walkdown · R2" });
  await manager
    .getByLabel("Final inspection package")
    .selectOption({ label: "Substructure" });
  await manager.getByLabel("Final inspection area").fill("Completed gate post");
  await manager
    .getByLabel("Appointed inspector")
    .selectOption({ label: "Ravi Kumar" });
  await manager.getByLabel("Inspection due date").fill("2027-03-01");
  await manager
    .getByLabel("Appointment instructions")
    .fill("Record gate post finish and mark before handover");
  await btn(manager, "Issue appointment").click();
  await plan(manager).getByText("Scheduled", { exact: true }).waitFor();
  await btn(field, "Inspections").click();
  await btn(plan(field), "Start appointed inspection").click();
  const area = field.getByLabel("Inspection area", { exact: true });
  assert.equal(await area.inputValue(), "Completed gate post");
  assert.equal(await area.isEditable(), false);
  await field.getByLabel("Inspection date").fill("2026-12-07");
  for (const label of ["Surface finish", "Location mark", "Joint label"])
    await field.getByLabel(label + " result").selectOption("pass");
  const original = Buffer.from(imageFixture("png", 174), "base64");
  await field
    .getByLabel("Inspection photograph", { exact: true })
    .setInputFiles({
      name: "post.png",
      mimeType: "image/png",
      buffer: original,
    });
  await btn(field, "Submit inspection").click();
  await plan(field)
    .getByText("Awaiting independent review", { exact: true })
    .waitFor();
  await btn(manager, "Refresh inspections").click();
  await plan(manager)
    .getByRole("link", { name: "Open field observation" })
    .click();
  const row = manager.getByRole("article", {
    name: "Completed gate post inspection 2026-12-07",
    exact: true,
  });
  await row.getByLabel("Inspection decision").selectOption("recorded");
  await row
    .getByLabel("Inspection review reason")
    .fill("Observed marks and finish recorded for handover.");
  await btn(row, "Save inspection review").click();
  await plan(manager)
    .getByText("Independently reviewed", { exact: true })
    .waitFor();
  await field.reload();
  await btn(field, "Inspections").click();
  await plan(field)
    .getByText("Observed marks and finish recorded for handover.", {
      exact: true,
    })
    .waitFor();
  const href = await plan(field)
    .getByRole("link", { name: "Open field observation" })
    .getAttribute("href");
  const linked = field.locator(href);
  const photo = await linked
    .getByRole("link", { name: "Inspection photograph" })
    .getAttribute("href");
  const response = await field.request.get(new URL(photo, field.url()).href);
  assert.equal(response.status(), 200);
  assert.deepEqual(await response.body(), original);
  await plan(field).screenshot({
    path: "docs/design/web-final-inspection.png",
  });
}
