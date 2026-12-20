import assert from "node:assert/strict";
import { chromium } from "playwright-core";
import { account, origin, post } from "./office-browser.mjs";

assert.ok(process.env.WEB_TEST_ORIGIN, "Use a disposable loopback workspace");
const browser = await chromium.launch({ channel: "msedge", headless: true });
try {
  const { context, page } = await account(browser, "Dashboard reviewer");
  const company = await post(context, "/v1/companies", {
    name: "Refresh trial",
  });
  const project = await post(
    context,
    "/v1/companies/" + company.id + "/projects",
    { name: "Garden Court" },
  );
  await page.goto(origin);
  await page.getByRole("button", { name: "All tools", exact: true }).click();
  await page
    .getByRole("button", { name: "Control tower", exact: true })
    .click();
  const tower = page.getByRole("region", {
    name: "Multi-project executive control tower",
  });
  const note = tower.getByRole("note");
  const currency = tower.getByLabel("Filter by currency");
  const exportFile = tower.getByRole("button", {
    name: /Export Control Tower Excel/,
  });
  await note.waitFor();
  const endpoint = "/v1/projects/" + project.id + "/control-tower";
  const waitForCurrency = async (code) =>
    note
      .filter({
        hasText: code === "all" ? "All currencies" : "· " + code + " ·",
      })
      .waitFor();
  const settled = async () =>
    page.evaluate(
      () =>
        new Promise((done) =>
          requestAnimationFrame(() => requestAnimationFrame(() => done(true))),
        ),
    );
  // Hold a real reply. Switch filters before letting it reach React.
  const received = Promise.withResolvers(),
    unblock = Promise.withResolvers();
  await page.route(
    (url) =>
      url.pathname === endpoint && url.searchParams.get("currency") === "INR",
    async (route) => {
      const response = await route.fetch();
      received.resolve();
      await unblock.promise;
      await route.fulfill({ response });
    },
    { times: 1 },
  );
  await currency.selectOption("INR");
  const guard = setTimeout(
    () => received.reject(Error("No INR response")),
    30000,
  );
  try {
    await received.promise;
  } finally {
    clearTimeout(guard);
  }
  const showingObsolete = await note.isVisible();
  const blocked = await exportFile.isDisabled();
  await currency.selectOption("USD");
  await waitForCurrency("USD");
  const late = page.waitForResponse(
    (r) =>
      new URL(r.url()).pathname === endpoint &&
      r.url().includes("currency=INR"),
  );
  unblock.resolve();
  await (await late).finished();
  await settled();
  assert.equal(await currency.inputValue(), "USD");
  assert.match(
    await note.innerText(),
    /· USD ·/,
    "Late INR response replaced USD data",
  );
  assert.equal(
    showingObsolete,
    false,
    "Previous totals visible under the new filter",
  );
  assert.ok(blocked, "Export enabled before the current result arrived");
  assert.equal(await exportFile.isDisabled(), false);
  console.log(
    "Late INR reply ignored. The current filter, result and export agree.",
  );
  // Fail a refresh and ensure no stale result or export remains.
  await page.route(
    (url) => url.pathname === endpoint,
    (route) =>
      route.fulfill({
        status: 403,
        json: { message: "Manager access required." },
      }),
    { times: 1 },
  );
  await tower.getByRole("button", { name: "Refresh control tower" }).click();
  await tower.getByRole("alert").waitFor();
  assert.equal(await note.isVisible(), false);
  assert.ok(await exportFile.isDisabled());
  await tower.getByRole("button", { name: "Refresh control tower" }).click();
  await waitForCurrency("USD");
  console.log(
    "Denied refresh cleared the results. Retry restored the selected currency.",
  );
  await page.setViewportSize({ width: 390, height: 844 });
  await tower.getByRole("button", { name: "Clear filters" }).click();
  await waitForCurrency("all");
  assert.equal(await currency.inputValue(), "all");
  assert.ok(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth + 1,
    ),
  );
  console.log(
    "Clear filters reset the phone view without horizontal page overflow.",
  );
  const text = await tower.innerText();
  assert.doesNotMatch(
    text,
    /\b1 projects\b/,
    "One project needs a singular label",
  );
  assert.doesNotMatch(
    await note.innerText(),
    /Project=|Currency=|Date=|\*\.\.\*/,
  );
  assert.match(await note.innerText(), /1 project\b.*All currencies/);
  assert.equal(
    await tower.getByRole("button", { name: "Apply filters" }).count(),
    0,
    "Auto-updating filters must not require a second action",
  );
  const actions = tower.getByRole("button", {
    name: /Refresh control tower|Export Control Tower/,
  });
  assert.equal(await actions.count(), 3);
  for (const control of await actions.all()) {
    const box = await control.boundingBox();
    assert.ok(
      box && box.height >= 44 && box.width >= 44,
      "Report buttons need phone-sized touch targets",
    );
  }
  console.log(
    "One project, plain report summary, automatic filters and touch targets verified.",
  );
} finally {
  await browser.close();
}
