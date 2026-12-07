import assert from "node:assert/strict";
import { imageFixture } from "./image.mjs";

export async function checkCompletionBrowser(manager, field) {
  const btn = (p, name) => p.getByRole("button", { name, exact: true }),
    list = (p) =>
      p.getByRole("article", { name: "Checklist CL-GATE", exact: true }),
    item = (p) =>
      list(p).getByRole("region", {
        name: "Operating sheet received",
        exact: true,
      });
  await btn(manager, "Completion checks").click();
  await btn(manager, "New completion checklist").click();
  await manager.getByLabel("Checklist reference").fill("CL-GATE");
  await manager.getByLabel("Checklist title").fill("Pier gate closeout");
  await manager
    .getByLabel("Completion work package", { exact: true })
    .selectOption({ label: "Substructure" });
  await manager.getByLabel("Completion due date").fill("2027-04-15");
  await manager
    .getByLabel("Completion checks, one per line")
    .fill("Operating sheet received");
  await btn(manager, "Issue completion checklist").click();
  await list(manager).getByText("Open · 0 of 1 verified").waitFor();
  assert.ok(await btn(list(manager), "Close checklist").isDisabled());
  await btn(field, "Completion checks").click();
  assert.equal(await btn(field, "New completion checklist").count(), 0);
  async function submit(note) {
    await btn(item(field), "Attach evidence").click();
    await field
      .getByLabel("Completion evidence")
      .selectOption({ label: "Gate product sheet · R1" });
    await field.getByLabel("Record reason").fill(note);
    await btn(field, "Submit item evidence").click();
    await item(field)
      .getByText("Awaiting independent review", { exact: true })
      .waitFor();
  }
  await submit("Operating sheet for gate A");
  await btn(manager, "Refresh checklists").click();
  await btn(item(manager), "Return item").click();
  await manager
    .getByLabel("Record reason")
    .fill("Identify the installed gate serial.");
  await btn(manager, "Confirm item return").click();
  await item(manager).getByText("Returned", { exact: true }).waitFor();
  await btn(field, "Refresh checklists").click();
  await submit("Operating sheet for installed gate S-124");
  await btn(manager, "Refresh checklists").click();
  await btn(item(manager), "Verify item").click();
  await manager
    .getByLabel("Record reason")
    .fill("Checked S-124 against installed equipment.");
  await btn(manager, "Confirm item verification").click();
  await btn(list(manager), "Close checklist").click();
  await manager
    .getByLabel("Record reason")
    .fill("All required items independently verified.");
  await btn(manager, "Confirm checklist closure").click();
  await list(manager).getByText("Closed · 1 of 1 verified").waitFor();
  await field.reload();
  await btn(field, "Completion checks").click();
  await list(field).getByText("Closed · 1 of 1 verified").waitFor();
  await item(field).getByText("Item history (4)").click();
  await item(field)
    .getByText(/Identify the installed gate serial/)
    .waitFor();
  await item(field)
    .getByText(/Checked S-124/)
    .waitFor();
  const links = item(field).getByRole("link", {
    name: "Gate product sheet · R1",
  });
  assert.equal(await links.count(), 2);
  const file = await field.request.get(
    new URL(await links.first().getAttribute("href"), field.url()).href,
  );
  assert.equal(file.status(), 200);
  assert.deepEqual(
    await file.body(),
    Buffer.from(imageFixture("png", 192), "base64"),
  );
  await list(field).screenshot({
    path: "docs/design/web-completion-checklist.png",
  });
}
