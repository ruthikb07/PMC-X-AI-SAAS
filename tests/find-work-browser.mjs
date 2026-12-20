import assert from "node:assert/strict";
import { chromium, webkit } from "playwright-core";
import { account, origin, post } from "./office-browser.mjs";
const engine = process.env.WORK_ENGINE === "webkit" ? webkit : chromium;
const browser = await engine.launch(
  engine === chromium ? { channel: "msedge" } : {},
);
try {
  const { page, context } = await account(browser, "Office manager");
  const company = await post(context, "/v1/companies", { name: "Site office" });
  await post(context, "/v1/companies/" + company.id + "/projects", {
    name: "Garden Court",
  });
  await page.goto(origin);
  await page.getByRole("region", { name: "Common tasks" }).waitFor();
  const snap = async (name) => {
    if (process.env.WORK_SHOTS)
      await page.screenshot({
        path: process.env.WORK_SHOTS + "/" + name + ".png",
      });
  };
  await page.setViewportSize({ width: 1366, height: 900 });
  await snap("start");
  const launch = page.getByRole("button", { name: "Find work", exact: true });
  await launch.click();
  const finder = page.getByRole("dialog", { name: "What do you want to do?" });
  const search = finder.getByRole("searchbox");
  await search.fill("who owes me money?");
  const result = finder.getByRole("button", {
    name: /Find unpaid customer invoices/,
  });
  assert.equal(
    await result.count(),
    1,
    "A manager cannot find unpaid customer invoices using ordinary words",
  );
  assert.equal(
    await page.locator("input[type=search]").count(),
    1,
    "Only one project search should be presented",
  );
  await search.press("Enter");
  await page.getByRole("heading", { name: "Receivables", level: 1 }).waitFor();
  await page.reload();
  await page.getByRole("heading", { name: "Receivables", level: 1 }).waitFor();
  console.log(
    "Everyday question opened receivables. Direct link survived reload.",
  );
  await launch.click();
  const question = "Why was the concrete claim returned?";
  await search.fill(question);
  let sent = 0;
  page.on("request", (r) => {
    if (r.url().includes("/intelligence/ask")) sent++;
  });
  await finder
    .getByRole("button", { name: "Ask AI about this", exact: true })
    .click({ timeout: 5000 });
  const assistant = page.getByRole("dialog", { name: "Project assistant" });
  const draft = assistant.getByRole("textbox", { name: "Ask a question" });
  assert.equal(await draft.inputValue(), question);
  assert.equal(sent, 0);
  await draft.fill("My unfinished private question");
  await assistant.getByRole("button", { name: "Close assistant" }).click();
  await launch.click();
  await search.fill("Check progress");
  await finder
    .getByRole("button", { name: "Ask AI about this", exact: true })
    .click();
  assert.equal(await draft.inputValue(), "My unfinished private question");
  assert.equal(sent, 0);
  await assistant.getByRole("button", { name: "Close assistant" }).click();
  console.log(
    "One search, explicit AI handoff, no auto-send, previous draft preserved.",
  );
  for (const [width, height] of [
    [320, 568],
    [390, 844],
    [820, 1180],
    [1180, 820],
    [1440, 900],
  ]) {
    await page.setViewportSize({ width, height });
    await page.getByRole("button", { name: "Find work", exact: true }).click();
    const dialog = page.getByRole("dialog", {
      name: "What do you want to do?",
    });
    await dialog.waitFor();
    const field = dialog.getByRole("searchbox");
    assert.ok(await field.evaluate((el) => el === document.activeElement));
    await snap("groups-" + width);
    const money = dialog.getByRole("button", { name: "Money", exact: true });
    await money.click();
    const invoices = dialog.getByRole("button", {
      name: /Find unpaid customer invoices/,
    });
    await invoices.scrollIntoViewIfNeeded({ timeout: 5000 });
    await invoices.click({ trial: true, timeout: 5000 });
    assert.ok(
      await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
    );
    await field.fill("where are the latest plans?");
    await snap("find-" + width);
    assert.ok(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth + 1,
      ),
    );
    await dialog.getByRole("button", { name: /Find the right plan/ }).click();
    await page.getByRole("heading", { name: "Drawings", level: 1 }).waitFor();
    await page.keyboard.press("Control+k");
    await dialog.waitFor();
    await field.fill("qwertywrong");
    await dialog
      .getByRole("status")
      .filter({ hasText: /No matching/ })
      .waitFor();
    await field.fill("show my project health");
    await field.press("Enter");
    await page
      .getByRole("heading", { name: "Control tower", level: 1 })
      .waitFor();
    await page.getByRole("button", { name: "Find work", exact: true }).click();
    await dialog.waitFor();
    await page.keyboard.press("Escape");
    await dialog.waitFor({ state: "hidden" });
    console.log(
      engine.name(),
      width,
      "px, search, empty result, keyboard, dashboard and close",
    );
  }
  await page.getByRole("button", { name: "Sign out", exact: true }).click();
  await page
    .getByRole("button", { name: "Sign in", exact: true })
    .first()
    .waitFor();
  await page.reload();
  await page
    .getByRole("button", { name: "Sign in", exact: true })
    .first()
    .waitFor();
  assert.equal(
    await page.getByRole("button", { name: "Find work", exact: true }).count(),
    0,
  );
  console.log("Sign-out survived reload.");
} finally {
  await browser.close();
}
