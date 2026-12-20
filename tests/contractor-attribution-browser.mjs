import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { chromium } from "playwright-core";
import { account, origin, post } from "./office-browser.mjs";

const browser = await chromium.launch({
  channel: process.env.BROWSER_CHANNEL ?? "msedge",
  headless: true,
});
try {
  const owner = await account(browser, "Field evidence reviewer");
  const engineer = await account(browser, "Field evidence engineer");
  const create = (path, data) => post(owner.context, path, data);
  const company = await create("/v1/companies", {
    name: "Contractor attribution QA",
  });
  const project = await create("/v1/companies/" + company.id + "/projects", {
    name: "Shared package review",
  });
  const base = "/v1/projects/" + project.id;
  const invite = await create(base + "/invitations", {
    role: "engineer",
    email: engineer.email,
  });
  await post(engineer.context, "/v1/join", { code: invite.code });
  const session = await (
    await engineer.context.request.get(origin + "/api/auth/get-session")
  ).json();
  const pkg = await create(base + "/dimensions/packages", {
    name: "North wall",
  });
  const loc = await create(base + "/dimensions/locations", { name: "Level 2" });
  await create(base + "/boq", {
    operation: randomUUID(),
    expectedRevision: 0,
    currency: "INR",
    items: [
      {
        code: "WALL",
        description: "Wall lining",
        unit: "m²",
        quantity: "12.000",
        rate: "30.0000",
      },
    ],
  });
  const approver = await account(browser, "Contractor BOQ approver");
  const approvalGrant = await create(base + "/invitations", {
    email: approver.email,
    role: "manager",
  });
  await post(approver.context, "/v1/join", { code: approvalGrant.code });
  await post(approver.context, base + "/boq/1/approve", {});
  const orders = [];
  for (const code of ["NORTH", "SOUTH"]) {
    const contractor = await create(base + "/contractors", {
      operation: randomUUID(),
      expectedRevision: 0,
      code,
      name: code + " Works",
      trade: "Lining",
      active: true,
    });
    const order = await create(base + "/work-orders", {
      operation: randomUUID(),
      reference: "WO-" + code,
      contractor: contractor.id,
      contractorRevision: 1,
      package: pkg.id,
      revision: 1,
      scope: "Wall section",
      lines: [{ code: "WALL", quantity: "2.000", rate: "30.0000" }],
    });
    await create(base + "/work-orders/" + order.id + "/decision", {
      decision: "issued",
      reason: "Approved allocation",
    });
    orders.push(order);
  }
  const task = await create(base + "/tasks", {
    name: "North wall lining",
    assignee: session.user.id,
    location_id: loc.id,
    package_id: pkg.id,
    unit: "m²",
    planned: "2",
    due: "2025-02-01",
  });
  const page = owner.page;
  page.setDefaultTimeout(30000);
  await page.goto(origin, { timeout: 120000 });
  await page.getByRole("button", { name: "All tools", exact: true }).click();
  const show = async () => {
    await page
      .getByRole("button", { name: "Contractor performance", exact: true })
      .click();
    await page
      .getByText("Assign field evidence on shared work packages", {
        exact: true,
      })
      .click();
  };
  await show();
  const form = page.getByRole("group", { name: /North wall lining/ });
  const select = form.getByLabel("Responsible work order");
  assert.equal(await select.inputValue(), "");
  const table = page.getByRole("table", {
    name: "Contractor performance metrics",
  });
  const northRow = table.getByRole("row", { name: /NORTH Works/ });
  const southRow = table.getByRole("row", { name: /SOUTH Works/ });
  for (const row of [northRow, southRow])
    assert.equal(
      await row.getByText("Insufficient evidence", { exact: true }).count(),
      4,
    );
  await select.selectOption(orders[0].id);
  await form
    .getByLabel("Attribution reason")
    .fill("Reviewed field assignment log");
  await form.getByRole("button", { name: "Save attribution" }).click();
  await page
    .getByRole("status")
    .filter({ hasText: "Work order attribution saved." })
    .waitFor();
  await northRow.getByText("0.00", { exact: true }).waitFor();
  assert.equal(
    await southRow.getByText("Insufficient evidence", { exact: true }).count(),
    4,
  );
  await page.reload();
  await show();
  assert.equal(await select.inputValue(), orders[0].id);
  await select.selectOption(orders[1].id);
  await form
    .getByLabel("Attribution reason")
    .fill("Corrected from signed work allocation");
  await form.getByRole("button", { name: "Save attribution" }).click();
  await southRow.getByText("0.00", { exact: true }).waitFor();
  assert.equal(
    await northRow.getByText("Insufficient evidence", { exact: true }).count(),
    4,
  );
  const register = await (
    await owner.context.request.get(origin + base + "/contractor-performance")
  ).json();
  const source = register.sharedSources.find((row) => row.id === task.id);
  assert.equal(source.orderId, orders[1].id);
  assert.equal(source.revision, 2);
  const url = origin + base + "/contractor-performance";
  const refresh = page.getByRole("button", {
    name: "Refresh contractor performance",
  });
  const priorFormat = { ...register };
  delete priorFormat.sharedSources;
  await page.route(url, (route) => route.fulfill({ json: priorFormat }));
  await refresh.click();
  await page
    .getByRole("alert")
    .filter({ hasText: "incompatible scorecard" })
    .waitFor();
  assert.equal(await table.count(), 0);
  await page.unroute(url);
  await refresh.click();
  await table.waitFor();
  console.log(
    "Edge verified shared contractor assignment, persisted reload, correction and score ownership.",
  );
} finally {
  await browser.close();
}
