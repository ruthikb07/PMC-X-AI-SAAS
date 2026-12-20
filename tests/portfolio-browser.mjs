import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { chromium } from "playwright-core";
import { origin, post, account } from "./office-browser.mjs";
import { imageFixture } from "./image.mjs";
const browser = await chromium.launch({ channel: "msedge", headless: true });
try {
  const owner = await account(browser, "Company director"),
    manager = await account(browser, "Area manager"),
    field = await account(browser, "Field engineer");
  const company = await post(owner.context, "/v1/companies", {
    name: "District works",
  });
  async function project(name) {
    return (
      await post(owner.context, "/v1/companies/" + company.id + "/projects", {
        name,
      })
    ).id;
  }
  const anchor = await project("Area office"),
    site = await project("Metro station"),
    hidden = await project("Restricted site");
  const path = (id) => "/v1/projects/" + id;
  async function grant(id, user, role) {
    const inv = await post(owner.context, path(id) + "/invitations", {
      email: user.email,
      role,
    });
    await post(user.context, "/v1/join", { code: inv.code });
  }
  for (const id of [anchor, site]) await grant(id, manager, "manager");
  await grant(hidden, manager, "engineer");
  await grant(site, field, "engineer");
  const who = async (user) =>
    (await (await user.context.request.get(origin + "/v1/workspace")).json())
      .user.id;
  const location = await post(
    owner.context,
    path(site) + "/dimensions/locations",
    { name: "Platform 2" },
  );
  const pkg = await post(owner.context, path(site) + "/dimensions/packages", {
    name: "Fit-out",
  });
  const task = await post(owner.context, path(site) + "/tasks", {
    name: "Install station sign",
    unit: "each",
    planned: "1",
    assignee: await who(field),
    location_id: location.id,
    package_id: pkg.id,
    due: "2020-01-01",
  });
  await post(field.context, path(site) + "/reports", {
    operation: randomUUID(),
    task_id: task.id,
    quantity: "1",
    notes: "Station sign installed",
    photo: imageFixture(),
    work_date: "2020-01-01",
  });
  await post(owner.context, path(site) + "/calendars", {
    code: "SITE",
    name: "Weekdays",
    timeZone: "Asia/Kolkata",
    workingDays: [1, 2, 3, 4, 5],
    exceptions: [],
    expectedRevision: 0,
    operation: randomUUID(),
    reason: "Site calendar",
  });
  const network = path(site) + "/activity-network";
  const saveDuration = (duration, expectedRevision) =>
    post(owner.context, network, {
      code: "SIGN",
      name: "Station sign",
      task: task.id,
      calendar: "SITE",
      calendarRevision: 1,
      earliestStart: "2027-03-12",
      duration,
      predecessors: [],
      expectedRevision,
      operation: randomUUID(),
      reason: "Installation duration",
    });
  await saveDuration(2, 0);
  await post(owner.context, network, {
    code: "CHECK",
    name: "Check sign location",
    task: null,
    calendar: "SITE",
    calendarRevision: 1,
    earliestStart: "2027-03-12",
    duration: 1,
    predecessors: ["SIGN"],
    dependencyLinks: [{ code: "SIGN", type: "SS", lag: 0 }],
    expectedRevision: 0,
    operation: randomUUID(),
    reason: "Check the location on the day installation starts",
  });
  const graph = await (
    await owner.context.request.get(origin + network)
  ).json();
  await post(owner.context, network + "/baselines", {
    name: "Station issue",
    reason: "Agreed site handover",
    networkHash: graph.networkHash,
    operation: randomUUID(),
  });
  await post(manager.context, network + "/baselines/reviews", {
    version: 1,
    decision: "approved",
    reason: "Dates reviewed",
    operation: randomUUID(),
  });
  const page = manager.page;
  const button = (scope, name) =>
    scope.getByRole("button", { name, exact: true });
  await page.goto(origin);
  await page.getByRole("button", { name: "All tools", exact: true }).click();
  await button(page, "Company portfolio").click();
  const row = (name) => page.getByRole("article", { name, exact: true });
  await button(row("Metro station"), "Overdue tasks · 1").waitFor();
  await button(row("Area office"), "Overdue tasks · 0").waitFor();
  assert.equal(await row("Restricted site").count(), 0);
  const station = row("Metro station");
  await button(station, "On baseline · Open schedule").waitFor();
  await button(
    row("Area office"),
    "Finish variance unavailable · Open schedule",
  ).waitFor();
  await saveDuration(1, 1);
  await button(page, "Refresh portfolio").click();
  await button(station, "3 calendar days earlier · Open schedule").waitFor();
  await saveDuration(4, 2);
  await button(page, "Refresh portfolio").click();
  await button(station, "2 calendar days later · Open schedule").waitFor();
  await page
    .locator("main")
    .screenshot({ path: "docs/design/web-portfolio-schedule.png" });
  await button(station, "2 calendar days later · Open schedule").click();
  await page.getByRole("heading", { name: "Schedule", exact: true }).waitFor();
  await page
    .getByRole("heading", { name: "Approved finish · 2027-03-15", exact: true })
    .waitFor();
  await button(page, "Company portfolio").click();
  await button(row("Metro station"), "Reports awaiting review · 1").click();
  await page.getByRole("heading", { name: "Reports", exact: true }).waitFor();
  assert.equal(
    await page
      .getByRole("combobox", { name: "Project", exact: true })
      .inputValue(),
    site,
  );
  await page
    .getByText("Station sign installed", { exact: false })
    .first()
    .waitFor();
  await page
    .getByRole("combobox", { name: "Project", exact: true })
    .selectOption(anchor);
  await button(page, "Company portfolio").click();
  await row("Metro station").waitFor();
  await page.setViewportSize({ width: 390, height: 840 });
  assert.ok(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  );
  await post(
    owner.context,
    path(site) + "/members/" + (await who(manager)) + "/revoke",
    {},
  );
  await button(page, "Refresh portfolio").click();
  await row("Metro station").waitFor({ state: "detached" });
  await row("Area office").waitFor();
  console.log(
    "PASS: portfolio isolation, office drill-down, earlier and later finishes, matched baseline, missing evidence and access revocation.",
  );
} finally {
  await browser.close();
}
