import assert from "node:assert/strict";
export async function checkCorrectiveAction(manager, owner) {
  const button = (p, name) => p.getByRole("button", { name, exact: true });
  const plan = (p) =>
    p.getByRole("article", { name: "CA-LOT-01", exact: true });
  await button(manager, "Corrective actions").click();
  await button(manager, "Plan corrective action").click();
  const source = manager.getByLabel("Source case", { exact: true });
  const id = await source
    .getByRole("option", { name: /NCR-LT-42/ })
    .getAttribute("value");
  await source.selectOption(id);
  await manager.getByLabel("Action reference").fill("CA-LOT-01");
  await manager
    .getByLabel("Underlying cause")
    .fill("Storage bay had no quarantine marker");
  await manager
    .getByLabel("Corrective work")
    .fill("Mark the bay and train receiving staff");
  await manager
    .getByLabel("Effectiveness criterion")
    .fill("Next two deliveries segregated at receipt");
  await manager
    .getByLabel("Action owner", { exact: true })
    .selectOption({ label: "Ravi Kumar" });
  await manager.getByLabel("Action due date").fill("2099-02-28");
  await button(manager, "Save action plan").click();
  await plan(manager)
    .getByRole("heading", { name: "CA-LOT-01 · Planned" })
    .waitFor();
  await button(owner, "Corrective actions").click();
  async function implement(reason) {
    const p = plan(owner);
    await button(p, "Record implementation").click();
    await p.getByLabel("Work performed").fill(reason);
    await p
      .getByLabel("Evidence revision", { exact: true })
      .selectOption({ label: "Isolated batch disposition · R1" });
    await button(p, "Save action decision").click();
    await p
      .getByRole("heading", {
        name: "CA-LOT-01 · Awaiting effectiveness review",
      })
      .waitFor();
    assert.equal(await button(p, "Verify effectiveness").count(), 0);
  }
  await implement("Quarantine bay marked and crew briefed");
  await button(manager, "Refresh actions").click();
  await button(plan(manager), "Return for rework").click();
  await plan(manager)
    .getByLabel("Reason for rework")
    .fill("Attach the second delivery check");
  await button(plan(manager), "Save action decision").click();
  await plan(manager)
    .getByRole("heading", { name: "CA-LOT-01 · Returned for rework" })
    .waitFor();
  await button(owner, "Refresh actions").click();
  await implement("Both delivery checks are now recorded");
  await button(manager, "Refresh actions").click();
  await button(plan(manager), "Verify effectiveness").click();
  await plan(manager)
    .getByLabel("Effectiveness finding")
    .fill("Both delivery checks meet the segregation criterion");
  await plan(manager)
    .getByLabel("Evidence revision", { exact: true })
    .selectOption({ label: "Isolated batch disposition · R1" });
  await button(plan(manager), "Save action decision").click();
  await plan(manager)
    .getByRole("heading", { name: "CA-LOT-01 · Verified effective" })
    .waitFor();
  await manager.reload();
  await button(manager, "Corrective actions").click();
  const result = plan(manager);
  await result.getByText("Action history (5)", { exact: true }).click();
  await result
    .getByText("Attach the second delivery check", { exact: true })
    .waitFor();
  await result
    .getByText("Both delivery checks meet the segregation criterion", {
      exact: true,
    })
    .waitFor();
  assert.equal(
    await result
      .getByRole("link", { name: "Evidence · Isolated batch disposition R1" })
      .count(),
    3,
  );
  await result.screenshot({ path: "docs/design/web-corrective-action.png" });
}
