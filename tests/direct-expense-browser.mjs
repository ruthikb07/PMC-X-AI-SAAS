import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { chromium } from "playwright-core";
import { imageFixture } from "./image.mjs";

const origin = process.env.WEB_TEST_ORIGIN ?? "http://127.0.0.1:3210";
assert.ok(["127.0.0.1", "localhost"].includes(new URL(origin).hostname));
const browser = await chromium.launch({
  channel: process.env.BROWSER_CHANNEL ?? "msedge",
  headless: true,
});
const post = async (path, body, token) => {
  const response = await fetch(origin + path, {
    method: "POST",
    headers: {
      Origin: origin,
      "Content-Type": "application/json",
      ...(token ? { Authorization: "Bearer " + token } : {}),
    },
    body: JSON.stringify(body),
  });
  assert.ok(response.ok, path + " returned " + response.status);
  return {
    data: await response.json(),
    token: response.headers.get("set-auth-token"),
  };
};
const btn = (view, name) => view.getByRole("button", { name, exact: true });
const ref = "DIRECT-TEST";
const register = async (name) => {
  const email = randomUUID() + "@example.test",
    password = randomBytes(24).toString("hex");
  const { token } = await post("/api/auth/sign-up/email", {
    name,
    email,
    password,
  });
  assert.ok(token, "Development account token");
  const page = await browser.newPage();
  page.setDefaultTimeout(15000);
  await page.goto(origin);
  await page.getByLabel("Email", { exact: true }).fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await btn(page, "Sign in").click();
  await page
    .getByRole("button", { name: "Sign out", exact: true })
    .first()
    .waitFor({ state: "attached" });
  return { token, email, page };
};
try {
  const owner = await register("Settlement Preparer"),
    reviewer = await register("Settlement Reviewer");
  const { data: company } = await post(
    "/v1/companies",
    { name: "Local Settlement QA" },
    owner.token,
  );
  const { data: project } = await post(
    "/v1/companies/" + company.id + "/projects",
    { name: "Settlement Timing" },
    owner.token,
  );
  const base = "/v1/projects/" + project.id;
  const { data: invite } = await post(
    base + "/invitations",
    { role: "manager", email: reviewer.email },
    owner.token,
  );
  await post("/v1/join", { code: invite.code }, reviewer.token);
  await post(
    base + "/cost-codes",
    {
      operation: randomUUID(),
      code: "SITE",
      name: "Site costs",
      description: "Local test",
      active: true,
      expectedRevision: 0,
    },
    owner.token,
  );
  const { data: doc } = await post(
    base + "/documents",
    {
      name: "Bank statement",
      expectedRevision: 0,
      audience: "procurement",
      image: imageFixture("png", 29),
    },
    owner.token,
  );
  const { data: expense } = await post(
    base + "/expenditures",
    {
      operation: randomUUID(),
      reference: ref,
      incurredOn: "2020-01-31",
      currency: "INR",
      amount: "50.00",
      code: "SITE",
      codeRevision: 1,
      document: doc.id,
      documentRevision: 1,
      basis: "Site expense",
      sourceKind: null,
      sourceId: null,
    },
    owner.token,
  );
  await post(
    base + "/expenditures/" + expense.id + "/events",
    {
      operation: randomUUID(),
      expectedVersion: 0,
      action: "post",
      reason: "Reviewed site cost",
    },
    reviewer.token,
  );

  for (const { page } of [owner, reviewer]) {
    await page.reload();
    await page.getByRole("button", { name: "All tools", exact: true }).click();
    await btn(page, "Expenditure").click();
  }
  const card = (page) => page.getByRole("article", { name: ref, exact: true });
  const open = async (page) => {
    const summary = card(page).getByText("Bank settlements for " + ref, {
      exact: true,
    });
    await summary.click();
  };
  await open(owner.page);
  await card(owner.page)
    .getByText("Awaiting cleared payment · INR 50.00")
    .waitFor();
  await card(owner.page)
    .getByLabel("Bank reference", { exact: true })
    .fill("BANK-FEB-01");
  await card(owner.page).getByLabel("Bank settlement date").fill("2020-02-01");
  await card(owner.page).getByLabel("Settlement amount (INR)").fill("20.00");
  await card(owner.page)
    .getByLabel("Bank evidence")
    .selectOption(doc.id + "/1");
  await btn(card(owner.page), "Submit bank settlement").click();
  await card(owner.page).getByText("BANK-FEB-01 · recorded").waitFor();
  assert.equal(
    await btn(card(owner.page), "Record settlement decision").count(),
    0,
  );
  await btn(reviewer.page, "Refresh expenditure").click();
  await open(reviewer.page);
  await card(reviewer.page).getByText("BANK-FEB-01 · recorded").waitFor();
  const reviewForm = card(reviewer.page).getByRole("group", {
    name: "Review bank settlement",
  });
  await reviewForm.waitFor();
  await reviewForm.getByRole("combobox").selectOption("clear");
  await card(reviewer.page)
    .getByLabel("Settlement review reason")
    .fill("Bank line matched to expense");
  await btn(card(reviewer.page), "Record settlement decision").click();
  await card(reviewer.page).getByText("BANK-FEB-01 · cleared").waitFor();
  await owner.page.reload();
  await btn(owner.page, "Expenditure").click();
  await open(owner.page);
  await card(owner.page)
    .getByText("Awaiting cleared payment · INR 30.00")
    .waitFor();
  await card(owner.page)
    .getByText(/Settlement Reviewer.*Bank line matched to expense/)
    .waitFor();
  const evidence = card(owner.page).getByRole("link", {
    name: "Bank evidence · Revision 1",
  });
  assert.equal(
    (
      await owner.page.request.get(
        new URL(await evidence.getAttribute("href"), origin).href,
      )
    ).status(),
    200,
  );
  if (process.env.SETTLEMENT_SCREENSHOT) {
    await card(owner.page).screenshot({
      path: process.env.SETTLEMENT_SCREENSHOT,
    });
  }
  await btn(owner.page, "Cash flow").click();
  await btn(owner.page, "Show sources for 2020-02 INR").click();
  const bankRow = owner.page.getByRole("row").filter({
    has: owner.page.getByRole("rowheader", { name: "BANK-FEB-01" }),
  });
  await bankRow.getByText("2020-02-01", { exact: true }).waitFor();
  await bankRow.getByText("INR 20.00", { exact: true }).waitFor();
  console.log(
    "Direct expense browser acceptance passed: two managers, partial bank settlement, evidence, date and persisted balance.",
  );
} finally {
  await browser.close();
}
