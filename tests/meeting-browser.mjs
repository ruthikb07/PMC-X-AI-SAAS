import assert from "node:assert/strict";
export async function checkMeeting(manager, field) {
  const btn = (p, name) => p.getByRole("button", { name, exact: true }),
    card = (p) =>
      p.getByRole("article", { name: "Meeting MT-GATE", exact: true }),
    action = (p) =>
      card(p).getByRole("region", { name: "Action 1", exact: true });
  const title = "South gate coordination",
    note = "Keep the delivery opening clear.",
    description = "Mark the pedestrian crossing";
  await btn(manager, "Meetings").click();
  await btn(manager, "New meeting minutes").click();
  await manager.getByLabel("Meeting reference").fill("MT-GATE");
  await manager.getByLabel("Meeting title").fill(title);
  await manager.getByLabel("Meeting date").fill("2027-04-15");
  for (const name of ["Asha Shah", "Ravi Kumar"])
    await manager.getByRole("checkbox", { name, exact: true }).check();
  await manager
    .getByLabel("Discussion minutes")
    .fill("Walked the shared access with the field engineer.");
  await manager
    .getByLabel("Decisions (one per line)", { exact: true })
    .fill(note + "\nStagger deliveries by trade.");
  await btn(manager, "Add action").click();
  await manager.getByLabel("Action description").fill(description);
  await manager
    .getByLabel("Action owner", { exact: true })
    .selectOption({ label: "Ravi Kumar" });
  await manager.getByLabel("Action due date").fill("2027-04-16");
  await btn(manager, "Issue minutes").click();
  await card(manager).getByText(note, { exact: true }).waitFor();
  await btn(field, "Meetings").click();
  await action(field)
    .getByText("Open · Ravi Kumar · Due 2027-04-16", { exact: true })
    .waitFor();
  async function follow(page, kind, text) {
    await btn(action(page), kind).click();
    await page.getByLabel("Follow-up note").fill(text);
    await btn(page, "Save follow-up").click();
    await page.getByText("Action history updated.", { exact: true }).waitFor();
  }
  await follow(field, "Record progress", "Route surveyed with the yard team.");
  await follow(field, "Complete action", "Crossing marked at the first gate.");
  await btn(manager, "Refresh meetings").click();
  await follow(
    manager,
    "Reopen action",
    "Gate alignment changed after the site walk.",
  );
  await btn(action(manager), "Change assignment").click();
  await manager
    .getByLabel("Assigned owner", { exact: true })
    .selectOption({ label: "Asha Shah" });
  await manager.getByLabel("Revised due date").fill("2027-04-19");
  await manager
    .getByLabel("Follow-up note")
    .fill("Office will coordinate the revised markings.");
  await btn(manager, "Save follow-up").click();
  await action(manager)
    .getByText("Open · Asha Shah · Due 2027-04-19", { exact: true })
    .waitFor();
  await follow(
    manager,
    "Complete action",
    "Revised crossing and access route confirmed.",
  );
  await field.reload();
  await btn(field, "Meetings").click();
  await action(field)
    .getByText("Completed · Asha Shah · Due 2027-04-19", { exact: true })
    .waitFor();
  const summary = action(field).getByText(
    "Issued assignment and follow-up history",
    { exact: true },
  );
  await summary.focus();
  await summary.press("Enter");
  for (const text of [
    "Issued to Ravi Kumar · Due 2027-04-16",
    "Route surveyed with the yard team.",
    "Crossing marked at the first gate.",
    "Gate alignment changed after the site walk.",
    "Office will coordinate the revised markings.",
    "Revised crossing and access route confirmed.",
  ])
    await action(field).getByText(text, { exact: true }).waitFor();
  await card(field)
    .getByText("Attendees · Asha Shah, Ravi Kumar", { exact: true })
    .waitFor();
  assert.equal(await btn(action(field), "Complete action").count(), 0);
  const viewport = field.viewportSize();
  try {
    await field.setViewportSize({ width: 390, height: 844 });
    const bounds = await card(field).boundingBox();
    assert.ok(bounds && bounds.x >= 0 && bounds.x + bounds.width <= 391);
  } finally {
    if (viewport) await field.setViewportSize(viewport);
  }
  await card(field).screenshot({ path: "docs/design/web-meeting-minutes.png" });
}
