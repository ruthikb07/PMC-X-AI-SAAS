import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomUUID, randomBytes } from "node:crypto";
import { unlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import ExcelJS from "exceljs";
import { chromium } from "playwright-core";
import { imageFixture } from "./image.mjs";

const origin = process.env.WEB_TEST_ORIGIN ?? "http://127.0.0.1:3210";
assert.ok(["127.0.0.1", "localhost"].includes(new URL(origin).hostname));
const browser = await chromium.launch({
  channel: process.env.BROWSER_CHANNEL ?? "msedge",
});
try {
  const owner = await browser.newContext({
    baseURL: origin,
    extraHTTPHeaders: { "x-gcp-connecting-ip": "198.51.100.220" },
  });
  const reviewer = await browser.newContext({
    baseURL: origin,
    extraHTTPHeaders: { "x-gcp-connecting-ip": "198.51.100.221" },
  });
  async function post(actor, path, data) {
    const response = await actor.request.post(path, {
      headers: { Origin: origin },
      data,
    });
    assert.ok(response.ok(), path + " returned " + response.status());
    return response.json();
  }
  async function register(actor, name) {
    const email = randomUUID() + "@example.test";
    await post(actor, "/api/auth/sign-up/email", {
      email,
      name,
      password: randomBytes(24).toString("hex"),
    });
    return email;
  }
  await register(owner, "Budget test owner");
  const reviewerEmail = await register(reviewer, "Budget test reviewer");
  const co = await post(owner, "/v1/companies", {
    name: "Budget acceptance fixture",
  });
  const project = await post(owner, "/v1/companies/" + co.id + "/projects", {
    name: "Budget pending",
  });
  const base = "/v1/projects/" + project.id;
  const invite = await post(owner, base + "/invitations", {
    email: reviewerEmail,
    role: "manager",
  });
  await post(reviewer, "/v1/join", { code: invite.code });
  const document = await post(owner, base + "/documents", {
    name: "Site receipt",
    audience: "project",
    expectedRevision: 0,
    image: imageFixture("png", 101),
  });
  await post(owner, base + "/cost-codes", {
    operation: randomUUID(),
    code: "SITE",
    name: "Site costs",
    description: "Project costs",
    active: true,
    expectedRevision: 0,
  });
  const expense = await post(owner, base + "/expenditures", {
    operation: randomUUID(),
    reference: "EXP-01",
    incurredOn: new Date().toISOString().slice(0, 10),
    currency: "INR",
    amount: "132.75",
    code: "SITE",
    codeRevision: 1,
    document: document.id,
    documentRevision: 1,
    basis: "Site receipt",
    sourceKind: null,
    sourceId: null,
  });
  await post(reviewer, base + "/expenditures/" + expense.id + "/events", {
    operation: randomUUID(),
    expectedVersion: 0,
    action: "post",
    reason: "Receipt checked",
  });
  const page = await owner.newPage();
  await page.goto(origin);
  await page.getByRole("button", { name: "All tools", exact: true }).click();
  await page
    .getByRole("button", { name: "Control tower", exact: true })
    .click();
  await page.reload();
  const cells = page
    .getByRole("table", { name: "Control tower currency totals" })
    .getByRole("row")
    .filter({ hasText: "INR" })
    .getByRole("cell");
  await cells.first().waitFor();
  assert.deepEqual((await cells.allTextContents()).slice(0, 5), [
    "INR",
    "Unavailable",
    "0.00",
    "132.75",
    "Unavailable",
  ]);
  const cash = page.getByRole("figure", { name: "INR cash position" });
  await cash.waitFor({ timeout: 5000 });
  assert.match(await cash.innerText(), /Cleared outflows\s+0\.00/);
  const payment = await post(
    owner,
    base + "/expenditures/" + expense.id + "/payments",
    {
      operation: randomUUID(),
      reference: "BANK-SITE-01",
      settledOn: new Date().toISOString().slice(0, 10),
      amount: "62.25",
      document: document.id,
      documentRevision: 1,
    },
  );
  await post(
    reviewer,
    base + "/expenditures/payments/" + payment.id + "/events",
    {
      operation: randomUUID(),
      expectedVersion: 0,
      action: "clear",
      reason: "Bank payment verified",
    },
  );
  await page.reload();
  await cash.getByText("62.25", { exact: true }).waitFor();
  assert.match(await cash.innerText(), /Cleared outflows\s+62\.25/);
  const download = await owner.request.get(base + "/control-tower/export.xlsx");
  assert.equal(download.status(), 200);
  const book = new ExcelJS.Workbook();
  await book.xlsx.load(await download.body());
  const row = book.getWorksheet("Currency Totals").getRow(2);
  assert.deepEqual(
    [2, 4, 5].map((column) => row.getCell(column).value),
    [null, 132.75, null],
  );
  const pdf = await owner.request.get(base + "/control-tower/export.pdf");
  assert.equal(pdf.status(), 200);
  const file = join(tmpdir(), randomUUID() + ".pdf");
  await writeFile(file, await pdf.body());
  try {
    const java = process.env.JAVA_HOME
      ? join(process.env.JAVA_HOME, "bin", "java")
      : process.platform === "win32"
        ? resolve(".local/toolchains/jdk-21/bin/java.exe")
        : "java";
    const jar = resolve(
      process.env.COS_PDF_RUNTIME ?? ".local/pdf-renderer",
      "pdfbox-app-3.0.8.jar",
    );
    const report = execFileSync(
      java,
      ["-jar", jar, "export:text", "-console", "-i=" + file],
      { encoding: "utf8", windowsHide: true },
    ).replace(/\s+/g, " ");
    assert.match(
      report,
      /Budget: Unavailable \| Committed: 0\.00 \| Actual: 132\.75 \| Budget Var: Unavailable/,
    );
  } finally {
    await unlink(file);
  }
  console.log(
    "Edge after reload, Excel cell values and PDF report text passed.",
  );
} finally {
  await browser.close();
}
