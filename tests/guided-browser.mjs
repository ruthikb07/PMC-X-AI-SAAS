import { test } from "node:test";
import assert from "node:assert/strict";
import { chromium, webkit } from "playwright-core";
import { account, origin, post } from "./office-browser.mjs";
import { mkdir } from "node:fs/promises";

const byButton = (p, name) => p.getByRole("button", { name, exact: true });
async function shot(p, name) {
  if (!process.env.UX_SCREENSHOTS) return;
  await mkdir(process.env.UX_SCREENSHOTS, { recursive: true });
  await p.screenshot({
    path: process.env.UX_SCREENSHOTS + "/" + name + ".png",
  });
}
async function fixture(t, engine = "edge") {
  const b =
    engine === "edge"
      ? await chromium.launch({ channel: "msedge" })
      : await webkit.launch();
  t.after(() => b.close());
  const owner = await account(b, "Meera Shah"),
    field = await account(b, "Dev Rao");
  const send = (path, data) => post(owner.context, path, data);
  const company = await send("/v1/companies", { name: "Westbridge Projects" });
  const project = () =>
    send("/v1/companies/" + company.id + "/projects", {
      name: "Orchard Heights",
      reportingTimezone: "Asia/Kolkata",
    });
  const { id } = await project();
  const base = "/v1/projects/" + id;
  const invite = async (user, role) => {
    const { code } = await send(base + "/invitations", {
      email: user.email,
      role,
    });
    await post(user.context, "/v1/join", { code });
  };
  await invite(field, "engineer");
  const view = async () =>
    (await owner.context.request.get(origin + base)).json();
  const assignee = (await view()).members.find((m) => m.role === "engineer").id;
  const { id: location_id } = await send(base + "/dimensions/locations", {
    name: "Tower A",
  });
  const { id: package_id } = await send(base + "/dimensions/packages", {
    name: "Structure",
  });
  for (const [name, due] of [
    ["Podium concrete", "2025-01-02"],
    ["Staircase formwork", "2099-01-01"],
  ]) {
    await send(base + "/tasks", {
      name,
      due,
      planned: "80",
      unit: "m³",
      location_id,
      package_id,
      assignee,
    });
  }
  owner.page.setDefaultTimeout(11000);
  return {
    p: owner.page,
    send,
    field,
    invite,
    b,
    base,
    view,
    project,
    url: origin + "/projects/" + id + "/",
  };
}
test("A new user can ask about real work, check its source, retry a lost reply and switch projects", async (t) => {
  const { p, url, base, project } = await fixture(t);
  await p.goto(url + "overview");
  await p.getByText("Podium concrete", { exact: true }).first().waitFor();
  await shot(p, "overview");
  const button = byButton(p, "Ask AI");
  await button.click();
  const chat = p.getByRole("dialog", { name: "Project assistant" });
  const operations = [];
  await p.route("**" + base + "/intelligence/ask", async (r) => {
    operations.push(r.request().postDataJSON().operation);
    if (operations.length === 1) {
      const res = await r.fetch();
      assert.ok(res.ok());
      await r.abort();
    } else await r.continue();
  });
  await chat.getByLabel("Ask a question").fill("Podium concrete");
  await byButton(chat, "Ask").click();
  await byButton(chat, "Try again").click();
  await chat
    .getByText(/Approved 0.*Planned 80/)
    .first()
    .waitFor();
  assert.equal(operations.length, 2);
  assert.equal(operations[0], operations[1]);
  await shot(p, "assistant");
  await byButton(chat, "What is overdue?").click();
  await chat
    .getByText(/1 overdue task/)
    .first()
    .waitFor();
  await chat.getByLabel("Ask a question").fill("Approve my bill");
  await byButton(chat, "Ask").click();
  await chat
    .getByText(/cannot approve/)
    .first()
    .waitFor();
  assert.equal(operations.length, 2);
  await p.keyboard.press("Escape");
  await chat.waitFor({ state: "hidden" });
  assert.equal(
    await button.evaluate((el) => el === document.activeElement),
    true,
  );
  const other = await project();
  await p.goto(origin + "/projects/" + other.id + "/overview");
  await button.click();
  assert.equal(await chat.getByText(/Podium concrete/).count(), 0);
});
test("The shorter menu offers task directions and a keyboard-friendly way to find a section", async (t) => {
  const { p, url } = await fixture(t);
  await p.goto(url + "drawings");
  await p.getByRole("heading", { level: 1, name: "Drawings" }).waitFor();
  await p.getByRole("navigation", { name: "On this page" }).waitFor();
  await p.getByRole("heading", { name: "Find drawings" }).waitFor();
  await p.getByLabel("Go to section").first().waitFor();
  await shot(p, "drawings");
  await byButton(p, "Ask AI").click();
  const chat = p.getByRole("dialog");
  await byButton(chat, "How do I use this page?").click();
  await chat
    .getByText(/revision/i)
    .first()
    .waitFor();
  await byButton(chat, "Close assistant").click();
  await p.goto(url + "overview");
  await byButton(p, "1 overdue").click();
  await p
    .getByText("Staircase formwork", { exact: true })
    .waitFor({ state: "hidden" });
  await byButton(p, "Show all tasks").click();
  await p.getByText("Staircase formwork", { exact: true }).first().waitFor();
  await byButton(p, "Dark mode").click();
  await p.reload();
  await byButton(p, "Light mode").waitFor();
  await byButton(p, "Light mode").click();
});
test("Client gets a local guide and no AI or financial records", async (t) => {
  const { b, url, invite } = await fixture(t);
  const client = await account(b, "Owner representative");
  await invite(client, "client_viewer");
  const p = client.page;
  p.setDefaultTimeout(9500);
  let calls = 0;
  p.on("request", (r) => {
    if (r.url().includes("/intelligence/")) calls++;
  });
  await p.goto(url + "drawings");
  await byButton(p, "Get help").click();
  const dialog = p.getByRole("dialog");
  await byButton(dialog, "How do I use this page?").click();
  assert.equal(await byButton(p, "Ask AI").count(), 0);
  assert.equal(await dialog.getByRole("textbox").count(), 0);
  assert.equal(calls, 0);
});
test("Apple web app includes a local standalone manifest and touch icon", async (t) => {
  const { p } = await fixture(t);
  const res = await p.request.get(origin + "/manifest.webmanifest");
  assert.equal(res.status(), 200);
  const manifest = await res.json();
  assert.equal(manifest.display, "standalone");
  assert.equal(manifest.start_url, "/");
  for (const i of manifest.icons) {
    assert.equal((await p.request.get(origin + i.src)).status(), 200);
  }
  await p.goto(origin);
  assert.ok(await p.locator("link[rel=apple-touch-icon]").count());
});

test("WebKit phone, tablet and laptop can ask for evidence and recover the project after reload", async (t) => {
  const { p, url } = await fixture(t, "webkit");
  const errors = [];
  p.on("pageerror", (e) => errors.push(e.message));
  for (const [name, width, height] of [
    ["MacBook", 1440, 900],
    ["iPad", 820, 1180],
    ["iPhone", 390, 844],
    ["iPhoneSE", 375, 667],
  ]) {
    await p.setViewportSize({ width, height });
    await p.goto(url + "overview");
    await byButton(p, "Ask AI").click();
    const dialog = p.getByRole("dialog");
    await dialog.getByLabel("Ask a question").fill("Podium concrete");
    await byButton(dialog, "Ask").click();
    await dialog
      .getByText(/Approved 0.*Planned 80/)
      .first()
      .waitFor();
    await byButton(dialog, "When is it due?").click();
    await byButton(dialog, "What is its progress?").waitFor({ timeout: 30000 });
    const last = dialog.locator(".exchange").last();
    await last
      .getByText(/2025-01-02/)
      .first()
      .waitFor();
    await last
      .getByText(/Podium concrete/)
      .first()
      .waitFor();
    assert.equal(await byButton(last, "When is it due?").count(), 0);
    await byButton(dialog, "What is its progress?").click();
    await byButton(dialog, "When is it due?").waitFor({ timeout: 30000 });
    await last
      .getByText(/Approved 0.*Planned 80/)
      .first()
      .waitFor();
    await byButton(last, "How much is left?").click();
    await last
      .getByText(/80\.000 m³ remaining/)
      .first()
      .waitFor({ timeout: 30000 });
    await last
      .getByText(/Podium concrete/)
      .first()
      .waitFor();
    assert.equal(await byButton(last, "How much is left?").count(), 0);
    console.log(name, "cited task remainder opened from the follow-up button");
    await shot(p, name + "-assistant");
    assert.equal(
      await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth),
      true,
      name + " dialog",
    );
    await byButton(dialog, "Close assistant").click();
    await p.getByRole("button", { name: "Find work", exact: true }).click();
    await p
      .getByRole("searchbox", { name: "Search tasks and tools" })
      .fill("site diary");
    await p.getByRole("searchbox").press("Enter");
    await p
      .getByRole("heading", { name: "Issues & site log", level: 1 })
      .waitFor();
    await p.reload();
    await p
      .getByRole("heading", { name: "Issues & site log", level: 1 })
      .waitFor();
    await p.getByRole("navigation", { name: "On this page" }).waitFor();
    await p.getByRole("group", { name: "Choose a task" }).first().waitFor();
    await shot(p, name + "-diary");
    assert.equal(
      await p.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
      true,
      name,
    );
  }
  assert.deepEqual(errors, []);
});

test("The schedule leads to its calendar and guided supplier entry moves without submitting", async (t) => {
  const { p, url } = await fixture(t);
  await p.goto(url + "schedule");
  const first = p.getByRole("link", { name: "Set working days", exact: true });
  await first.click();
  await p.getByRole("heading", { level: 1, name: "Calendars" }).waitFor();
  await p.goto(url + "suppliers");
  await byButton(p, "Guide me").click();
  await p.locator("form input:focus").fill("SW-9");
  await byButton(p, "Next field").click();
  await p.locator("form input:focus").fill("Stone Works");
  await byButton(p, "Back").click();
  assert.equal(await p.locator("form input:focus").inputValue(), "SW-9");
  await byButton(p, "Exit guide").click();
  await byButton(p, "Hide menu").click();
  assert.equal(
    await p.getByRole("navigation", { name: "Workspace modules" }).isVisible(),
    false,
  );
  await byButton(p, "Show menu").click();
  await p.getByRole("navigation", { name: "Workspace modules" }).waitFor();
});
test("AI tools start with questions and keep the other tasks one tap away", async (t) => {
  const { p, url } = await fixture(t);
  await p.goto(url + "ai-intelligence");
  await byButton(p, "Review risks").click();
  await p.getByRole("heading", { name: "Risks and unusual costs" }).waitFor();
  assert.equal(
    await p.getByLabel("Question or search query").isVisible(),
    false,
  );
  await byButton(p, "Ask a question").click();
  await p.getByLabel("Question or search query").waitFor();
});

test("Guidance keeps separate tasks apart and compact mobile tabs keep the selected tool in view", async (t) => {
  const { p, url } = await fixture(t);
  await p.setViewportSize({ width: 390, height: 844 });
  await p.goto(url + "drawings");
  await p
    .getByRole("heading", { name: "Issue drawing", exact: true })
    .waitFor();
  await p.getByRole("button", { name: "Guide me", exact: true }).click();
  const pick = p.getByRole("group", { name: "Choose a form" });
  await pick
    .getByRole("button", { name: /Issue revision/ })
    .first()
    .click();
  await p.getByLabel("Drawing name", { exact: true }).first().waitFor();
  assert.equal(
    await p
      .getByLabel("Drawing name", { exact: true })
      .first()
      .evaluate((el) => el === document.activeElement),
    true,
  );
  await byButton(p, "Exit guide").click();
  await p.goto(url + "suppliers");
  await p.getByRole("heading", { level: 1, name: "Suppliers" }).waitFor();
  const menu = p.getByRole("navigation", { name: "Workspace modules" });
  const selected = menu.getByRole("button", { name: "Suppliers", exact: true });
  await selected.waitFor();
  const bar = await menu.boundingBox(),
    active = await selected.boundingBox();
  assert.ok(bar.height <= 60, "Phone quick menu occupies one row");
  assert.ok(active.x >= bar.x && active.x + active.width <= bar.x + bar.width);
});

test("Everyday questions lead to the right task without searching private records", async (t) => {
  const { p, url } = await fixture(t);
  let calls = 0;
  p.on("request", (r) => {
    if (r.url().includes("/intelligence/")) calls++;
  });
  await p.goto(url + "overview");
  await byButton(p, "Ask AI").click();
  const chat = p.getByRole("dialog");
  async function ask(text) {
    await chat.getByLabel("Ask a question").fill(text);
    await byButton(chat, "Ask").click();
  }
  await ask("How do I record a delivery?");
  await chat
    .getByText(/accepted and rejected items separately/)
    .waitFor({ timeout: 4500 });
  await chat.getByRole("link", { name: /Record a delivery/ }).waitFor();
  await ask("What is a BOQ?");
  await chat.getByText(/bill of quantities lists/i).waitFor();
  await shot(p, "directions");
  assert.equal(calls, 0);
  await chat
    .getByRole("link", { name: /Prepare the bill of quantities/ })
    .click();
  await p.waitForURL((u) => u.origin + u.pathname === url + "boq");
  await p
    .getByRole("heading", { level: 1, name: "Commercial", exact: true })
    .waitFor();
});
test("Adjacent controls have a gap and a phone user can see the first diary task without scrolling", async (t) => {
  const { p, url } = await fixture(t);
  await p.setViewportSize({ width: 375, height: 667 });
  await p.goto(url + "cost-codes");
  const refresh = await byButton(p, "Refresh cost codes").boundingBox();
  const create = await byButton(p, "Create cost code").boundingBox();
  assert.ok(
    create.x >= refresh.x + refresh.width + 6 ||
      create.y >= refresh.y + refresh.height + 6,
    "Separate taps to reload and create",
  );
  await p.goto(url + "issues-site-log");
  const first = await byButton(p, "Site diary").boundingBox();
  assert.ok(
    first.y + first.height <= 535,
    "Keep the primary task in the first 80% of a small screen",
  );
  await byButton(p, "Related work").click();
  await byButton(p, "Show linked records").click();
  await p
    .getByRole("heading", { name: "Unified project relationship graph" })
    .waitFor();
  await byButton(p, "Site diary").click();
  await p
    .getByRole("heading", { name: "Daily site work log", exact: true })
    .waitFor();
});

test("WebKit saves one diary per device size and a second user reads each audited entry", async (t) => {
  const { field, url, base, p: office, view } = await fixture(t, "webkit");
  const site = field.page;
  site.setDefaultTimeout(12000);
  const readBack = async () => {
    const response = await office.request.get(origin + base + "/execution");
    assert.equal(response.status(), 200);
    return (await response.json()).workLogs;
  };
  const errors = [];
  site.on("pageerror", (e) => errors.push(e.message));
  for (const [device, width, height, date] of [
    ["iPhoneSE", 375, 667, "2026-12-07"],
    ["iPhone", 390, 844, "2026-12-08"],
    ["iPad", 820, 1180, "2026-12-09"],
    ["MacBook", 1440, 900, "2026-12-10"],
  ]) {
    const summary = "Checked stair formwork on level " + date.slice(-2);
    await site.setViewportSize({ width, height });
    await site.goto(url + "issues-site-log");
    const input = (name) => site.getByLabel(name, { exact: true });
    const menu = (name) => site.getByRole("combobox", { name, exact: true });
    await input("Log date").fill(date);
    await menu("Shift").selectOption("night");
    await menu("Log location").selectOption({ label: "Tower A" });
    await menu("Log package").selectOption({ label: "Structure" });
    await input("Crew count").fill("4");
    await input("Equipment count").fill("0");
    await input("Weather condition").fill("Clear");
    await input("Work summary").fill(summary);
    await byButton(site, "Record work log").click();
    await site.getByText("Daily work log saved.", { exact: true }).waitFor();
    await site.reload();
    await site.getByText(summary, { exact: false }).waitFor();
    assert.ok(
      await site.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
      device,
    );
    const rows = (await readBack()).filter((r) => r.summary === summary);
    assert.equal(rows.length, 1, device);
    const [r] = rows;
    assert.deepEqual(
      [
        r.log_date,
        r.shift,
        r.location_name,
        r.package_name,
        r.crew_count,
        r.equipment_count,
        r.weather,
      ],
      [date, "night", "Tower A", "Structure", 4, 0, "Clear"],
      device,
    );
    await site.getByText(summary, { exact: false }).scrollIntoViewIfNeeded();
    await shot(site, device + "-saved");
    console.log(
      device,
      width,
      height,
      "saved, reopened and independently checked",
    );
  }
  assert.equal(
    (await view()).audit.filter((a) => a.action === "work_log.created").length,
    4,
  );
  assert.deepEqual(errors, []);
});

test("WebKit asks which concrete task is due, then follows the chosen task", async (t) => {
  const { p, send, url, base, view } = await fixture(t, "webkit");
  const project = await view();
  await send(base + "/tasks", {
    name: "Roof concrete",
    planned: "95",
    unit: "m³",
    due: "2028-06-30",
    location_id: project.locations[0].id,
    package_id: project.packages[0].id,
    assignee: project.members.find((m) => m.role === "engineer").id,
  });
  await p.setViewportSize({ width: 390, height: 844 });
  await p.goto(url + "overview");
  await byButton(p, "Ask AI").click();
  const chat = p.getByRole("dialog", { name: "Project assistant" });
  await chat.getByLabel("Ask a question").fill("When is concrete due?");
  await byButton(chat, "Ask").click();
  await byButton(chat, "When is Podium concrete due?").waitFor();
  assert.equal(await byButton(chat, "When is it due?").count(), 0);
  assert.equal(await chat.getByText(/2025-01-02|2028-06-30/).count(), 0);
  await shot(p, "clarify-task");
  await byButton(chat, "When is Roof concrete due?").click();
  const last = chat.locator(".exchange").last();
  await last
    .getByText(/2028-06-30/)
    .first()
    .waitFor({ timeout: 30000 });
  await byButton(last, "What is its progress?").click();
  await last
    .getByText(/Approved 0.*Planned 95/)
    .first()
    .waitFor({ timeout: 30000 });
  await byButton(last, "When is it due?").waitFor({ timeout: 30000 });
  await last
    .getByText(/Approved 0.*Planned 95/)
    .first()
    .waitFor();
  if (
    await last.getByText("Local AI · Check the source", { exact: true }).count()
  )
    assert.equal(await last.getByText(/Podium concrete/).count(), 0);
  await shot(p, "selected-task");
});

test("On small phones suggested questions leave space for the answer, with the final suggestion reachable", async (t) => {
  const { p, url } = await fixture(t, "webkit");
  await p.setViewportSize({ width: 375, height: 667 });
  await p.goto(url + "overview");
  await byButton(p, "Ask AI").click();
  const dialog = p.getByRole("dialog");
  await byButton(dialog, "My next steps").click();
  await dialog.locator(".response").waitFor();
  const height = await dialog
    .locator(".prompts")
    .evaluate((el) => el.clientHeight);
  assert.ok(
    height <= 62,
    "Suggested questions use " + height + "px vertically on a 667px screen",
  );
  await byButton(dialog, "Check site reports").click();
  await dialog.locator(".exchange").nth(1).locator(".response").waitFor();
  assert.equal(
    await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth),
    true,
  );
  await shot(p, "compact-prompts");
});
