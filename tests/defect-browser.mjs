import assert from "node:assert/strict";
import { imageFixture } from "./image.mjs";
export async function checkFieldDefect(manager, engineer) {
  const button = (p, name) => p.getByRole("button", { name, exact: true });
  const original = Buffer.from(imageFixture("png", 126), "base64");
  await button(engineer, "Field defects").click();
  await button(engineer, "Report a defect").click();
  const date = engineer.getByLabel("Observation date");
  const localDay = await engineer.evaluate(() =>
    new Intl.DateTimeFormat("sv-SE").format(new Date()),
  );
  assert.equal(await date.inputValue(), localDay);
  assert.equal(await date.getAttribute("max"), localDay);
  await engineer.getByLabel("Defect title").fill("Chipped pier edge");
  await engineer
    .getByLabel("Observed condition")
    .fill("Concrete chipped at the north face below the pour joint.");
  await engineer.getByLabel("Severity", { exact: true }).selectOption("major");
  await date.fill("2026-11-20");
  await engineer
    .getByLabel("Observed location")
    .selectOption({ label: "North pier" });
  await engineer
    .getByLabel("Affected work package")
    .selectOption({ label: "Substructure" });
  await engineer.getByLabel("Original defect photograph").setInputFiles({
    name: "original-defect.png",
    mimeType: "image/png",
    buffer: original,
  });
  await button(engineer, "Submit defect").click();
  const defect = (p) =>
    p.getByRole("article", { name: "Chipped pier edge", exact: true });
  await defect(engineer).getByText("Awaiting assignment").waitFor();
  await button(manager, "Drawings").click();
  await manager
    .getByLabel("Drawing name", { exact: true })
    .waitFor({ timeout: 25000 });
  await manager
    .getByLabel("Drawing name", { exact: true })
    .fill("Pier edge repair record");
  await manager.getByLabel("JPEG or PNG file").setInputFiles({
    name: "repair.png",
    mimeType: "image/png",
    buffer: Buffer.from(imageFixture("png", 127), "base64"),
  });
  await button(manager, "Issue revision").click();
  await manager
    .getByRole("heading", { name: "Pier edge repair record" })
    .waitFor();
  await button(manager, "Field defects").click();
  await button(defect(manager), "Assign for disposition").click();
  const selected = manager
    .getByLabel("Original failed finding")
    .locator("option:checked");
  assert.match(
    await selected.textContent(),
    /Chipped pier edge.*North pier.*Substructure/,
  );
  await manager.getByLabel("Case reference").fill("NCR-EDGE");
  await manager
    .getByLabel("Non-conformance description")
    .fill("Repair and inspect the pier edge.");
  await manager
    .getByLabel("Responsible person")
    .selectOption({ label: "Ravi Kumar" });
  await manager.getByLabel("Target date").fill("2026-12-20");
  await button(manager, "Save new case").click();
  const record = (p) =>
    p.getByRole("article", { name: "NCR-EDGE", exact: true });
  await record(manager)
    .getByRole("heading", { name: "NCR-EDGE · Open" })
    .waitFor();
  await button(engineer, "Non-conformances").click();
  await button(record(engineer), "Propose disposition").click();
  await record(engineer)
    .getByLabel("Disposition and work performed")
    .fill("Repaired edge; inspected and photographed.");
  await record(engineer)
    .getByLabel("Supporting record")
    .selectOption({ label: "Pier edge repair record · R1" });
  await button(record(engineer), "Submit disposition").click();
  await record(engineer)
    .getByRole("heading", { name: "NCR-EDGE · Awaiting review" })
    .waitFor();
  await button(manager, "Refresh cases").click();
  await record(manager).getByLabel("Disposition review").selectOption("closed");
  await record(manager)
    .getByLabel("Review reason")
    .fill("Verified the completed repair record.");
  await button(record(manager), "Record disposition review").click();
  await record(manager)
    .getByRole("heading", { name: "NCR-EDGE · Closed" })
    .waitFor();
  await engineer.reload();
  await button(engineer, "Field defects").click();
  await defect(engineer)
    .getByText(/NCR-EDGE · Closed · Ravi Kumar/)
    .waitFor();
  const path = await defect(engineer)
    .getByRole("link", { name: "Original defect photograph" })
    .getAttribute("href");
  const recovered = await engineer.request.get(
    new URL(path, engineer.url()).href,
  );
  assert.equal(recovered.status(), 200);
  assert.deepEqual(await recovered.body(), original);
  await engineer
    .getByRole("region", { name: "Field defect register" })
    .screenshot({ path: "docs/design/web-field-defect.png" });
}
