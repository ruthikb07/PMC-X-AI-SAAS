import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { chromium } from "playwright-core";

const origin = process.env.WEB_TEST_ORIGIN ?? "http://127.0.0.1:3210";
const screenshotDir = process.env.SCREENSHOT_DIR ?? "docs/design";
assert.ok(["127.0.0.1", "localhost"].includes(new URL(origin).hostname));
const browser = await chromium.launch({ channel: "msedge", headless: true });
const btn = (scope, name) => scope.getByRole("button", { name, exact: true });
async function post(context, path, data) {
  const response = await context.request.post(origin + path, {
    headers: { Origin: origin },
    data,
  });
  assert.ok(response.ok(), path + " returned " + response.status());
  return response.json();
}
async function account(name) {
  const context = await browser.newContext({
      viewport: { width: 1200, height: 920 },
    }),
    email = randomBytes(12).toString("hex") + "@example.test";
  await post(context, "/api/auth/sign-up/email", {
    name,
    email,
    password: randomBytes(24).toString("hex"),
  });
  return { context, email, page: await context.newPage() };
}
async function register(page) {
  await page.goto(origin);
  await btn(page, "Document approvals").click();
}
async function savePolicy(page) {
  const [response] = await Promise.all([
    page.waitForResponse(
      (r) =>
        r.request().method() === "POST" &&
        r.url().endsWith("/document-approvals/policies"),
    ),
    btn(page, "Save policy revision").click(),
  ]);
  assert.ok(
    response.ok(),
    "Saving review policy returned HTTP " + response.status(),
  );
}
try {
  const owner = await account("Office manager"),
    first = await account("Technical reviewer"),
    last = await account("Issue controller");
  const company = await post(owner.context, "/v1/companies", {
    name: "Document policy QA",
  });
  const project = await post(
    owner.context,
    "/v1/companies/" + company.id + "/projects",
    { name: "Facade works" },
  );
  const base = "/v1/projects/" + project.id;
  for (const user of [first, last]) {
    const invite = await post(owner.context, base + "/invitations", {
      email: user.email,
      role: "manager",
    });
    await post(user.context, "/v1/join", { code: invite.code });
  }
  const page = owner.page;
  await register(page);
  await page.getByText("Review policy", { exact: true }).click();
  for (const [i, label] of [
    "Technical reviewer",
    "Issue controller",
  ].entries()) {
    await btn(page, "Add review step").click();
    await page
      .getByLabel("Reviewer for step " + (i + 1), { exact: true })
      .selectOption({ label });
  }
  await page.getByLabel("Notify a manager when a review is overdue").check();
  await page.getByLabel("Minutes allowed per step").fill("1");
  await page
    .getByLabel("Escalation recipient")
    .selectOption({ label: "Office manager" });
  await page
    .getByLabel("Policy change reason")
    .fill("Technical check before issue control");
  await savePolicy(page);
  await page
    .getByText("Technical reviewer → Issue controller", { exact: false })
    .first()
    .waitFor();
  const name = "Curtain wall connection",
    fixture = "tests/fixtures/coordination-sheets.pdf";
  const card = (p) =>
    p.getByRole("article", { name: name + " submission 1", exact: true });
  await page.getByLabel("Document name", { exact: true }).fill(name);
  await page
    .getByLabel("Submission note")
    .fill("Check the connection before issuing.");
  await page.getByLabel("Candidate file").setInputFiles(fixture);
  await btn(page, "Submit for review").click();
  await card(page).getByText("Awaiting review", { exact: true }).waitFor();
  await btn(page, "Remove last step").click();
  await page.getByLabel("Notify a manager when a review is overdue").uncheck();
  await page
    .getByLabel("Reviewer for step 1")
    .selectOption({ label: "Issue controller" });
  await page
    .getByLabel("Policy change reason")
    .fill("New submissions go to issue control");
  await savePolicy(page);
  await page.getByText("Policy revision 2", { exact: true }).first().waitFor();
  await btn(page, "Workflow inbox").click();
  await page.getByText("No document review notifications.").waitFor();
  const late = page.getByRole("article", { name: "Review overdue · " + name });
  const until = Date.now() + 100000;
  while (!(await late.count()) && Date.now() < until) {
    await new Promise((resolve) => setTimeout(resolve, 2500));
    await btn(page, "Refresh inbox").click();
  }
  await late.waitFor({ timeout: 1000 });
  assert.equal(await late.count(), 1);
  await late.getByText(/Review deadline/).waitFor();
  await late.screenshot({
    path: join(screenshotDir, "web-overdue-document.png"),
  });
  await btn(late, "Open submission").click();
  await card(page).getByText("Awaiting review", { exact: true }).waitFor();
  assert.equal(await btn(card(page), "Record decision").count(), 0);
  await register(last.page);
  await card(last.page).waitFor();
  assert.equal(await btn(card(last.page), "Record decision").count(), 0);
  await btn(last.page, "Workflow inbox").click();
  await last.page.getByText("No document review notifications.").waitFor();
  for (const [i, user] of [first, last].entries()) {
    await register(user.page);
    await btn(user.page, "Workflow inbox").click();
    const notice = user.page.getByRole("article", {
      name: "Review requested · " + name,
    });
    await notice.getByText("Your review is due.").waitFor();
    if (i === 0) {
      await notice.screenshot({
        path: join(screenshotDir, "web-workflow-inbox.png"),
      });
      await btn(notice, "Mark as read").click();
      await notice.getByText(/Step 1 · Read$/).waitFor();
      await user.page.getByLabel("Unread only").check();
      await user.page.getByText("No unread notifications.").waitFor();
      await user.page.reload();
      await btn(user.page, "Workflow inbox").click();
      await notice.getByText(/Step 1 · Read$/).waitFor();
    }
    await btn(notice, "Open submission").click();
    const entry = card(user.page);
    await user.page.waitForFunction(
      (label) => document.activeElement?.getAttribute("aria-label") === label,
      name + " submission 1",
    );
    await entry.getByLabel("Decision", { exact: true }).selectOption("approve");
    await entry
      .getByLabel("Decision reason")
      .fill(i ? "Issue release confirmed" : "Connection detail checked");
    await btn(entry, "Record decision").click();
    await entry
      .getByText(i ? "Issued" : "Review decision · Connection detail checked", {
        exact: true,
      })
      .waitFor();
    if (!i)
      assert.equal(
        await entry
          .getByRole("link", { name: /Download issued revision/ })
          .count(),
        0,
      );
  }
  await register(page);
  await btn(page, "Workflow inbox").click();
  await btn(
    page.getByRole("article", { name: "Document issued · " + name }),
    "Open submission",
  ).click();
  const entry = card(page);
  await entry.getByText("Submitted under policy revision 1").waitFor();
  const steps = entry
    .getByRole("list", { name: "Review steps" })
    .getByRole("listitem");
  assert.match(await steps.nth(0).innerText(), /Technical reviewer.*Approved/s);
  assert.match(await steps.nth(1).innerText(), /Issue controller.*Approved/s);
  const href = await entry
    .getByRole("link", { name: "Download issued revision 1" })
    .getAttribute("href");
  const response = await owner.context.request.get(new URL(href, origin).href);
  assert.deepEqual(await response.body(), await readFile(fixture));
  await entry.screenshot({
    path: join(screenshotDir, "web-document-chain.png"),
  });
  await page.getByText("Review policy", { exact: true }).click();
  async function configure(route, reviewer) {
    await page.getByLabel("Apply policy to").selectOption(route);
    await btn(page, "Add review step").click();
    await page
      .getByLabel("Reviewer for step 1")
      .selectOption({ label: reviewer });
    await page
      .getByLabel("Policy change reason")
      .fill("Assign " + route + " responsibility");
    await savePolicy(page);
    await page
      .getByText("Office manager · Assign " + route + " responsibility", {
        exact: false,
      })
      .waitFor();
  }
  await configure("initial", "Technical reviewer");
  await configure("revision", "Issue controller");
  const routed = "Fire door schedule";
  for (const [index, user] of [first, last].entries()) {
    const expected = index ? "Issue controller" : "Technical reviewer";
    await register(page);
    await page.getByLabel("Document name", { exact: true }).fill(routed);
    const form = page
      .locator("form")
      .filter({ has: page.getByLabel("Candidate file") });
    await form.getByRole("listitem").filter({ hasText: expected }).waitFor();
    await form.getByLabel("Submission note").fill("Review the door schedule");
    await form
      .getByLabel("Candidate file")
      .setInputFiles(
        index ? "tests/fixtures/coordination-sheets-r2.pdf" : fixture,
      );
    await btn(form, "Submit for review").click();
    const label = routed + " submission " + (index + 1);
    await page
      .getByRole("article", { name: label, exact: true })
      .getByText("Awaiting review", { exact: true })
      .waitFor();
    await register(user.page);
    const pending = user.page.getByRole("article", {
      name: label,
      exact: true,
    });
    await pending
      .getByLabel("Decision", { exact: true })
      .selectOption("approve");
    await pending
      .getByLabel("Decision reason")
      .fill("Accepted the scheduled door revision");
    await btn(pending, "Record decision").click();
    await pending.getByText("Issued", { exact: true }).waitFor();
    await pending
      .getByText(
        "Submitted under policy revision 1 · " +
          (index ? "Subsequent revisions" : "First issue"),
      )
      .waitFor();
    if (index)
      await pending.screenshot({
        path: join(screenshotDir, "web-conditional-review.png"),
      });
  }
  console.log(
    "PASS: three manager sessions, ordered issuance, deadlines, first issue and subsequent revision routes.",
  );
} finally {
  await browser.close();
}
