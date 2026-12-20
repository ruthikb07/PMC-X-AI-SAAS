import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import test from "node:test";
import { chromium } from "playwright-core";
import { imageFixture } from "./image.mjs";

const origin = process.env.WEB_TEST_ORIGIN ?? "http://127.0.0.1:3210";
assert.ok(["127.0.0.1", "localhost"].includes(new URL(origin).hostname));

let nextTestIp = 1;
function newUserContext(browser) {
  return browser.newContext({
    baseURL: origin,
    extraHTTPHeaders: { "x-gcp-connecting-ip": "192.0.2." + nextTestIp++ },
  });
}

async function workspace(t) {
  const browser = await chromium.launch({
    channel: process.env.BROWSER_CHANNEL ?? "msedge",
  });
  t.after(() => browser.close());
  const context = await newUserContext(browser);
  async function post(path, data) {
    const response = await context.request.post(path, {
      headers: { Origin: origin },
      data,
    });
    assert.ok(response.ok(), path + " returned " + response.status());
    return response.json();
  }
  await post("/api/auth/sign-up/email", {
    name: "Workspace navigation reviewer",
    email: randomUUID() + "@example.test",
    password: randomBytes(24).toString("hex"),
  });
  const company = await post("/v1/companies", { name: "QA navigation" });
  const existing = await post("/v1/companies/" + company.id + "/projects", {
    name: "Existing project",
  });
  const page = await context.newPage();
  return { existing, company, page, post };
}

const moduleButton = (page, name) =>
  page
    .getByRole("navigation", { name: "Workspace modules" })
    .getByRole("button", { name, exact: true });

test("simple home starts with a small menu and a searchable full directory", async (t) => {
  const { existing, page } = await workspace(t);
  await page.goto(`/projects/${existing.id}/overview`);
  await page.getByRole("region", { name: "Common tasks" }).waitFor();
  const menu = page.getByRole("navigation", { name: "Workspace modules" });
  assert.ok(
    (await menu.getByRole("button").count()) <= 5,
    "Limit the default menu",
  );
  await page.getByRole("button", { name: "All tools", exact: true }).click();
  assert.equal(await menu.getByRole("button").count(), 72);
  await moduleButton(page, "Reconciliation").click();
  await expectRoute(page, existing.id, "reconciliation", "Reconciliation");
  await page.getByRole("button", { name: "Simple menu" }).click();
  await page.setViewportSize({ width: 390, height: 844 });
  const launch = page.getByRole("button", { name: "Find work", exact: true });
  await launch.click();
  const search = page.getByRole("searchbox", {
    name: "Search tasks and tools",
  });
  await search.fill("site diary");
  await search.press("Enter");
  await expectRoute(page, existing.id, "issues-site-log", "Issues & site log");
  await launch.click();
  await search.fill("nonsense");
  await page
    .getByRole("status")
    .filter({ hasText: /No matching tasks/ })
    .waitFor();
  await search.press("Escape");
  if (!(await search.isVisible())) await launch.click();
  assert.equal(await search.inputValue(), "");
  await page.getByRole("button", { name: "Close search" }).click();
  await moduleButton(page, "Overview").click();
  await expectRoute(page, existing.id, "overview", "Overview");
  assert.equal(
    await page.evaluate(
      () => document.documentElement.scrollWidth > innerWidth,
    ),
    false,
  );
});

test("project invites include specialists and a client sees only authorized work", async (t) => {
  const { page, existing } = await workspace(t);
  const base = "/v1/projects/" + existing.id;
  await page.goto(`/projects/${existing.id}/project-setup`);
  const roles = page.getByLabel("Project role", { exact: true });
  await roles.waitFor();
  assert.deepEqual(
    (
      await roles
        .locator("option")
        .evaluateAll((nodes) => nodes.map((n) => n.value))
    ).sort(),
    [
      "client_viewer",
      "commercial_manager",
      "engineer",
      "manager",
      "planner",
      "procurement_store",
      "qa_hse",
    ],
  );
  const client = await newUserContext(page.context().browser());
  const email = randomUUID() + "@example.test";
  await page.getByLabel("Invitee email").fill(email);
  await roles.selectOption("client_viewer");
  await page.getByRole("button", { name: "Create invitation" }).click();
  const code = await page.locator("code").innerText();
  const post = (path, data) =>
    client.request.post(path, { headers: { Origin: origin }, data });
  assert.ok(
    (
      await post("/api/auth/sign-up/email", {
        name: "Site client",
        email,
        password: randomBytes(24).toString("hex"),
      })
    ).ok(),
  );
  assert.ok((await post("/v1/join", { code })).ok());
  const view = await client.newPage();
  await view.goto(`/projects/${existing.id}/overview`);
  await view.getByRole("button", { name: "Find a drawing" }).waitFor();
  assert.doesNotMatch(
    await view.locator("main").innerText(),
    /Awaiting review|All caught up|Overdue tasks|Open site reports/,
  );
  await view.getByRole("button", { name: "Find work", exact: true }).click();
  await view
    .getByRole("searchbox", { name: "Search tasks and tools" })
    .fill("invoices");
  await view
    .getByRole("status")
    .filter({ hasText: /No matching tasks/ })
    .waitFor();
  assert.equal(
    await view.getByRole("button", { name: /invoices|receivables/i }).count(),
    0,
  );
  assert.equal(
    await view.getByRole("button", { name: "Ask AI about this" }).count(),
    0,
  );
  await view.getByRole("button", { name: "Close search" }).click();
  assert.equal((await client.request.get(base + "/execution")).status(), 403);
  await page.reload();
  await page
    .getByText("Site client · Client viewer", { exact: true })
    .waitFor();
});

test("daily log records the chosen site, shift, counts and project day through reload", async (t) => {
  const { page, company, post } = await workspace(t);
  const { id } = await post("/v1/companies/" + company.id + "/projects", {
    name: "Night shift",
    reportingTimezone: "Asia/Kolkata",
  });
  const base = "/v1/projects/" + id;
  for (const [kind, name] of [
    ["locations", "A"],
    ["locations", "B"],
    ["packages", "Concrete"],
    ["packages", "Steel"],
  ])
    await post(base + "/dimensions/" + kind, { name });
  await page.goto(`/projects/${id}/issues-site-log`);
  const field = (name) =>
    ["Shift", "Log location", "Log package"].includes(name)
      ? page.getByRole("combobox", { name, exact: true })
      : page.getByLabel(name, { exact: true });
  await field("Work summary").waitFor();
  assert.equal(await field("Crew count").inputValue(), "");
  assert.equal(await field("Equipment count").inputValue(), "");
  assert.equal(await field("Weather condition").inputValue(), "");
  assert.equal(await field("Log location").inputValue(), "");
  assert.equal(await field("Log package").inputValue(), "");
  const state = async () =>
    (await page.request.get(base + "/execution")).json();
  const today = new Intl.DateTimeFormat("sv-SE", {
    timeZone: "Asia/Kolkata",
  }).format(new Date());
  assert.equal((await state()).projectDate, today);
  assert.equal(await field("Log date").inputValue(), today);
  await field("Log date").fill("2026-12-11");
  await field("Shift").selectOption("night");
  await field("Log location").selectOption({ label: "B" });
  await field("Log package").selectOption({ label: "Steel" });
  await field("Crew count").fill("2");
  await field("Equipment count").fill("0");
  await field("Weather condition").fill("Rain");
  await field("Work summary").fill("Installed stair rails");
  const save = page.getByRole("button", { name: "Record work log" });
  await save.click();
  await page.getByText("Daily work log saved.").waitFor();
  await page.reload();
  await page.getByText("Installed stair rails", { exact: false }).waitFor();
  const [entry] = (await state()).workLogs;
  assert.deepEqual(
    [
      entry.log_date,
      entry.shift,
      entry.location_name,
      entry.package_name,
      entry.weather,
      entry.crew_count,
      entry.equipment_count,
    ],
    ["2026-12-11", "night", "B", "Steel", "Rain", 2, 0],
  );
  const data = await (await page.request.get(base)).json();
  assert.equal(
    data.audit.filter((a) => a.action === "work_log.created").length,
    1,
  );
});

test("exact-cent approval boundary selects the correct independent reviewers", async (t) => {
  const { page, existing, post } = await workspace(t);
  const base = "/v1/projects/" + existing.id;
  const context = page.context();
  const owner = (await (await context.request.get("/v1/workspace")).json())
    .user;
  async function addManager(name) {
    const member = await newUserContext(context.browser());
    const email = randomUUID() + "@example.test";
    const create = async (path, data) => {
      const result = await member.request.post(path, {
        headers: { Origin: origin },
        data,
      });
      assert.ok(result.ok(), path + " " + result.status());
      return result.json();
    };
    const { user } = await create("/api/auth/sign-up/email", {
      name,
      email,
      password: randomBytes(24).toString("hex"),
    });
    const { code } = await post(base + "/invitations", {
      email,
      role: "manager",
    });
    await create("/v1/join", { code });
    return { member, create, user };
  }
  const preparer = await addManager("Preparer"),
    first = await addManager("First reviewer");
  const policy = await post(base + "/document-approvals/policies", {
    operation: randomUUID(),
    audience: "project",
    expectedRevision: 0,
    workflowName: "Precise signoff",
    steps: [
      { stepLabel: "First check", reviewerId: first.user.id },
      {
        stepLabel: "Owner signoff",
        reviewerId: owner.id,
        requiredRole: "owner",
        conditionType: "min_amount",
        conditionCurrency: "INR",
        conditionAmount: "1000000000000000.01",
      },
    ],
    reason: "Review authority boundary",
  });
  for (const [amount, count] of [
    ["1000000000000000.00", 1],
    ["1000000000000000.01", 2],
    ["1000000000000000.02", 2],
  ]) {
    const candidate = await preparer.create(base + "/document-approvals", {
      operation: randomUUID(),
      name: "SUB-" + count + amount.slice(-1),
      audience: "project",
      classification: "drawing",
      amount,
      currency: "INR",
      expectedRevision: 0,
      expectedAttempt: 0,
      chain: policy.id,
      note: "Verify exact threshold",
      image: imageFixture("png", 211),
    });
    const detail = await first.member.request.get(
      base + "/document-approvals/" + candidate.id + "/detail",
    );
    assert.ok(detail.ok());
    assert.equal((await detail.json()).steps.length, count, amount);
  }
});

test("workspace hubs and module search open authorized project routes", async (t) => {
  const { existing, page } = await workspace(t);
  await page.goto("/");
  await moduleButton(page, "Overview").waitFor();
  const hubs = page.getByRole("navigation", { name: "Workspace hubs" });
  await hubs.getByRole("link", { name: "Planning", exact: true }).click();
  await expectRoute(page, existing.id, "schedule", "Schedule");
  await page.getByRole("button", { name: "Find work", exact: true }).click();
  const finder = page.getByRole("dialog", { name: "What do you want to do?" });
  await finder.getByRole("searchbox").fill("drawing");
  await finder.getByRole("button", { name: /Find the right plan/ }).click();
  await expectRoute(page, existing.id, "drawings", "Drawings");
  await page.reload();
  await expectRoute(page, existing.id, "drawings", "Drawings");
});

test("project overview links to common work and finds drawings by site terminology", async (t) => {
  const { existing, page } = await workspace(t);
  await page.goto(`/projects/${existing.id}/overview`);
  await page.setViewportSize({ width: 390, height: 844 });
  const actions = page.getByRole("region", { name: "Common tasks" });
  await actions.getByRole("button", { name: "Open site reports" }).click();
  await expectRoute(page, existing.id, "reports", "Reports");
  await page.getByRole("button", { name: "Find work", exact: true }).click();
  const finder = page.getByRole("dialog", { name: "What do you want to do?" });
  await finder.getByRole("searchbox").fill("latest plans");
  await finder.getByRole("button", { name: /Find the right plan/ }).click();
  await expectRoute(page, existing.id, "drawings", "Drawings");
});

async function expectRoute(page, id, slug, label) {
  await page
    .getByRole("heading", {
      level: 1,
      name: label === "Overview" ? "Project overview" : label,
      exact: true,
    })
    .waitFor();
  assert.equal(
    await moduleButton(page, label).getAttribute("aria-current"),
    "page",
  );
  assert.equal(
    await page.getByLabel("Project", { exact: true }).inputValue(),
    id,
  );
  assert.equal(new URL(page.url()).pathname, `/projects/${id}/${slug}`);
}

test("App Router sidebar opens a real module path", async (t) => {
  const { existing, page } = await workspace(t);
  await page.goto("/");
  await moduleButton(page, "Reports").click();
  await page.getByRole("heading", { name: "Field reports" }).waitFor();
  await expectRoute(page, existing.id, "reports", "Reports");
});

test("App Router direct BOQ link survives reload", async (t) => {
  const { existing, page } = await workspace(t);
  const response = await page.goto(`/projects/${existing.id}/boq`);
  assert.equal(response.status(), 200);
  for (const reload of [false, true]) {
    if (reload) await page.reload();
    await expectRoute(page, existing.id, "boq", "Commercial");
    await page.getByRole("button", { name: "Save BOQ revision" }).waitFor();
  }
});

test("App Router Back and Forward restore project and module", async (t) => {
  const { existing, company, page, post } = await workspace(t);
  const other = await post("/v1/companies/" + company.id + "/projects", {
    name: "Second project",
  });
  await page.goto("/?project=" + existing.id + "&tab=Overview");
  await moduleButton(page, "Reports").click();
  await page.getByRole("heading", { name: "Field reports" }).waitFor();
  await page.getByLabel("Project", { exact: true }).selectOption(other.id);
  await page
    .getByText("Second project", { exact: true })
    .and(page.locator(".kicker"))
    .waitFor();
  await page.goBack();
  await expectRoute(page, existing.id, "reports", "Reports");
  await page.goBack();
  await expectRoute(page, existing.id, "overview", "Overview");
  await page.goForward();
  await expectRoute(page, existing.id, "reports", "Reports");
  await page.goForward();
  await expectRoute(page, other.id, "reports", "Reports");
});

test("App Router resolves legacy project and tab links", async (t) => {
  const { existing, page } = await workspace(t);
  await page.goto("/?project=" + existing.id + "&tab=Project+setup");
  await page.getByLabel("Invitee email").waitFor();
  await expectRoute(page, existing.id, "project-setup", "Project setup");
});

test("App Router navigation and active module fit 390x844", async (t) => {
  const { existing, page } = await workspace(t);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await page.getByRole("button", { name: "All tools", exact: true }).click();
  await moduleButton(page, "Commercial").click();
  await page.getByRole("button", { name: "Save BOQ revision" }).waitFor();
  const widths = await page.evaluate(() => ({
    document: document.documentElement.scrollWidth,
    viewport: document.documentElement.clientWidth,
  }));
  assert.ok(widths.document <= widths.viewport, JSON.stringify(widths));
  await expectRoute(page, existing.id, "boq", "Commercial");
  await page.setViewportSize({ width: 1440, height: 920 });
  await page.getByRole("button", { name: "Simple menu", exact: true }).click();
  await page.getByRole("link", { name: "Control Tower", exact: true }).click();
  await expectRoute(page, existing.id, "control-tower", "Control tower");
  await page.reload();
  await moduleButton(page, "Control tower").waitFor();
  await page.setViewportSize({ width: 390, height: 844 });
  const strip = await page
    .getByRole("navigation", { name: "Workspace modules" })
    .boundingBox();
  const selected = await moduleButton(page, "Control tower").boundingBox();
  assert.ok(
    selected.x >= strip.x &&
      selected.x + selected.width <= strip.x + strip.width,
    "The entire selected module must be visible",
  );
});

test("a late workspace refresh preserves the manager's newer project and tab selection", async (t) => {
  const { existing, company, page } = await workspace(t);
  await page.goto("/?project=" + existing.id + "&tab=Project+setup");
  const name = "New project from setup";
  await page.getByLabel("Company", { exact: true }).selectOption(company.id);
  await page.getByLabel("Project name", { exact: true }).fill(name);
  await page.getByRole("button", { name: "All tools", exact: true }).click();
  const resume = Promise.withResolvers();
  await page.route("**/v1/workspace", async (route) => {
    const response = await route.fetch();
    await resume.promise;
    await route.fulfill({ response });
  });
  try {
    await Promise.all([
      page.waitForRequest((r) => new URL(r.url()).pathname === "/v1/workspace"),
      page.getByRole("button", { name: "Create project", exact: true }).click(),
    ]);
    await page
      .getByRole("button", { name: "Project Time Machine", exact: true })
      .click();
    const history = page.getByRole("heading", {
      name: "Recorded project history",
      exact: true,
    });
    await history.waitFor();
    resume.resolve();
    const projects = page.getByRole("combobox", {
      name: "Project",
      exact: true,
    });
    await projects
      .getByRole("option", { name, exact: true })
      .waitFor({ state: "attached" });
    assert.equal(
      await projects.inputValue(),
      existing.id,
      "The refresh redirected to a different project",
    );
    assert.equal(
      new URL(page.url()).searchParams.get("tab"),
      "Project Time Machine",
    );
    assert.ok(
      await history.isVisible(),
      "The open report history must survive the refresh",
    );
  } finally {
    resume.resolve();
  }
});

test("calendar refresh preserves draft fields and the revision the manager edited", async (t) => {
  const { existing, page, post } = await workspace(t);
  const path = "/v1/projects/" + existing.id + "/calendars";
  await page.goto("/?project=" + existing.id + "&tab=Calendars");
  await page.getByText("Manage calendars", { exact: true }).click();
  const label = (name) => page.getByLabel(name, { exact: true });
  const button = (name) => page.getByRole("button", { name, exact: true });
  const refresh = async () => {
    await Promise.all([
      page.waitForResponse((r) => new URL(r.url()).pathname === path && r.ok()),
      button("Refresh calendars").click(),
    ]);
    await page.waitForFunction(
      () => !document.querySelector('input[name="code"]')?.matches(":disabled"),
    );
  };
  await label("Calendar code").fill("SITE");
  await label("Calendar name").fill("Day shift");
  await label("Project time zone").fill("America/New_York");
  await button("Add calendar exception").click();
  await label("Exception date 1").fill("2027-03-14");
  await label("Day type 1").selectOption("work");
  await label("Exception reason 1").fill("Sunday access");
  await label("Calendar change reason").fill("Publish day shift");
  await refresh();
  assert.equal(await label("Calendar code").inputValue(), "SITE");
  assert.equal(await label("Exception date 1").inputValue(), "2027-03-14");
  await button("Publish calendar revision").click();
  await page
    .getByText("Calendar revision SITE/1 published.", { exact: true })
    .waitFor();
  await label("Calendar to edit").selectOption("SITE");
  await label("Calendar name").fill("Manager's pending amendment");
  await label("Calendar change reason").fill("Extend site access");
  await post(path, {
    operation: randomUUID(),
    code: "SITE",
    name: "Night shift",
    expectedRevision: 1,
    timeZone: "America/New_York",
    workingDays: [1, 2, 3],
    exceptions: [],
    reason: "Another session revised the calendar",
  });
  await refresh();
  assert.equal(
    await label("Calendar name").inputValue(),
    "Manager's pending amendment",
  );
  const [conflict] = await Promise.all([
    page.waitForResponse(
      (r) =>
        new URL(r.url()).pathname === path && r.request().method() === "POST",
    ),
    button("Publish calendar revision").click(),
  ]);
  assert.equal(conflict.status(), 409);
  await button("Load revision 2 into editor").click();
  assert.equal(await label("Calendar name").inputValue(), "Night shift");
  await page.reload();
  const latest = await (await page.request.get(path)).json();
  assert.deepEqual(
    latest.calendars.map((c) => [c.revision, c.name]),
    [
      [2, "Night shift"],
      [1, "Day shift"],
    ],
  );
});

test("PMC specialists see domain routes and the client opens only published views", async (t) => {
  const { existing, page, post } = await workspace(t);
  const browser = page.context().browser();
  for (const [role, label, slug, denied] of [
    ["commercial_manager", "Commercial", "boq", "Calendars"],
    ["planner", "Calendars", "calendars", "Commercial"],
    ["qa_hse", "Inspections", "inspections", "Purchase orders"],
    ["procurement_store", "Materials", "materials", "Inspections"],
    ["client_viewer", "Drawings", "drawings", "Project setup"],
  ]) {
    const context = await newUserContext(browser);
    try {
      const email = randomUUID() + "@example.test";
      const signUp = await context.request.post("/api/auth/sign-up/email", {
        headers: { Origin: origin },
        data: { name: role, email, password: randomBytes(24).toString("hex") },
      });
      assert.ok(signUp.ok(), await signUp.text());
      const { code } = await post(
        "/v1/projects/" + existing.id + "/invitations",
        { email, role },
      );
      const joined = await context.request.post("/v1/join", {
        headers: { Origin: origin },
        data: { code },
      });
      assert.ok(joined.ok(), await joined.text());
      const member = await context.newPage();
      await member.goto("/projects/" + existing.id + "/" + slug);
      await expectRoute(member, existing.id, slug, label);
      await member
        .getByRole("button", { name: "All tools", exact: true })
        .click();
      assert.equal(await moduleButton(member, denied).count(), 0);
      if (role === "client_viewer") {
        await member
          .getByText("No drawings issued yet.", { exact: true })
          .waitFor();
        await moduleButton(member, "Schedule").click();
        await member
          .getByText("No activities scheduled yet.", { exact: true })
          .waitFor();
        await member.goto("/projects/" + existing.id + "/boq");
        await expectRoute(member, existing.id, "overview", "Overview");
      }
    } finally {
      await context.close();
    }
  }
});

test("revoked project membership removes the module and explains denied access", async (t) => {
  const { existing, page, post } = await workspace(t);
  const blocked = await newUserContext(page.context().browser());
  t.after(() => blocked.close());
  const email = randomUUID() + "@example.test";
  async function submit(url, data) {
    const response = await blocked.request.post(url, {
      headers: { Origin: origin },
      data,
    });
    assert.equal(response.ok(), true, await response.text());
    return response.json();
  }
  const { user } = await submit("/api/auth/sign-up/email", {
    name: "Field reviewer",
    email,
    password: randomBytes(24).toString("hex"),
  });
  const { code } = await post("/v1/projects/" + existing.id + "/invitations", {
    email,
    role: "engineer",
  });
  await submit("/v1/join", { code });
  const member = await blocked.newPage();
  await member.goto("/projects/" + existing.id + "/reports");
  await member.getByRole("heading", { name: "Field reports" }).waitFor();
  await post(
    "/v1/projects/" + existing.id + "/members/" + user.id + "/revoke",
    {},
  );
  await member.evaluate(() => window.dispatchEvent(new Event("focus")));
  await member
    .getByRole("alert")
    .filter({ hasText: "Project unavailable" })
    .waitFor({ timeout: 8000 });
  assert.equal(
    await member.getByRole("heading", { name: "Field reports" }).count(),
    0,
  );
});
