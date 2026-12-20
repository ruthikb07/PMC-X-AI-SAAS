import test from "node:test";
import assert from "node:assert/strict";
import { chromium } from "playwright-core";
import { account, origin, post } from "./office-browser.mjs";
import { imageFixture } from "./image.mjs";
import { mkdir } from "node:fs/promises";
const button = (p, name) => p.getByRole("button", { name, exact: true });
const label = (p, name) => p.getByLabel(name, { exact: true });
async function screenshot(p, name) {
  if (!process.env.PILOT_SCREENSHOTS) return;
  await mkdir(process.env.PILOT_SCREENSHOTS, { recursive: true });
  await p.screenshot({
    path: process.env.PILOT_SCREENSHOTS + "/" + name + ".png",
  });
}
async function start(t) {
  const b = await chromium.launch({ channel: "msedge" });
  t.after(() => b.close());
  const owner = await account(b, "Mira Joshi");
  const engineer = await account(b, "Aman Sharma");
  for (const user of [owner, engineer]) user.page.setDefaultTimeout(9000);
  return { owner, engineer };
}
async function project(t) {
  const { owner, engineer } = await start(t);
  const create = (url, data) => post(owner.context, url, data);
  const company = await create("/v1/companies", { name: "Oak Construction" });
  const { id } = await create("/v1/companies/" + company.id + "/projects", {
    name: "Lake View",
    reportingTimezone: "Asia/Kolkata",
  });
  const api = "/v1/projects/" + id;
  const { code } = await create(api + "/invitations", {
    email: engineer.email,
  });
  await post(engineer.context, "/v1/join", { code });
  const view = async () =>
    (await owner.context.request.get(origin + api)).json();
  const assignee = (await view()).members.find((x) => x.role === "engineer").id;
  const location_id = (
    await create(api + "/dimensions/locations", { name: "Tower B" })
  ).id;
  const package_id = (
    await create(api + "/dimensions/packages", { name: "Podium" })
  ).id;
  const task = await create(api + "/tasks", {
    name: "Cast slab",
    location_id,
    package_id,
    assignee,
    unit: "m³",
    planned: "120",
    due: "2027-12-01",
  });
  return {
    owner: owner.page,
    field: engineer.page,
    api,
    task,
    url: origin + "/projects/" + id + "/",
    view,
  };
}
test("guided setup recovers a lost response across reload and leads to the next task", async (t) => {
  const {
    owner: { page, context },
  } = await start(t);
  await page.goto(origin);
  await button(page, "Create company").waitFor();
  assert.equal(
    await page.getByRole("region", { name: "Getting started" }).count(),
    1,
  );
  await screenshot(page, "welcome");
  const attempts = [];
  for (const [route, field, name, action] of [
    ["**/v1/companies", "Company name", "Elm Builders", "Create company"],
    [
      "**/v1/companies/*/projects",
      "Project name",
      "Riverbank",
      "Create project",
    ],
  ]) {
    let lost = true;
    await page.route(route, async (r) => {
      if (r.request().method() !== "POST") return r.continue();
      attempts.push(r.request().postDataJSON().operation);
      if (lost) {
        lost = false;
        const response = await r.fetch();
        assert.equal(response.status(), 201);
        await r.abort();
        return;
      }
      await r.continue();
    });
    const fill = async () => {
      if (field === "Project name")
        await label(page, "Company").selectOption({ label: "Elm Builders" });
      await label(page, field).fill(name);
      await button(page, action).click();
    };
    await fill();
    await page.getByText(/We could not confirm the save/).waitFor();
    await page.reload();
    if (field === "Project name") {
      const manage = button(page, "Manage project");
      const checklist = page.getByRole("region", { name: "Project checklist" });
      await manage.or(checklist).first().waitFor();
      if (await manage.isVisible()) await manage.click();
    }
    await fill();
    if (field === "Company name")
      await button(page, "Create project").waitFor();
  }
  await page.getByRole("region", { name: "Project checklist" }).waitFor();
  await page.waitForFunction(() => location.pathname.includes("project-setup"));
  assert.equal(attempts.length, 4);
  assert.ok(attempts[0] && attempts[2]);
  assert.equal(attempts[0], attempts[1]);
  assert.equal(attempts[2], attempts[3]);
  const ws = await (await context.request.get(origin + "/v1/workspace")).json();
  assert.equal(ws.companies.length, 1);
  assert.equal(ws.projects.length, 1);
  await button(page, "Add a site location").click();
  assert.equal(
    await label(page, "Location name").evaluate(
      (e) => e === document.activeElement,
    ),
    true,
  );
  await label(page, "Location name").fill("Tower A");
  await button(page, "Add location").click();
  await page
    .getByText("Tower A", { exact: true })
    .first()
    .waitFor({ state: "attached" });
  await page.reload();
  await page
    .getByRole("region", { name: "Project checklist" })
    .getByText(/1 of 4/)
    .waitFor();
  await screenshot(page, "setup");
});
test("engineer submits a photo, corrects a returned report, manager approves in one inbox", async (t) => {
  const { field, owner, url, task, view, api } = await project(t);
  await field.setViewportSize({ width: 390, height: 844 });
  await field.goto(url + "overview");
  await field.getByRole("heading", { name: "Project overview" }).waitFor();
  await field.getByRole("region", { name: "Common tasks" }).waitFor();
  assert.equal(await button(field, "Report progress").count(), 1);
  await button(field, "Report progress").click();
  await button(field, "Record site conditions").waitFor();
  await label(field, "Assigned task").selectOption(task.id);
  const date = await label(field, "Work date").inputValue();
  assert.equal(
    date,
    (await (await field.request.get(origin + api + "/execution")).json())
      .projectDate,
  );
  async function submit(quantity) {
    await label(field, "Completed quantity").fill(quantity);
    await field
      .getByRole("textbox", { name: /Work notes/ })
      .fill("East end ready");
    await label(field, "Site photograph").setInputFiles({
      name: "site.jpg",
      mimeType: "image/jpeg",
      buffer: Buffer.from(imageFixture(), "base64"),
    });
    await screenshot(field, "capture");
    await button(field, "Submit progress report").click();
    await field.getByText("Report sent for review.", { exact: true }).waitFor();
  }
  await submit("4.375");
  await owner.goto(url + "overview");
  await button(owner, "Open approvals").click();
  const inbox = owner.getByRole("region", { name: "Site reports to review" });
  await inbox.getByText("Cast slab", { exact: true }).waitFor();
  await screenshot(owner, "approvals");
  await label(inbox, "Decision").selectOption("returned");
  await label(inbox, "Review note").fill("Recheck volume");
  await button(inbox, "Record decision").click();
  await inbox.getByText("No site reports waiting.").waitFor();
  await field.reload();
  await button(field, "Correct report").click();
  assert.equal(await label(field, "Completed quantity").inputValue(), "4.375");
  await submit("4.125");
  await owner.reload();
  await label(inbox, "Decision").selectOption("approved");
  await button(inbox, "Record decision").click();
  await inbox.getByText("No site reports waiting.").waitFor();
  const res = await view();
  assert.equal(res.tasks[0].approved, "4.125");
  assert.equal(res.reports.length, 2);
  await button(owner, "Ask AI").click();
  const chat = owner.getByRole("dialog", { name: "Project assistant" });
  await button(chat, "Draft weekly update").click();
  const draft = chat.getByLabel("Weekly update draft");
  await draft.waitFor();
  assert.match(await draft.inputValue(), /Approved.*Cast slab.*4.125/);
  assert.doesNotMatch(await draft.inputValue(), /4.375/);
  await draft.fill("Manager edits only");
  await button(chat, "My next steps").click();
  assert.equal(await draft.inputValue(), "Manager edits only");
  await owner.keyboard.press("Escape");
  assert.equal((await view()).reports.length, 2);
  const approved = res.reports.find((r) => r.status === "approved");
  assert.equal(
    approved.corrects,
    res.reports.find((r) => r.status === "superseded").id,
  );
  assert.equal(
    (
      await owner.request.get(
        origin + api + "/reports/" + approved.id + "/photo",
      )
    ).status(),
    200,
  );
  await field.reload();
  await button(field, "Record site conditions").click();
  await field.getByRole("heading", { name: "Issues & site log" }).waitFor();
});
test("six specialist screens offer focused tasks and preserve the BOQ draft", async (t) => {
  const { owner: p, url } = await project(t);
  for (const [slug, action] of [
    ["boq", "Import a file"],
    ["contractor-bills", "Bill history"],
    ["requisitions", "Request history"],
    ["purchase-orders", "Order history"],
    ["receiving", "Received goods"],
    ["stock", "Stock history"],
  ]) {
    await p.setViewportSize({ width: 390, height: 844 });
    await p.goto(url + slug);
    const steps = p.getByRole("group", { name: "Choose a task" });
    await p.locator("main h1").waitFor();
    await steps.waitFor();
    if (slug === "boq")
      await p.locator("main form input:not([type=file])").first().fill("T-01");
    await button(steps, action).click();
    assert.equal(
      await button(steps, action).getAttribute("aria-pressed"),
      "true",
    );
    await screenshot(p, slug);
    await button(steps, "Show everything").click();
    if (slug === "boq")
      assert.equal(
        await p
          .locator("main form input:not([type=file])")
          .first()
          .inputValue(),
        "T-01",
      );
    assert.equal(
      await p.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
      true,
      slug,
    );
  }
});

test("changing a reporter to manager cannot authorize their own work", async (t) => {
  const { owner, field, api, task, view } = await project(t);
  const result = await post(field.context(), api + "/reports", {
    operation: crypto.randomUUID(),
    task_id: task.id,
    quantity: "1",
    work_date: "2026-12-01",
    notes: "First lift",
    photo: imageFixture(),
  });
  const ws = await (await field.request.get(origin + "/v1/workspace")).json();
  const invite = await post(owner.context(), api + "/invitations", {
    role: "manager",
    email: ws.user.email,
  });
  await post(field.context(), "/v1/join", { code: invite.code });
  assert.equal(
    (await view()).members.find((x) => x.id === ws.user.id).role,
    "manager",
  );
  const res = await field.request.post(
    origin + api + "/reports/" + result.id + "/review",
    {
      headers: { Origin: origin },
      data: { decision: "approved", reason: "", version: 1 },
    },
  );
  assert.equal(res.status(), 403);
  assert.equal((await view()).reports[0].status, "submitted");
});

test("a new user can find collections by ordinary words and learn what to do", async (t) => {
  const { owner, url } = await project(t);
  await owner.goto(url + "overview");
  await owner.getByRole("button", { name: "Find work", exact: true }).click();
  await owner
    .getByRole("searchbox", { name: "Search tasks and tools" })
    .fill("money owed");
  await owner.getByRole("searchbox").press("Enter");
  await owner
    .getByRole("heading", { name: "Receivables", exact: true })
    .waitFor({ timeout: 5000 });
  await owner.getByText("How to use this page", { exact: true }).click();
  await owner.getByText(/money owed by customers/i).waitFor();
});

test("purchasing inbox shows a partial load, links to the right request and clears the decision after reload", async (t) => {
  const { owner, field, api, url } = await project(t);
  const material = await post(owner.context(), api + "/materials", {
    operation: crypto.randomUUID(),
    expectedRevision: 0,
    code: "BRK",
    name: "Facing brick",
    unit: "each",
    category: "Masonry",
    specification: "Red",
    active: true,
  });
  const pack = await post(owner.context(), api + "/dimensions/packages", {
    name: "Boundary",
  });
  const request = await post(field.context(), api + "/requisitions", {
    operation: crypto.randomUUID(),
    package: pack.id,
    requiredBy: "2099-05-12",
    purpose: "Boundary wall",
    lines: [{ material: material.id, revision: 1, quantity: "10" }],
  });
  const inbox = url + "workflow-inbox";
  const region = owner.getByRole("region", { name: "Purchasing and billing" });
  await owner.route("**/purchase-orders", (r) => r.abort(), { times: 1 });
  await owner.goto(inbox);
  await region.getByText(/Could not check Purchase orders/).waitFor();
  const link = region.getByRole("link", { name: /Material request MR-/ });
  await link.waitFor();
  await button(owner, "Refresh inbox").click();
  await region.getByRole("alert").waitFor({ state: "hidden" });
  await link.click();
  const target = owner.locator("#request-" + request.id);
  await target
    .getByText(/Boundary wall/)
    .first()
    .waitFor();
  assert.equal(new URL(owner.url()).hash, "#request-" + request.id);
  await label(target, "Requisition decision").selectOption("approved");
  await target.locator('input[name="reason"]').fill("Quantities checked");
  await button(target, "Record requisition decision").click();
  await owner
    .getByText("Requisition decision saved.", { exact: true })
    .waitFor();
  await owner.goto(inbox);
  await region.getByText(/No other requests waiting/).waitFor();
  assert.equal(await link.count(), 0);
});
