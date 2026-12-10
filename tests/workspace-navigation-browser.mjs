import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import test from "node:test";
import { chromium } from "playwright-core";

const origin = process.env.WEB_TEST_ORIGIN ?? "http://127.0.0.1:3210";
assert.ok(["127.0.0.1", "localhost"].includes(new URL(origin).hostname));

async function workspace(t) {
  const browser = await chromium.launch({
    channel: process.env.BROWSER_CHANNEL ?? "msedge",
  });
  t.after(() => browser.close());
  const context = await browser.newContext({ baseURL: origin });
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
