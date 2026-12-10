import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import test from "node:test";
import { chromium } from "playwright-core";
import { imageFixture } from "./image.mjs";
import { checkEngineerVoicePersistence } from "./phase11-browser.mjs";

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
    return { drawing: drawing.id, task: task.id, report: report.id };
  }
  const slab = await approveAgainstDrawing(
    "Foundation slab",
    "S-101 footing detail",
    50,
  );
  const { drawing: roof } = await approveAgainstDrawing(
    "Roof parapet",
    "S-402 parapet detail",
    180,
  );
  const foundation = slab.drawing;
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
      const link = page.getByRole("link", { name: expectedTitle, exact: true });
      const href = await link.getAttribute("href");
      assert.equal(href, base + "/documents/" + expectedId + "/1");
      const file = await office.context.request.get(href);
      assert.equal(file.status(), 200);
      assert.deepEqual(
        await file.body(),
        Buffer.from(
          imageFixture("png", expectedId === foundation ? 50 : 180),
          "base64",
        ),
      );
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
  await t.test(
    "Distinguish two approved reports on the same task",
    async () => {
      const report = await post(field.context, base + "/reports", {
        operation: randomUUID(),
        task_id: slab.task,
        work_date: new Date(Date.now() - 86400000).toISOString().slice(0, 10),
        quantity: "1.000",
        notes: "Second approved report, now using R2",
        photo: imageFixture("jpeg", 85),
        workInstructionId: foundation,
        workInstructionRevision: 2,
      });
      await post(office.context, base + "/reports/" + report.id + "/review", {
        decision: "approved",
        reason: "Second approval",
        version: 1,
      });
      const question =
        "Which drawing was current when the Foundation slab task was approved?";
      const ambiguous = await ask(question);
      assert.equal(ambiguous.answer.abstained, true);
      assert.deepEqual(ambiguous.docs, []);
      for (const [reportId, revision] of [
        [slab.report, 1],
        [report.id, 2],
      ]) {
        const selected = await ask(question + " Report ID " + reportId);
        assert.equal(selected.answer.abstained, false);
        assert.deepEqual(
          selected.docs.map((c) => [c.entityId, c.revision]),
          [[foundation, revision]],
        );
        assert.ok(
          selected.answer.citations.some(
            (c) => c.kind === "field_report" && c.entityId === reportId,
          ),
        );
      }
    },
  );

  await t.test(
    "Shared task-name words resolve longest unambiguous task phrase",
    async () => {
      const bareFoundation = await approveAgainstDrawing(
        "Foundation",
        "S-100 lean concrete",
        30,
      );
      const slabSpecific = await ask(
        "Which drawing was current when the Foundation slab task was approved? Report ID " +
          slab.report,
      );
      assert.equal(slabSpecific.answer.abstained, false);
      assert.deepEqual(
        slabSpecific.docs.map((c) => [c.entityId, c.revision]),
        [[foundation, 1]],
      );
      const bothNamed = await ask(
        "Which drawing was current when Foundation and Foundation slab were approved?",
      );
      assert.equal(bothNamed.answer.abstained, true);
      assert.ok(
        bothNamed.rendered.includes("Specify one accessible task"),
        bothNamed.rendered,
      );
      const shortOnly = await ask(
        "Which drawing was current when Foundation was approved?",
      );
      assert.equal(shortOnly.answer.abstained, false);
      assert.deepEqual(
        shortOnly.docs.map((c) => [c.entityId, c.revision]),
        [[bareFoundation.drawing, 1]],
      );
    },
  );

  await t.test(
    "Legacy unpinned report states register limitation honestly",
    async () => {
      const legacyTask = await post(office.context, base + "/tasks", {
        name: "Legacy apron",
        location_id: location.id,
        package_id: workPackage.id,
        assignee: field.id,
        unit: "m³",
        planned: "5.000",
        due: workDate,
      });
      const legacyReport = await post(field.context, base + "/reports", {
        operation: randomUUID(),
        task_id: legacyTask.id,
        work_date: workDate,
        quantity: "1.500",
        notes: "Legacy report before drawing pinning",
        photo: imageFixture("jpeg", 95),
      });
      await post(office.context, `${base}/reports/${legacyReport.id}/review`, {
        decision: "approved",
        reason: "Approved legacy progress",
        version: 1,
      });
      const res = await ask(
        "Which drawing was current when Legacy apron was approved?",
      );
      assert.equal(res.answer.abstained, false);
      assert.ok(
        res.rendered.includes("has no pinned drawing") &&
          res.rendered.includes("does not establish which sheet was used"),
        res.rendered,
      );
      assert.ok(res.docs.length >= 1);
    },
  );

  await t.test(
    "Withdrawn controlled copy blocks field answer and saved-log replay while keeping manager history",
    async () => {
      const curb = await approveAgainstDrawing(
        "Curb beam",
        "S-303 curb detail",
        115,
      );
      const fieldPage = await field.context.newPage();
      await fieldPage.goto(url.href);
      await fieldPage
        .getByLabel("Assistant role", { exact: true })
        .selectOption("document");

      async function askAsField(question) {
        await fieldPage
          .getByLabel("Question or search query", { exact: true })
          .fill(question);
        const [response] = await Promise.all([
          fieldPage.waitForResponse(
            (r) =>
              r.request().method() === "POST" &&
              new URL(r.url()).pathname === base + "/intelligence/ask",
          ),
          fieldPage
            .getByRole("button", {
              name: "Ask grounded assistant",
              exact: true,
            })
            .click(),
        ]);
        assert.equal(response.status(), 201);
        const answer = await response.json();
        const panel = fieldPage.locator(
          '[aria-label="Assistant grounded response"]',
        );
        await panel.getByText(answer.answer, { exact: true }).waitFor();
        return { answer, rendered: await panel.innerText() };
      }

      const q =
        "Which drawing was current when the Curb beam task was approved?";
      const savedOp = randomUUID();
      const beforeWithdrawRes = await field.context.request.post(
        `${origin}${base}/intelligence/ask`,
        {
          headers: { Origin: origin },
          data: { operation: savedOp, assistantRole: "document", query: q },
        },
      );
      assert.equal(beforeWithdrawRes.status(), 201);
      const beforeWithdrawAnswer = await beforeWithdrawRes.json();
      assert.equal(beforeWithdrawAnswer.abstained, false);
      assert.ok(beforeWithdrawAnswer.id);

      // Manager issues and withdraws a controlled copy of S-303 R1 (current revision) addressed to field engineer
      const dist = await post(
        office.context,
        base + "/documents/controlled-distributions",
        {
          operation: randomUUID(),
          documentId: curb.drawing,
          documentRevision: 1,
          copySeries: "WC-101",
          purpose: "work_instruction",
          instruction: "Issue R1 before withdrawal check",
          acknowledgeBy: workDate,
          recipients: [field.id],
        },
      );
      await post(
        office.context,
        `${base}/documents/controlled-distributions/${dist.id}/withdraw`,
        {
          operation: randomUUID(),
          reason: "Withdrawn R1 work instruction for revision control",
        },
      );

      // Engineer's new UI query AND saved operation replay / overview both deny access to withdrawn revision
      const afterWithdrawField = await askAsField(q);
      assert.equal(afterWithdrawField.answer.abstained, true);
      assert.ok(
        afterWithdrawField.rendered.includes("no accessible drawing revision"),
        afterWithdrawField.rendered,
      );
      const savedReplay = await field.context.request.post(
        `${origin}${base}/intelligence/ask`,
        {
          headers: { Origin: origin },
          data: { operation: savedOp, assistantRole: "document", query: q },
        },
      );
      assert.equal(savedReplay.status(), 403);
      const fieldOverview = await field.context.request.get(
        `${origin}${base}/intelligence/overview`,
      );
      assert.equal(fieldOverview.status(), 200);
      const ovJson = await fieldOverview.json();
      assert.ok(
        !ovJson.recentLogs.some((l) => l.id === beforeWithdrawAnswer.id),
      );

      // Manager retains historical repository access after reload
      await page.reload();
      await page
        .getByLabel("Assistant role", { exact: true })
        .selectOption("document");
      const managerAfter = await ask(q);
      assert.equal(managerAfter.answer.abstained, false);
      assert.deepEqual(
        managerAfter.docs.map((c) => [c.entityId, c.revision]),
        [[curb.drawing, 1]],
      );

      // Verify end-to-end engineer human confirmation and report persistence from AI voice draft
      const voiceTask = await post(office.context, base + "/tasks", {
        name: "Voice pour confirmation",
        location_id: location.id,
        package_id: workPackage.id,
        assignee: field.id,
        unit: "m³",
        planned: "20.000",
        due: workDate,
      });
      await fieldPage.reload();
      await checkEngineerVoicePersistence(fieldPage, voiceTask.id);
      await fieldPage.close();
    },
  );
});
