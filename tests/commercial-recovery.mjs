import assert from "node:assert/strict";
import { test } from "node:test";
import { chromium } from "playwright-core";
import { imageFixture } from "./image.mjs";
import { account, origin, post } from "./office-browser.mjs";
async function open(t) {
  const browser = await chromium.launch({ channel: "msedge" });
  t.after(() => browser.close());
  const { context, page: p } = await account(browser, "Pilot manager");
  p.setDefaultTimeout(12000);
  const send = (url, body) => post(context, url, body);
  const co = await send("/v1/companies", { name: "Local trials" });
  const { id } = await send("/v1/companies/" + co.id + "/projects", {
    name: "Office",
  });
  const base = "/v1/projects/" + id;
  await p.goto(origin + "/projects/" + id + "/boq");
  const line = {
    code: "B23",
    description: "Excavation",
    unit: "m³",
    quantity: "1.375",
    rate: "100.0400",
  };
  for (const [i, k] of [
    "Item code",
    "Description",
    "Unit",
    "Quantity",
    "Unit rate",
  ].entries())
    await p.getByLabel(k, { exact: true }).fill(Object.values(line)[i]);
  return { p, base, send, line };
}
test("Unsubmitted quantities survive reload, exact rate text is preserved and saving clears the recovery copy", async (t) => {
  const { p, base } = await open(t);
  await p.reload();
  await p.getByText("Draft restored on this tab.", { exact: false }).waitFor();
  assert.equal(
    await p.getByLabel("Item code", { exact: true }).inputValue(),
    "B23",
  );
  assert.equal(
    await p.getByLabel("Unit rate", { exact: true }).inputValue(),
    "100.0400",
  );
  const attempts = [];
  await p.route("**" + base + "/boq", async (route) => {
    const r = route.request();
    if (r.method() === "POST") {
      attempts.push(r.postDataJSON().operation);
      if (attempts.length === 1) return route.abort();
    }
    await route.continue();
  });
  await p.getByRole("button", { name: "Save BOQ revision" }).click();
  await p
    .getByRole("alert")
    .filter({ hasText: "Reload saved revision" })
    .waitFor();
  await p.reload();
  await p.getByText("Draft restored on this tab.", { exact: false }).waitFor();
  await p.getByRole("button", { name: "Save BOQ revision" }).click();
  await p.getByText("Recorded total · INR 137.56").waitFor();
  assert.equal(attempts.length, 2);
  assert.ok(attempts[0]);
  assert.equal(attempts[0], attempts[1]);
  await p.reload();
  await p.getByText("Recorded total · INR 137.56").waitFor();
  assert.equal(
    await p.getByText("Draft restored on this tab.", { exact: false }).count(),
    0,
  );
});
test("A new server revision does not get overwritten by an older tab", async (t) => {
  const { p, base, send, line } = await open(t);
  await send(base + "/boq", {
    expectedRevision: 0,
    currency: "INR",
    operation: crypto.randomUUID(),
    items: [{ ...line, code: "NEW" }],
  });
  await p.reload();
  await p.getByText(/A newer revision is available/).waitFor();
  assert.equal(
    await p.getByLabel("Item code", { exact: true }).inputValue(),
    "NEW",
  );
  await p.getByRole("button", { name: "Show my unsaved items" }).click();
  await p.getByText("B23", { exact: true }).waitFor();
  await p.getByRole("button", { name: "Discard local draft" }).click();
  await p.reload();
  await p.getByText("Recorded total · INR 137.56").waitFor();
  assert.equal(await p.getByText(/A newer revision is available/).count(), 0);
});

async function expense(t) {
  const { p, base, send } = await open(t);
  const cost = (revision) =>
    send(base + "/cost-codes", {
      operation: crypto.randomUUID(),
      code: "SITE",
      name: "Site costs",
      description: "Control " + revision,
      active: true,
      expectedRevision: revision,
    });
  await cost(0);
  const doc = await send(base + "/documents", {
    name: "Invoice",
    expectedRevision: 0,
    audience: "procurement",
    image: imageFixture(),
  });
  await p.goto(origin + base.slice(3) + "/expenditure");
  const region = p.getByRole("region", { name: "Actual expenditure" });
  const label = (name) => region.getByLabel(name, { exact: true });
  await region.getByRole("button", { name: "Record expenditure" }).click();
  await label("Expenditure reference").fill("COST16");
  await label("Date incurred").fill("2026-12-10");
  await label("Cost code").selectOption("SITE");
  await label("Amount").fill("193.40");
  await label("Supporting document").selectOption(doc.id + "/1");
  await label("Expenditure basis").fill("Office costs");
  return { p, base, region, label, cost };
}
test("Direct expense reload preserves exact text and an interrupted submission cannot duplicate the cost", async (t) => {
  const { p, base, region, label } = await expense(t);
  await p.reload();
  await region.getByText(/Expense draft restored/).waitFor({ timeout: 5000 });
  assert.equal(await label("Amount").inputValue(), "193.40");
  assert.equal(await label("Expenditure reference").inputValue(), "COST16");
  const ids = [];
  await p.route("**" + base + "/expenditures", async (route) => {
    if (route.request().method() === "POST") {
      ids.push(route.request().postDataJSON().operation);
      if (ids.length === 1) {
        const response = await route.fetch();
        assert.equal(response.status(), 201);
        return route.abort();
      }
    }
    return route.continue();
  });
  const submit = region.getByRole("button", { name: "Submit expenditure" });
  await submit.click();
  await region.getByRole("alert").waitFor();
  await p.reload();
  await region.getByText(/Expense draft restored/).waitFor();
  await submit.click();
  await region
    .getByText(/Expenditure submitted for independent review/)
    .waitFor();
  assert.equal(ids.length, 2);
  assert.ok(ids[0] && ids[0] === ids[1]);
  const result = await (
    await p.request.get(origin + base + "/expenditures")
  ).json();
  assert.equal(result.entries.length, 1);
  assert.equal(result.entries[0].status, "submitted");
  await p.reload();
  await region.getByRole("button", { name: "Record expenditure" }).waitFor();
  assert.equal(await region.getByText(/Expense draft restored/).count(), 0);
});
test("Changing a cost code revision requires explicit reselection before recovered expense submission", async (t) => {
  const { p, region, label, cost } = await expense(t);
  await cost(1);
  await p.reload();
  await region
    .getByText(/Select the cost code again/)
    .waitFor({ timeout: 5000 });
  assert.equal(await label("Cost code").inputValue(), "");
  assert.equal(await label("Amount").inputValue(), "193.40");
  await region.getByRole("button", { name: "Discard expense draft" }).click();
  await p.reload();
  await region.getByRole("button", { name: "Record expenditure" }).waitFor();
  assert.equal(await region.getByText(/Expense draft restored/).count(), 0);
});
