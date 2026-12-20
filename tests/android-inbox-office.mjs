import { chromium } from "playwright-core";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
const parts = [];
for await (const piece of process.stdin) parts.push(piece);
const { email, password } = JSON.parse(Buffer.concat(parts).toString("utf8"));
const origin = process.env.WEB_TEST_ORIGIN ?? "http://127.0.0.1:3210";
if (!["127.0.0.1", "localhost"].includes(new URL(origin).hostname))
  throw Error("Local test origin required.");
const browser = await chromium.launch({ channel: "msedge", headless: true });
try {
  const context = await browser.newContext();
  assert.ok(
    (
      await context.request.post(origin + "/api/auth/sign-in/email", {
        headers: { Origin: origin },
        data: { email, password },
      })
    ).ok(),
  );
  const page = await context.newPage();
  await page.goto(origin);
  const tools = page.getByRole("button", { name: /^(All tools|Simple menu)$/ });
  await tools.waitFor();
  if ((await tools.getAttribute("aria-expanded")) === "false")
    await tools.click();
  await page
    .getByRole("button", { name: "Workflow inbox", exact: true })
    .click();
  const notice = page.getByRole("article", {
    name: "Document issued · Site access sheets",
  });
  await notice.getByRole("button", { name: "Open submission" }).click();
  const entry = page.getByRole("article", {
    name: "Site access sheets submission 1",
  });
  await entry
    .getByText("Review decision · Both access sheets checked", { exact: true })
    .waitFor();
  const href = await entry
    .getByRole("link", { name: "Download issued revision 1" })
    .getAttribute("href");
  assert.deepEqual(
    await (await context.request.get(new URL(href, origin).href)).body(),
    await readFile("tests/fixtures/coordination-sheets.pdf"),
  );
} finally {
  await browser.close();
}
