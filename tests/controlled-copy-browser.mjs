import { chromium } from "playwright-core";
import assert from "node:assert/strict";
import { randomUUID, randomBytes, createHash } from "node:crypto";
import { readFile } from "node:fs/promises";

const origin = process.env.WEB_TEST_ORIGIN ?? "http://127.0.0.1:3210";
assert.ok(["127.0.0.1", "localhost"].includes(new URL(origin).hostname));
const browser = await chromium.launch({
  channel: process.env.BROWSER_CHANNEL ?? "msedge",
});
try {
  const office = await browser.newContext({ baseURL: origin });
  const field = await browser.newContext({ baseURL: origin });
  async function post(context, path, data) {
    const r = await context.request.post(path, {
      headers: { Origin: origin },
      data,
    });
    assert.ok(r.ok(), path + " returned " + r.status());
    return r.json();
  }
  async function account(ctx, name) {
    return (
      await post(ctx, "/api/auth/sign-up/email", {
        name,
        email: randomUUID() + "@example.test",
        password: randomBytes(24).toString("hex"),
      })
    ).user;
  }
  await account(office, "Document controller");
  const recipient = await account(field, "Site recipient");
  const company = await post(office, "/v1/companies", {
    name: "Drawing acceptance fixture",
  });
  const project = await post(
    office,
    "/v1/companies/" + company.id + "/projects",
    { name: "Drawing withdrawal" },
  );
  const base = "/v1/projects/" + project.id;
  const inv = await post(office, base + "/invitations", {
    email: recipient.email,
    role: "engineer",
  });
  await post(field, "/v1/join", { code: inv.code });
  const expected = await readFile("tests/fixtures/coordination-sheets.pdf");
  const document = await post(office, base + "/documents", {
    name: "Field issue",
    expectedRevision: 0,
    audience: "project",
    pdf: expected.toString("base64"),
  });
  const path = base + "/documents/controlled-distributions";
  const copy = await post(office, path, {
    operation: randomUUID(),
    documentId: document.id,
    documentRevision: 1,
    copySeries: "CC-FIELD",
    purpose: "work_instruction",
    instruction: "Check the revised opening.",
    acknowledgeBy: "2027-06-21",
    recipients: [recipient.id],
  });
  const page = await field.newPage();
  await page.goto(origin);
  await page.getByRole("button", { name: "Drawings", exact: true }).click();
  const card = page.getByRole("article", { name: "Controlled copy CC-FIELD" });
  const link = card.getByRole("link", {
    name: "Download active controlled copy",
  });
  try {
    await link.waitFor();
  } catch (error) {
    const register = await field.request.get(base + "/documents/repository");
    const state = register.ok() ? await register.json() : null;
    console.error(
      "Field repository",
      register.status(),
      "issues",
      state?.distributions?.length,
      "visibility",
      await page.evaluate(() => document.visibilityState),
      "alerts",
      await page.getByRole("alert").allTextContents(),
    );
    throw error;
  }
  const delivery = await field.request.get(await link.getAttribute("href"));
  assert.equal(delivery.status(), 200, (await delivery.text()).slice(0, 100));
  assert.match(delivery.headers()["content-disposition"] ?? "", /attachment/);
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    link.click(),
  ]);
  const bytes = [];
  for await (const chunk of await download.createReadStream())
    bytes.push(chunk);
  assert.deepEqual(Buffer.concat(bytes), expected);
  const controlledPage = path + "/" + copy.id + "/file/pages/2";
  const preview = await field.request.get(controlledPage);
  assert.equal(preview.status(), 200);
  const historicalPage = await field.request.get(
    base + "/documents/" + document.id + "/1/pages/2",
  );
  assert.equal(historicalPage.status(), 200);
  assert.deepEqual(await preview.body(), await historicalPage.body());
  await card
    .getByRole("button", { name: "Confirm controlled receipt" })
    .click();
  await page.getByText("Controlled copy read receipt recorded.").waitFor();
  const repo = await (
    await office.request.get(base + "/documents/repository")
  ).json();
  assert.equal(
    repo.recipients[0].verified_digest,
    createHash("sha256").update(expected).digest("hex"),
  );
  await post(office, path + "/" + copy.id + "/withdraw", {
    operation: randomUUID(),
    reason: "Office recalled field copy",
  });
  await card
    .getByText("Withdrawn (Office recalled field copy)")
    .waitFor({ timeout: 35000 });
  await page.reload();
  await card.getByText("Withdrawn (Office recalled field copy)").waitFor();
  assert.equal(await link.count(), 0);
  assert.equal(await card.getByText("Check the revised opening.").count(), 0);
  assert.equal(
    (await field.request.get(path + "/" + copy.id + "/file")).status(),
    409,
  );
  const history = await field.request.get(
    base + "/documents/" + document.id + "/1",
  );
  assert.equal(history.status(), 200);
  assert.deepEqual(await history.body(), expected);
  assert.equal((await field.request.get(controlledPage)).status(), 409);
  const status = await field.request.get(
    base + "/documents/" + document.id + "/1/work-instruction-check",
  );
  assert.equal((await status.json()).usableAsWorkInstruction, false);
  console.log(
    "PASS: named field download, exact receipt digest, withdrawal, denial of subsequent controlled delivery and authorized archival read.",
  );
} finally {
  await browser.close();
}
