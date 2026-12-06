import assert from "node:assert/strict";
import { imageFixture } from "./image.mjs";

export async function checkSnagWalkdown(manager, engineer) {
  const button = (p, name) => p.getByRole("button", { name, exact: true });
  const list = (p) => p.getByRole("article", { name: "SN-NORTH", exact: true });
  const item = (p) =>
    list(p).getByRole("region", { name: "Chipped pier edge", exact: true });
  await button(manager, "Snag lists").click();
  await button(manager, "Open walkdown").click();
  await manager.getByLabel("Walkdown reference").fill("SN-NORTH");
  await manager
    .getByLabel("Walkdown location", { exact: true })
    .selectOption({ label: "North pier" });
  await manager
    .getByLabel("Walkdown package", { exact: true })
    .selectOption({ label: "Substructure" });
  await manager.getByLabel("Walkdown date").fill("2026-11-21");
  await button(manager, "Save walkdown").click();
  await button(list(manager), "Add snag item").click();
  await list(manager)
    .getByLabel("Photographed defect", { exact: true })
    .selectOption({ label: "Chipped pier edge · 2026-11-20" });
  await list(manager)
    .getByLabel("Rectification instruction")
    .fill("Dress the pier edge and photograph the repair");
  await list(manager)
    .getByLabel("Rectification owner", { exact: true })
    .selectOption({ label: "Ravi Kumar" });
  await list(manager).getByLabel("Repair due date").fill("2099-02-01");
  await button(list(manager), "Save snag item").click();
  await item(manager)
    .getByRole("heading", { name: "Chipped pier edge · Open" })
    .waitFor();
  assert.equal(await button(list(manager), "Close walkdown").count(), 0);
  await button(engineer, "Snag lists").click();
  const photo = await item(engineer)
    .getByRole("link", { name: "Original snag photograph" })
    .getAttribute("href");
  const original = await engineer.request.get(
    new URL(photo, engineer.url()).href,
  );
  assert.equal(original.status(), 200);
  assert.deepEqual(
    await original.body(),
    Buffer.from(imageFixture("png", 126), "base64"),
  );
  async function submit(reason) {
    await button(item(engineer), "Submit repair").click();
    await item(engineer).getByLabel("Repair performed").fill(reason);
    await item(engineer)
      .getByLabel("Repair evidence revision", { exact: true })
      .selectOption({ label: "Pier edge repair record · R1" });
    await button(item(engineer), "Save repair record").click();
    await item(engineer)
      .getByRole("heading", {
        name: "Chipped pier edge · Awaiting verification",
      })
      .waitFor();
    assert.equal(await button(item(engineer), "Verify repair").count(), 0);
    await button(manager, "Refresh snag lists").click();
  }
  await submit("Repaired the exposed pier edge");
  await button(item(manager), "Return repair").click();
  await item(manager)
    .getByLabel("Inspection finding")
    .fill("Dress the remaining sharp corner");
  await button(item(manager), "Save repair record").click();
  await item(manager)
    .getByRole("heading", { name: "Chipped pier edge · Returned for repair" })
    .waitFor();
  await button(engineer, "Refresh snag lists").click();
  await submit("Finished corner checked against the repair record");
  await button(item(manager), "Verify repair").click();
  await item(manager)
    .getByLabel("Inspection finding")
    .fill("Pier edge finish inspected in place");
  await button(item(manager), "Save repair record").click();
  await button(list(manager), "Close walkdown").click();
  await list(manager)
    .getByLabel("Closure finding")
    .fill("Every listed pier snag was independently checked");
  await button(list(manager), "Confirm closure").click();
  await list(manager)
    .getByRole("heading", { name: "SN-NORTH · Closed" })
    .waitFor();
  await manager.reload();
  await button(manager, "Snag lists").click();
  await list(manager)
    .getByText("1 of 1 items verified", { exact: true })
    .waitFor();
  await item(manager).getByText("Repair history (5)", { exact: true }).click();
  await item(manager)
    .getByText("Dress the remaining sharp corner", { exact: true })
    .waitFor();
  assert.equal(
    await item(manager)
      .getByRole("link", {
        name: "Repair evidence · Pier edge repair record R1",
      })
      .count(),
    2,
  );
  await list(manager).screenshot({ path: "docs/design/web-snag-walkdown.png" });
}
