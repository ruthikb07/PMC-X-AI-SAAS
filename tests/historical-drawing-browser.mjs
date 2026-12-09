import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import test from "node:test";
import { chromium } from "playwright-core";
import { imageFixture } from "./image.mjs";

const origin = process.env.WEB_TEST_ORIGIN ?? "http://127.0.0.1:3210";
assert.ok(["127.0.0.1", "localhost"].includes(new URL(origin).hostname));

async function post(context, path, data) {
  const response = await context.request.post(path, {
    headers: { Origin: origin },
    data,
  });
  assert.ok(response.ok(), path + " returned HTTP " + response.status());
  return response.json();
}

async function signUp(browser, name) {
  const context = await browser.newContext({ baseURL: origin });
  const email = randomUUID() + "@example.test";
  const { user } = await post(context, "/api/auth/sign-up/email", {
    name,
    email,
    password: randomBytes(24).toString("hex"),
  });
  return { context, email, id: user.id };
}

test("Historical drawing answers in Edge", async (t) => {
  const browser = await chromium.launch({
    channel: process.env.BROWSER_CHANNEL ?? "msedge",
  });
  t.after(() => browser.close());
  const office = await signUp(browser, "Drawing history reviewer");
  const field = await signUp(browser, "Drawing history engineer");
  const company = await post(office.context, "/v1/companies", {
    name: "QA drawing history",
  });
  const project = await post(
    office.context,
    `/v1/companies/${company.id}/projects`,
    {
      name: "Two approved tasks",
    },
  );
  const base = `/v1/projects/${project.id}`;
  const invitation = await post(office.context, base + "/invitations", {
    email: field.email,
    role: "engineer",
  });
  await post(field.context, "/v1/join", { code: invitation.code });
  const location = await post(office.context, base + "/dimensions/locations", {
    name: "Block A",
  });
  const workPackage = await post(
    office.context,
    base + "/dimensions/packages",
    { name: "Structure" },
  );
  const workDate = new Date().toISOString().slice(0, 10);
  async function approveAgainstDrawing(taskName, drawingName, shade) {
    const drawing = await post(office.context, base + "/documents", {
      name: drawingName,
      audience: "project",
      expectedRevision: 0,
      image: imageFixture("png", shade),
    });
    const task = await post(office.context, base + "/tasks", {
      name: taskName,
      location_id: location.id,
      package_id: workPackage.id,
      assignee: field.id,
      unit: "m³",
      planned: "10.000",
      due: workDate,
    });
    const report = await post(field.context, base + "/reports", {
      operation: randomUUID(),
      task_id: task.id,
      work_date: workDate,
      quantity: "2.000",
      notes: "Completed against issued sheet",
      photo: imageFixture("jpeg", shade),
      workInstructionId: drawing.id,
      workInstructionRevision: 1,
    });
    await post(office.context, `${base}/reports/${report.id}/review`, {
      decision: "approved",
      reason: "Reviewed field report",
      version: 1,
    });
    return drawing.id;
  }
  const foundation = await approveAgainstDrawing(
    "Foundation slab",
    "S-101 footing detail",
    50,
  );
  const roof = await approveAgainstDrawing(
    "Roof parapet",
    "S-402 parapet detail",
    180,
  );
  // The current foundation drawing has changed since the engineer submitted the report.
  await post(office.context, base + "/documents", {
    name: "S-101 footing detail",
    audience: "project",
    expectedRevision: 1,
    image: imageFixture("png", 75),
  });
  const page = await office.context.newPage();
  const url = new URL(origin);
  url.searchParams.set("project", project.id);
  url.searchParams.set("tab", "AI intelligence");
  await page.goto(url.href);
  await page
    .getByLabel("Assistant role", { exact: true })
    .selectOption("document");
  async function ask(question) {
    await page
      .getByLabel("Question or search query", { exact: true })
      .fill(question);
    const [response] = await Promise.all([
      page.waitForResponse(
        (r) =>
          r.request().method() === "POST" &&
          new URL(r.url()).pathname === base + "/intelligence/ask",
      ),
      page
        .getByRole("button", { name: "Ask grounded assistant", exact: true })
        .click(),
    ]);
    assert.equal(response.status(), 201);
    const answer = await response.json();
    const panel = page.locator('[aria-label="Assistant grounded response"]');
    await panel.getByText(answer.answer, { exact: true }).waitFor();
    return {
      answer,
      rendered: await panel.innerText(),
      docs: answer.citations.filter((c) => c.kind === "document"),
    };
  }

  for (const [subject, expectedId, expectedTitle, otherId] of [
    ["Foundation slab", foundation, "S-101 footing detail", roof],
    ["Foundation slab task", foundation, "S-101 footing detail", roof],
    ["Roof parapet task", roof, "S-402 parapet detail", foundation],
  ]) {
    await t.test(subject, async () => {
      const result = await ask(
        "Which drawing was current when the " + subject + " was approved?",
      );
      assert.equal(result.answer.abstained, false);
      assert.ok(
        result.docs.some((c) => c.entityId === expectedId && c.revision === 1),
        "Expected historical " +
          expectedTitle +
          " R1. Displayed: " +
          result.rendered,
      );
      assert.ok(
        !result.docs.some((c) => c.entityId === otherId),
        "Another task's drawing appeared in the response.",
      );
      assert.ok(result.rendered.includes(expectedTitle));
    });
  }

  await t.test("Unspecified task requires clarification", async () => {
    const result = await ask(
      "Which drawing was current when the task was approved?",
    );
    assert.equal(
      result.answer.abstained,
      true,
      "Expected clarification. Displayed: " + result.rendered,
    );
  });
});
