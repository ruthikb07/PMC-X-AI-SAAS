import assert from "node:assert/strict";
import { imageFixture } from "./image.mjs";
export async function checkNonconformance(manager, responsible) {
  const button = (p, name) => p.getByRole("button", { name, exact: true });
  await button(manager, "Drawings").click();
  await manager
    .getByLabel("Drawing name", { exact: true })
    .fill("Isolated batch disposition");
  const original = Buffer.from(imageFixture("png", 123), "base64");
  await manager.getByLabel("JPEG or PNG file").setInputFiles({
    name: "disposition.png",
    mimeType: "image/png",
    buffer: original,
  });
  await button(manager, "Issue revision").click();
  await manager
    .getByRole("heading", { name: "Isolated batch disposition" })
    .waitFor();
  await button(manager, "Non-conformances").click();
  await button(manager, "Open non-conformance").click();
  const choice = manager.getByLabel("Original failed finding");
  const value = await choice
    .getByRole("option", { name: /QC-LT-42.*29.999999 MPa/ })
    .getAttribute("value");
  await choice.selectOption(value);
  await manager.getByLabel("Case reference").fill("NCR-LT-42");
  await manager
    .getByLabel("Non-conformance description")
    .fill("Segregate affected cement and document the batch disposition.");
  await manager
    .getByLabel("Responsible person")
    .selectOption({ label: "Ravi Kumar" });
  await manager
    .getByLabel("Target date")
    .fill(new Date(Date.now() + 86400000).toISOString().slice(0, 10));
  await button(manager, "Save new case").click();
  const caseFor = (p) =>
    p.getByRole("article", { name: "NCR-LT-42", exact: true });
  await caseFor(manager)
    .getByRole("heading", { name: "NCR-LT-42 · Open" })
    .waitFor();
  await button(responsible, "Non-conformances").click();
  const field = caseFor(responsible);
  async function submit(reason) {
    await button(field, "Propose disposition").click();
    await field.getByLabel("Disposition and work performed").fill(reason);
    await field
      .getByLabel("Supporting record")
      .selectOption({ label: "Isolated batch disposition · R1" });
    await button(field, "Submit disposition").click();
    await field
      .getByRole("heading", { name: "NCR-LT-42 · Awaiting review" })
      .waitFor();
    assert.equal(await button(field, "Record disposition review").count(), 0);
  }
  async function review(decision, reason) {
    await button(manager, "Refresh cases").click();
    const record = caseFor(manager);
    await record.getByLabel("Disposition review").selectOption(decision);
    await record.getByLabel("Review reason").fill(reason);
    await button(record, "Record disposition review").click();
    await record
      .getByRole("heading", {
        name: "NCR-LT-42 · " + (decision === "closed" ? "Closed" : "Returned"),
      })
      .waitFor();
  }
  await submit("Held the delivered batch in segregated storage.");
  await review("returned", "Identify the segregated stock and its receipt.");
  await button(responsible, "Refresh cases").click();
  await submit(
    "Checked lot LOT-01 against receipt DN-52 and the attached record.",
  );
  await review("closed", "Confirmed segregation against the issued record.");
  await manager.reload();
  await button(manager, "Non-conformances").click();
  const record = caseFor(manager);
  await record.getByRole("heading", { name: "NCR-LT-42 · Closed" }).waitFor();
  await record.getByText("Case history (5)", { exact: true }).click();
  await record.getByText(/Identify the segregated stock/).waitFor();
  await record.getByText(/29.999999 MPa outside limits/).waitFor();
  const evidence = record.getByRole("link", {
    name: "Disposition evidence · Isolated batch disposition R1",
  });
  assert.equal(await evidence.count(), 2);
  const href = await evidence.first().getAttribute("href");
  const file = await manager.request.get(new URL(href, manager.url()).href);
  assert.equal(file.status(), 200);
  assert.deepEqual(await file.body(), original);
  await record.screenshot({ path: "docs/design/web-nonconformance.png" });
}
