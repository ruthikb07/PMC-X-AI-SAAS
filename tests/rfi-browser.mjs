import assert from "node:assert/strict";
import { imageFixture } from "./image.mjs";

export async function checkRfi(manager, field, base) {
  const button = (page, name) =>
    page.getByRole("button", { name, exact: true });
  const record = (page) =>
    page.getByRole("article", { name: "RFI RFI-NORTH", exact: true });
  const pick = (page, label, value) =>
    page.getByLabel(label, { exact: true }).selectOption({ label: value });
  const origin = new URL(manager.url()).origin,
    sheet = "North pier section";
  async function issue(revision) {
    const res = await manager.request.post(origin + base + "/documents", {
      headers: { Origin: origin },
      data: {
        name: sheet,
        expectedRevision: revision - 1,
        image: imageFixture("png", 170 + revision),
      },
    });
    assert.equal(res.status(), 201);
  }
  await issue(1);
  await button(field, "Drawings").click();
  const drawing = field.getByRole("article", {
    name: sheet + " R1",
    exact: true,
  });
  await button(drawing, "Start RFI").click();
  const source = field.getByLabel("Referenced drawing or document");
  await source.waitFor();
  const draftUrl = field.url();
  assert.equal(
    await source.locator("option:checked").innerText(),
    sheet + " · R1",
  );
  await field.reload();
  await source.waitFor();
  assert.equal(
    await source.locator("option:checked").innerText(),
    sheet + " · R1",
  );
  await field.getByLabel("RFI reference").fill("RFI-NORTH");
  await field
    .getByLabel("Subject", { exact: true })
    .fill("Clarify north pier section");
  await field
    .getByLabel("Field question")
    .fill("Which detail applies at the north pier?");
  await pick(field, "RFI location", "North pier");
  await pick(field, "RFI work package", "Substructure");
  await pick(field, "Referenced drawing or document", sheet + " · R1");
  await pick(field, "Reported cost impact", "Unknown");
  await pick(field, "Reported schedule impact", "Possible");
  await pick(field, "Respondent", "Asha Shah");
  await field.getByLabel("Response due").fill("2027-03-12");
  await button(field, "Save RFI record").click();
  await record(field).getByText("Awaiting answer", { exact: true }).waitFor();
  await issue(2);
  const registerUrl = field.url();
  await field.goto(draftUrl);
  await field
    .getByRole("alert")
    .filter({ hasText: "This revision is no longer available for a new RFI" })
    .waitFor();
  assert.equal(await field.getByLabel("RFI reference").count(), 0);
  await field.goto(registerUrl);
  await record(field).waitFor();
  await button(manager, "RFIs").click();
  async function answer(text) {
    await button(record(manager), "Submit answer").click();
    await manager.getByLabel("Clarification answer").fill(text);
    await pick(manager, "Answer evidence", sheet + " · R2");
    await button(manager, "Save RFI record").click();
    await record(manager)
      .getByText("Answer submitted", { exact: true })
      .waitFor();
    assert.equal(await button(record(manager), "Close RFI").count(), 0);
    await button(field, "Refresh RFIs").click();
  }
  await answer("Use the revised detail.");
  await button(record(field), "Return answer").click();
  await field
    .getByLabel("Decision reason")
    .fill("Please identify the detail number.");
  await button(field, "Save RFI record").click();
  await record(field)
    .getByText("Returned for clarification", { exact: true })
    .waitFor();
  await button(manager, "Refresh RFIs").click();
  await answer("See detail four on the revised sheet.");
  await button(record(field), "Close RFI").click();
  await field
    .getByLabel("Decision reason")
    .fill("Detail four confirmed on revision two.");
  await button(field, "Save RFI record").click();
  await record(field).getByText("Closed", { exact: true }).waitFor();
  await field.reload();
  await button(field, "RFIs").click();
  await record(field).getByText("RFI history (5)", { exact: true }).click();
  for (const text of [
    "Which detail applies at the north pier?",
    "Please identify the detail number.",
    "See detail four on the revised sheet.",
    "Detail four confirmed on revision two.",
  ]) {
    await record(field).getByText(text, { exact: true }).waitFor();
  }
  for (const [rev, count] of [
    [1, 1],
    [2, 2],
  ]) {
    const links = record(field).getByRole("link", {
      name: sheet + " · R" + rev,
      exact: true,
    });
    assert.equal(await links.count(), count);
    const res = await field.request.get(
      new URL(await links.first().getAttribute("href"), origin).href,
    );
    assert.equal(res.status(), 200);
    assert.deepEqual(
      await res.body(),
      Buffer.from(imageFixture("png", 170 + rev), "base64"),
    );
  }
  const viewport = field.viewportSize();
  try {
    await field.setViewportSize({ width: 390, height: 844 });
    const bounds = await record(field).boundingBox();
    assert.ok(
      bounds && bounds.x >= 0 && bounds.x + bounds.width <= 391,
      "RFI details fit the narrow field viewport",
    );
    const summary = record(field).locator("summary");
    await summary.focus();
    await summary.press("Enter");
    assert.equal(
      await record(field).locator("details").getAttribute("open"),
      null,
    );
    await summary.press("Enter");
    await record(field)
      .getByText("Detail four confirmed on revision two.")
      .waitFor();
  } finally {
    if (viewport) await field.setViewportSize(viewport);
  }
  await record(field).screenshot({ path: "docs/design/web-rfi-history.png" });
}
