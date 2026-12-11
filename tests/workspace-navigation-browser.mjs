import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import test from "node:test";
import { chromium } from "playwright-core";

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
  await moduleButton(page, "Commercial").click();
  await page.getByRole("button", { name: "Save BOQ revision" }).waitFor();
  const widths = await page.evaluate(() => ({
    document: document.documentElement.scrollWidth,
    viewport: document.documentElement.clientWidth,
  }));
  assert.ok(widths.document <= widths.viewport, JSON.stringify(widths));
  await expectRoute(page, existing.id, "boq", "Commercial");
});

test("a late workspace refresh preserves the manager's newer project and tab selection", async (t) => {
  const { existing, company, page } = await workspace(t);
  await page.goto("/?project=" + existing.id + "&tab=Project+setup");
  const name = "New project from setup";
  await page.getByLabel("Company", { exact: true }).selectOption(company.id);
  await page.getByLabel("Project name", { exact: true }).fill(name);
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
