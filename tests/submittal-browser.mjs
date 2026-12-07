import assert from "node:assert/strict";
import { imageFixture } from "./image.mjs";

export async function checkSubmittal(manager, field, base) {
  const btn = (s, name) => s.getByRole("button", { name, exact: true }),
    card = (p) =>
      p.getByRole("article", { name: "Submittal SUB-PIER", exact: true });
  const choose = (p, name, label) =>
    p.getByLabel(name, { exact: true }).selectOption({ label });
  const origin = new URL(manager.url()).origin,
    drawing = "Pier access detail",
    sheet = "Gate product sheet";
  async function issue(name, seed, prior = 0) {
    const res = await manager.request.post(origin + base + "/documents", {
      headers: { Origin: origin },
      data: { name, image: imageFixture("png", seed), expectedRevision: prior },
    });
    assert.equal(res.status(), 201);
  }
  await issue(drawing, 191);
  await issue(sheet, 192);
  await btn(field, "Submittals").click();
  await btn(field, "Submit a package").click();
  await field.getByLabel("Submittal reference").fill("SUB-PIER");
  await field.getByLabel("Package title").fill("Pier access gate");
  await choose(field, "Submittal category", "Shop drawing");
  await choose(field, "Submittal work package", "Substructure");
  async function submit(revision) {
    await choose(field, "Reviewing manager", "Asha Shah");
    await field.getByLabel("Review due").fill("2027-03-15");
    await field
      .getByLabel("Submission particulars")
      .fill(
        revision === 1
          ? "Access detail and product data"
          : "Revised access detail with original product sheet",
      );
    await field
      .getByRole("checkbox", { name: drawing + " · R" + revision, exact: true })
      .check();
    await field
      .getByRole("checkbox", { name: sheet + " · R1", exact: true })
      .check();
    await btn(field, "Submit document package").click();
    await card(field)
      .getByText("Awaiting review · Package R" + revision, { exact: true })
      .waitFor();
  }
  await submit(1);
  await issue(drawing, 193, 1);
  await btn(manager, "Submittals").click();
  await card(manager)
    .getByText("A submitted document has a newer issued revision.")
    .waitFor();
  assert.equal(await btn(card(manager), "Accept package").isDisabled(), true);
  await btn(card(manager), "Request revision").click();
  await manager
    .getByLabel("Review finding")
    .fill("Replace the superseded access detail.");
  await btn(manager, "Save review decision").click();
  await card(manager)
    .getByText("Revise and resubmit · Package R1", { exact: true })
    .waitFor();
  await btn(field, "Refresh submittals").click();
  await btn(card(field), "Resubmit package").click();
  await submit(2);
  await btn(manager, "Refresh submittals").click();
  await btn(card(manager), "Accept package").click();
  await manager
    .getByLabel("Review finding")
    .fill("Revised detail and original sheet accepted.");
  await btn(manager, "Save review decision").click();
  await card(manager)
    .getByText("Accepted · Package R2", { exact: true })
    .waitFor();
  await field.reload();
  await btn(field, "Submittals").click();
  await card(field)
    .getByText("Accepted · Package R2", { exact: true })
    .waitFor();
  await card(field)
    .getByText("Package R1 · Revise and resubmit", { exact: true })
    .click();
  for (const [name, revision, count, seed] of [
    [drawing, 1, 1, 191],
    [drawing, 2, 1, 193],
    [sheet, 1, 2, 192],
  ]) {
    const links = card(field).getByRole("link", {
      name: name + " · R" + revision,
      exact: true,
    });
    assert.equal(await links.count(), count);
    const res = await field.request.get(
      new URL(await links.first().getAttribute("href"), origin).href,
    );
    assert.equal(res.status(), 200);
    assert.deepEqual(
      await res.body(),
      Buffer.from(imageFixture("png", seed), "base64"),
    );
  }
  const viewport = field.viewportSize();
  try {
    await field.setViewportSize({ width: 390, height: 844 });
    const bounds = await card(field).boundingBox();
    assert.ok(bounds && bounds.x >= 0 && bounds.x + bounds.width <= 391);
    const older = card(field).getByText("Package R1 · Revise and resubmit", {
      exact: true,
    });
    await older.focus();
    await older.press("Enter");
    assert.equal(
      await card(field)
        .getByRole("link", { name: drawing + " · R1", exact: true })
        .count(),
      0,
    );
    await older.press("Enter");
    await card(field)
      .getByRole("link", { name: drawing + " · R1", exact: true })
      .waitFor();
  } finally {
    if (viewport) await field.setViewportSize(viewport);
  }
  await card(field).screenshot({
    path: "docs/design/web-submittal-review.png",
  });
}
