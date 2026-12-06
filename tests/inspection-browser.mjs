import assert from "node:assert/strict";
import { imageFixture } from "./image.mjs";

export async function inspectWork(manager, engineer) {
  const button = (page, name) =>
    page.getByRole("button", { name, exact: true });
  await button(manager, "Inspections").click();
  await button(manager, "Create checklist").click();
  await manager.getByLabel("Checklist code").fill("PIER-QC");
  await manager.getByLabel("Checklist name").fill("Pier finish walkdown");
  await manager
    .getByLabel("Checks, one per line")
    .fill("Surface condition\nLocation mark");
  await button(manager, "Issue checklist").click();
  await manager.getByText("Checklist issued.", { exact: true }).waitFor();
  await button(engineer, "Inspections").click();
  assert.equal(await button(engineer, "Create checklist").count(), 0);
  await button(engineer, "Start inspection").click();
  await engineer
    .getByLabel("Inspection work package")
    .selectOption({ label: "Substructure" });
  const fillObservation = async (date, area, observation, detail, seed) => {
    await engineer.getByLabel("Inspection date").fill(date);
    const location = engineer.getByLabel("Inspection area");
    if (await location.isEditable()) await location.fill(area);
    else assert.equal(await location.inputValue(), area);
    await engineer
      .getByLabel("Surface condition result")
      .selectOption(observation);
    await engineer.getByLabel("Surface condition note").fill(detail);
    await engineer.getByLabel("Location mark result").selectOption("pass");
    await engineer
      .getByLabel("Inspection photograph", { exact: true })
      .setInputFiles({
        name: "pier.png",
        mimeType: "image/png",
        buffer: Buffer.from(imageFixture("png", seed), "base64"),
      });
    await button(engineer, "Submit inspection").click();
    await engineer
      .getByText("Inspection submitted for independent review.", {
        exact: true,
      })
      .waitFor();
  };
  await fillObservation(
    "2026-11-20",
    "Pier 4 north face",
    "fail",
    "Spall at edge",
    117,
  );
  await button(manager, "Refresh inspections").click();
  const original = manager.getByRole("article", {
    name: "Pier 4 north face inspection 2026-11-20",
    exact: true,
  });
  await original
    .getByText("Failed · Surface condition", { exact: true })
    .waitFor();
  await original.getByLabel("Inspection decision").selectOption("returned");
  await original
    .getByLabel("Inspection review reason")
    .fill("Repair edge and photograph the follow-up");
  await button(original, "Save inspection review").click();
  await original
    .getByText("Pier 4 north face · Returned", { exact: true })
    .waitFor();
  await button(manager, "Revise checklist").click();
  await manager
    .getByLabel("Checks, one per line")
    .fill("Surface finish\nLocation mark\nJoint label");
  await button(manager, "Issue checklist").click();
  await manager
    .getByText("Pier finish walkdown · PIER-QC R2", { exact: true })
    .waitFor();
  await button(engineer, "Refresh inspections").click();
  await button(engineer, "Reinspect returned work").click();
  await fillObservation(
    "2026-11-21",
    "Pier 4 north face",
    "pass",
    "Repaired edge photographed",
    118,
  );
  await manager.reload();
  await button(manager, "Inspections").click();
  const follow = manager.getByRole("article", {
    name: "Pier 4 north face inspection 2026-11-21",
    exact: true,
  });
  await follow.getByLabel("Inspection decision").selectOption("recorded");
  await follow
    .getByLabel("Inspection review reason")
    .fill("Follow-up observations reviewed against the issued checklist");
  await button(follow, "Save inspection review").click();
  await follow
    .getByText("Pier 4 north face · Recorded", { exact: true })
    .waitFor();
  await manager.reload();
  await button(manager, "Inspections").click();
  await follow.getByText(/PIER-QC R1.*Substructure.*Ravi Kumar/).waitFor();
  await follow.getByText(/Reviewed by Asha Shah/).waitFor();
  await original
    .getByText("Failed · Surface condition", { exact: true })
    .waitFor();
  for (const [record, seed] of [
    [original, 117],
    [follow, 118],
  ]) {
    const path = await record
      .getByRole("link", { name: "Inspection photograph" })
      .getAttribute("href");
    const file = await manager.request.get(new URL(path, manager.url()).href);
    assert.equal(file.status(), 200);
    assert.equal(
      (await file.body()).toString("base64"),
      imageFixture("png", seed),
    );
  }
  await manager
    .getByRole("region", { name: "Quality inspections" })
    .screenshot({ path: "docs/design/web-quality-inspections.png" });
}
