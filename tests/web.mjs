import { checkVariationBrowser } from "./variation-browser.mjs";
import { checkPaymentCertificationBrowser } from "./payment-certificate-browser.mjs";
import { checkPaymentDisbursementBrowser } from "./payment-disbursement-browser.mjs";
import { checkExportBrowser } from "./export-browser.mjs";
import { checkReceivablesBrowser } from "./receivables-browser.mjs";
import { checkCustomerReceiptsBrowser } from "./customer-receipts-browser.mjs";
import { checkPhase4Browser } from "./phase4-browser.mjs";
import { checkPhase5Browser } from "./phase5-browser.mjs";
import { checkPhase6Browser } from "./phase6-browser.mjs";
import { checkPhase9Browser } from "./phase9-browser.mjs";
import { checkPhase10Browser } from "./phase10-browser.mjs";
import { checkPhase11Browser } from "./phase11-browser.mjs";
import { checkPhase12Browser } from "./phase12-browser.mjs";
import { checkPhase15Browser } from "./phase15-browser.mjs";
import { chromium } from "playwright-core";
import assert from "node:assert/strict";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { mkdir } from "node:fs/promises";
import { imageFixture } from "./image.mjs";
import { account as browserAccount, post } from "./office-browser.mjs";
import { inspectWork } from "./inspection-browser.mjs";
import { checkFieldDefect } from "./defect-browser.mjs";
import { checkSnagWalkdown } from "./snag-browser.mjs";
import { checkSafetyObservation } from "./safety-browser.mjs";
import { checkPdfPages } from "./pdf-browser.mjs";
import { checkWarrantyBrowser } from "./warranty-browser.mjs";
import { checkAsBuiltPack } from "./as-built-browser.mjs";
import { checkCompletionBrowser } from "./closeout-browser.mjs";
import { checkFinalWalkdown } from "./final-inspection-browser.mjs";
import { checkCertificateBrowser } from "./certificate-browser.mjs";
import { checkCostClassification } from "./cost-code-browser.mjs";
import { checkRateAnalysis } from "./rate-analysis-browser.mjs";
import { checkBudgetBrowser } from "./project-budget-browser.mjs";
import { checkExpenditureBrowser } from "./expenditure-browser.mjs";
import { checkDocumentApprovalBrowser } from "./document-approval-browser.mjs";
import { checkDocumentSearch } from "./document-search-browser.mjs";
import { checkMeeting } from "./meeting-browser.mjs";
import { checkTransmittal } from "./transmittal-browser.mjs";
import { checkSubmittal } from "./submittal-browser.mjs";
import { checkRfi } from "./rfi-browser.mjs";
import { checkPermit } from "./permit-browser.mjs";
import { checkIncident } from "./incident-browser.mjs";
import { checkMaterialTest } from "./material-test-browser.mjs";
import { checkNonconformance } from "./nonconformance-browser.mjs";
import { checkCorrectiveAction } from "./corrective-browser.mjs";
const origin = process.env.WEB_TEST_ORIGIN ?? "http://127.0.0.1:3210";
if (!["127.0.0.1", "localhost"].includes(new URL(origin).hostname))
  throw Error("Use a disposable local workspace.");
const browser = await chromium.launch({
  channel: process.env.BROWSER_CHANNEL ?? "msedge",
  headless: true,
});
const page = await browser.newPage({
  viewport: { width: 1440, height: 920 },
  deviceScaleFactor: 1,
});
const errors = [];
page.on("pageerror", (e) => errors.push(e.message));
page.setDefaultTimeout(10000);
const unique = randomBytes(7).toString("hex"),
  owner = "manager-" + unique + "@example.test",
  engineer = "field-" + unique + "@example.test";
const password = randomBytes(24).toString("hex"),
  button = (label) => page.getByRole("button", { name: label, exact: true });
const fill = (label, value) =>
  page.getByLabel(label, { exact: true }).fill(value);
const choose = (label, value) =>
  page.getByLabel(label, { exact: true }).selectOption({ label: value });
try {
  const health = await fetch(origin + "/v1/health", {
    signal: AbortSignal.timeout(45000),
  });
  assert.equal(
    health.status,
    200,
    "Local web and database health before browser acceptance",
  );
  await page.goto(origin);
  await button("Create an account").click();
  await fill("Full name", "Asha Shah");
  await fill("Email", owner);
  await fill("Password", password);
  await button("Create account").click();
  await fill("Company name", "Field Trial Construction");
  await button("Create company").click();
  await choose("Company", "Field Trial Construction");
  await fill("Project name", "Harbour Works");
  await button("Create project").click();
  await fill("Invitee email", engineer);
  await button("Create invitation").click();
  const code = await page.locator("code").textContent();
  async function field(path, body, token) {
    const res = await fetch(origin + path, {
      method: body ? "POST" : "GET",
      headers: {
        Origin: origin,
        "Content-Type": "application/json",
        ...(token ? { Authorization: "Bearer " + token } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    if (!res.ok)
      throw Error(
        path + " failed " + res.status + " " + (await res.text()).slice(0, 180),
      );
    return { data: await res.json(), token: res.headers.get("set-auth-token") };
  }
  const engineerPassword = randomBytes(24).toString("hex");
  const f = await field("/api/auth/sign-up/email", {
    name: "Ravi Kumar",
    email: engineer,
    password: engineerPassword,
  });
  const token = f.token;
  const { data: project } = await field("/v1/join", { code }, token);
  await button("Refresh members").click();
  await fill("Location name", "North pier");
  await button("Add location").click();
  await page
    .getByLabel("Location", { exact: true })
    .getByRole("option", { name: "North pier", exact: true })
    .waitFor({ state: "attached", timeout: 45000 });
  await fill("Package name", "Substructure");
  await button("Add package").click();
  await page
    .getByLabel("Package", { exact: true })
    .getByRole("option", { name: "Substructure", exact: true })
    .waitFor({ state: "attached", timeout: 45000 });
  async function assign(name, planned, unit) {
    await fill("Task name", name);
    await choose("Engineer", "Ravi Kumar");
    await choose("Location", "North pier");
    await choose("Package", "Substructure");
    await fill("Planned quantity", planned);
    await choose("Unit", unit);
    await fill("Due date", "2026-12-15");
    await button("Assign task").click();
    await page.waitForFunction(
      () => document.querySelector('input[name="planned"]')?.value === "",
    );
  }
  await assign("Place pile cap concrete", "120", "m³");
  await assign("Install starter bars", "1850", "kg");
  await assign("Survey anchor positions", "24", "each");
  const path = "/v1/projects/" + project.id,
    view = (await field(path, null, token)).data;
  const photo = imageFixture();
  async function submit(name, quantity, notes) {
    return field(
      path + "/reports",
      {
        operation: randomUUID(),
        task_id: view.tasks.find((t) => t.name === name).id,
        work_date: "2026-12-06",
        quantity,
        notes,
        photo,
      },
      token,
    );
  }
  await submit(
    "Place pile cap concrete",
    "42.500",
    "North pier · pour record 01",
  );
  await page.reload();
  await page.getByRole("button", { name: "All tools", exact: true }).click();
  await button("Reports").click();
  await page.getByLabel("Decision", { exact: true }).selectOption("approved");
  await button("Record decision").click();
  await page.getByText("approved", { exact: true }).waitFor();
  await page.reload();
  await page.getByRole("heading", { name: "Reports", exact: true }).waitFor();
  await submit("Install starter bars", "280", "Grid B · first delivery fixed");
  await button("Overview").click();
  await page.reload();
  await page.getByText("42.5 / 120 m³", { exact: true }).waitFor();
  const sidebarIcons = await page.evaluate(() =>
    Array.from(document.querySelectorAll("nav button")).map((btn) => ({
      label: btn.textContent?.trim() ?? "",
      icon: btn.querySelector("i")?.textContent?.trim() ?? "",
    })),
  );
  assert.equal(sidebarIcons.length, 72);
  assert.ok(
    sidebarIcons.every((entry) => entry.icon && entry.icon !== "undefined"),
    "Every sidebar button must render a valid icon",
  );
  await mkdir("docs/design", { recursive: true });
  await page.screenshot({
    path: "docs/design/web-overview.png",
    fullPage: true,
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({ path: "docs/design/web-narrow.png", fullPage: true });
  assert.equal(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
    true,
    "Horizontal overflow",
  );
  await button("Activity").click();
  await page.getByText("report approved", { exact: true }).waitFor();
  await page.reload();
  await page.getByRole("heading", { name: "Activity", exact: true }).waitFor();
  await page.getByText("report approved", { exact: true }).waitFor();
  await button("Project Time Machine").click();
  const approvedHistory = page.getByRole("article", {
    name: "Place pile cap concrete · approved",
    exact: true,
  });
  await approvedHistory.getByText("Evidence and decision times").click();
  await approvedHistory.getByRole("button", { name: /^Submission/ }).click();
  const pendingHistory = page.getByRole("article", {
    name: "Place pile cap concrete · submitted",
    exact: true,
  });
  await pendingHistory.waitFor();
  const historyTable = page.getByRole("table", {
    name: "Approved field quantities at snapshot",
  });
  await historyTable.getByText("0.000 m³", { exact: true }).waitFor();
  const historyPhoto = await pendingHistory
    .getByRole("link", { name: "Original site photograph" })
    .getAttribute("href");
  const historyBytes = await page.request.get(
    new URL(historyPhoto, origin).href,
  );
  assert.equal(historyBytes.status(), 200);
  assert.equal((await historyBytes.body()).toString("base64"), photo);
  await button("View latest").click();
  await approvedHistory.waitFor();
  await historyTable.getByText("42.500 m³", { exact: true }).waitFor();
  assert.ok(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  );
  await page
    .getByRole("heading", { name: "Recorded project history", exact: true })
    .locator("..")
    .screenshot({ path: "docs/design/web-field-history.png" });
  const [boqResponse] = await Promise.all([
    page.waitForResponse(
      (r) =>
        r.request().method() === "GET" &&
        new URL(r.url()).pathname === "/v1/projects/" + project.id + "/boq",
      { timeout: 45000 },
    ),
    button("Commercial").click(),
  ]);
  assert.equal(
    boqResponse.status(),
    200,
    "Load the authenticated BOQ register before selecting its currency",
  );
  await choose("BOQ currency", "INR");
  await fill("Item code", "F-01");
  await fill("Description", "Footing excavation");
  await fill("Unit", "m³");
  await fill("Quantity", "1.375");
  await fill("Unit rate", "100.0400");
  await button("Save BOQ revision").click();
  await page
    .getByText("Recorded total · INR 137.56", { exact: true })
    .waitFor();
  await button("Approve baseline").click();
  await page
    .getByRole("alert")
    .filter({
      hasText: "Another authorized manager must approve this BOQ revision.",
    })
    .waitFor();
  const boqApprover = await browserAccount(browser, "BOQ approver");
  try {
    const invitation = await post(page.context(), path + "/invitations", {
      email: boqApprover.email,
      role: "manager",
    });
    await post(boqApprover.context, "/v1/join", { code: invitation.code });
    await boqApprover.page.goto(origin);
    await boqApprover.page
      .getByRole("button", { name: "All tools", exact: true })
      .click();
    await boqApprover.page
      .getByRole("button", { name: "Commercial", exact: true })
      .click();
    await boqApprover.page
      .getByRole("button", { name: "Approve baseline", exact: true })
      .click();
    await boqApprover.page
      .getByText("Approved baseline · Revision 1 · INR 137.56", { exact: true })
      .waitFor();
    const session = await boqApprover.context.request.get(
      origin + "/api/auth/get-session",
    );
    assert.equal(session.status(), 200);
    const { user } = await session.json();
    await post(page.context(), path + "/members/" + user.id + "/revoke", {});
  } finally {
    await boqApprover.context.close();
  }
  await page.reload();
  await button("Commercial").click();
  await page
    .getByText("Approved baseline · Revision 1 · INR 137.56", { exact: true })
    .waitFor();
  await checkCostClassification(page);
  await checkRateAnalysis(page);
  await fill("Quantity", "2");
  await button("Save BOQ revision").click();
  await page
    .getByText("Recorded total · INR 200.08", { exact: true })
    .waitFor();
  await page.reload();
  await button("Commercial").click();
  await page.getByLabel("BOQ revision", { exact: true }).selectOption("1");
  await page
    .getByText("Recorded total · INR 137.56", { exact: true })
    .waitFor();
  await page
    .getByRole("table", { name: "Saved BOQ items" })
    .getByRole("cell", { name: "137.56", exact: true })
    .waitFor();
  assert.equal(await button("Save BOQ revision").count(), 0);
  await page.setViewportSize({ width: 1440, height: 920 });
  await page.screenshot({ path: "docs/design/web-boq.png", fullPage: true });
  await page.getByLabel("BOQ revision", { exact: true }).selectOption("2");
  await page.getByText("Import BOQ from CSV", { exact: true }).click();
  const upload = page.getByLabel("BOQ CSV file", { exact: true });
  const csvHead = "code,description,unit,quantity,rate\r\n";
  await upload.setInputFiles({
    name: "invalid.csv",
    mimeType: "text/csv",
    buffer: Buffer.from(csvHead + "A,Fence,m,0,2"),
  });
  await page
    .getByRole("alert")
    .filter({ hasText: "CSV line 2: check quantity" })
    .waitFor();
  await upload.setInputFiles({
    name: "takeoff.csv",
    mimeType: "text/csv",
    buffer: Buffer.from(
      csvHead + 'EW,"Excavate, south",m³,2.125,100.50\r\nSF,Formwork,m²,2,50',
    ),
  });
  await page.getByText("2 items · INR 313.56", { exact: true }).waitFor();
  await page
    .getByRole("table", { name: "CSV preview" })
    .scrollIntoViewIfNeeded();
  await page.screenshot({
    path: "docs/design/web-boq-import.png",
    fullPage: true,
  });
  await button("Import as revision 3").click();
  await page
    .getByText("Recorded total · INR 313.56", { exact: true })
    .waitFor();
  await page.reload();
  await button("Commercial").click();
  await page
    .getByText("Approved baseline · Revision 1 · INR 137.56", { exact: true })
    .waitFor();
  assert.equal(
    await page.getByLabel("Description", { exact: true }).first().inputValue(),
    "Excavate, south",
  );
  assert.deepEqual(errors, []);
  const engineerPage = await browser.newPage();
  try {
    await engineerPage.goto(origin);
    await engineerPage.getByLabel("Email", { exact: true }).fill(engineer);
    await engineerPage
      .getByLabel("Password", { exact: true })
      .fill(engineerPassword);
    await engineerPage
      .getByRole("button", { name: "Sign in", exact: true })
      .click();
    await engineerPage
      .getByRole("button", { name: "All tools", exact: true })
      .click();
    await inspectWork(page, engineerPage);
    await checkFieldDefect(page, engineerPage);
    await checkSnagWalkdown(page, engineerPage);
    await checkSafetyObservation(page, engineerPage);
    await checkIncident(page, engineerPage);
    await checkPermit(page, engineerPage);
    await checkRfi(page, engineerPage, path);
    await checkSubmittal(page, engineerPage, path);
    await checkTransmittal(page, engineerPage);
    await checkAsBuiltPack(page, engineerPage);
    await checkCompletionBrowser(page, engineerPage);
    await checkMeeting(page, engineerPage);
    await checkDocumentSearch(page, engineerPage, path);
    await checkPdfPages(page, engineerPage);
    await checkWarrantyBrowser(page, engineerPage);
    await checkFinalWalkdown(page, engineerPage);
    await checkCertificateBrowser(page, engineerPage);
    await engineerPage
      .getByRole("button", { name: "Measurements", exact: true })
      .click();
    await engineerPage
      .getByLabel("Approved site report", { exact: true })
      .selectOption({ index: 1 });
    await engineerPage
      .getByLabel("BOQ item", { exact: true })
      .selectOption("F-01");
    await engineerPage
      .getByLabel("Measured quantity", { exact: true })
      .fill("1.125");
    await engineerPage
      .getByLabel("Measurement particulars", { exact: true })
      .fill("Pier N1 · 1.50 × 0.75 × 1.00 m");
    await engineerPage
      .getByRole("button", { name: "Submit measurement", exact: true })
      .click();
    await engineerPage.getByText("submitted", { exact: true }).waitFor();
    await button("Measurements").click();
    await page
      .getByLabel("Measurement decision", { exact: true })
      .selectOption("approved");
    await button("Record measurement decision").click();
    await page.getByText("approved", { exact: true }).waitFor();
    await engineerPage.reload();
    await engineerPage
      .getByRole("button", { name: "Measurements", exact: true })
      .click();
    await engineerPage.getByText("approved", { exact: true }).waitFor();
    await page.screenshot({
      path: "docs/design/web-measurement.png",
      fullPage: true,
    });
  } finally {
    await engineerPage.close();
  }
  await button("Contractors").click();
  await page.getByLabel("Contractor code").fill("CW-01");
  await page.getByLabel("Contractor name").fill("North Civil");
  await page.getByLabel("Trade", { exact: true }).fill("Earthworks");
  await button("Save contractor profile").click();
  await page.getByText("Recorded revision 1.", { exact: true }).waitFor();
  await page.getByLabel("Contractor status").selectOption("inactive");
  await button("Save contractor profile").click();
  await page.getByText("Recorded revision 2.", { exact: true }).waitFor();
  await page.reload();
  await button("Contractors").click();
  await button("CW-01 · North Civil").click();
  await page
    .getByText(/Revision 2 · North Civil · Earthworks · Inactive/)
    .waitFor();
  await page
    .getByText(/Revision 1 · North Civil · Earthworks · Active/)
    .waitFor();
  await page.screenshot({
    path: "docs/design/web-contractors.png",
    fullPage: true,
  });
  await page.getByLabel("Contractor status").selectOption("active");
  await button("Save contractor profile").click();
  await page.getByText("Recorded revision 3.", { exact: true }).waitFor();
  await button("Work orders").click();
  await button("Suppliers").click();
  await page.getByLabel("Supplier code").fill("SUP-01");
  await page.getByLabel("Supplier name").fill("Coastal Supply");
  await page.getByLabel("Supply category", { exact: true }).fill("Earthworks");
  await button("Save supplier profile").click();
  await page.getByText("Recorded revision 1.", { exact: true }).waitFor();
  await page.getByLabel("Supplier status").selectOption("inactive");
  await button("Save supplier profile").click();
  await page.getByText("Recorded revision 2.", { exact: true }).waitFor();
  await page.reload();
  await button("Suppliers").click();
  await button("SUP-01 · Coastal Supply").click();
  await page
    .getByText(/Revision 2 · Coastal Supply · Earthworks · Inactive/)
    .waitFor();
  await page
    .getByText(/Revision 1 · Coastal Supply · Earthworks · Active/)
    .waitFor();
  await page.screenshot({
    path: "docs/design/web-suppliers.png",
    fullPage: true,
  });
  await page.getByLabel("Supplier status").selectOption("active");
  await button("Save supplier profile").click();
  await page.getByText("Recorded revision 3.", { exact: true }).waitFor();
  await button("New supplier").click();
  await fill("Supplier code", "SUP-02");
  await fill("Supplier name", "Union Cement");
  await fill("Supply category", "Cement");
  await button("Save supplier profile").click();
  await page.getByText("Recorded revision 1.", { exact: true }).waitFor();
  await button("Work orders").click();
  await button("Materials").click();
  await button("Register material").click();
  await fill("Material code", "cem-53");
  await fill("Stock unit", "bag");
  await fill("Material name", "53-grade cement");
  await fill("Material category", "Binders");
  await fill("Specification", "50 kg sealed bag");
  await button("Save material").click();
  await page.getByText("Material revision 1 saved.", { exact: true }).waitFor();
  await button("Revise material").click();
  assert.equal(
    await page
      .getByLabel("Stock unit", { exact: true })
      .getAttribute("readonly"),
    "",
  );
  await page.getByLabel("Material status").selectOption("false");
  await button("Save material").click();
  await page.getByText("Material revision 2 saved.", { exact: true }).waitFor();
  await page.reload();
  await button("Materials").click();
  await fill("Find material", "cem-53");
  await button("CEM-53 · 53-grade cement").click();
  await page
    .getByRole("heading", { name: "Revision 2 · 53-grade cement · Inactive" })
    .waitFor();
  await page
    .getByRole("heading", { name: "Revision 1 · 53-grade cement · Active" })
    .waitFor();
  await page.screenshot({
    path: "docs/design/web-material-register.png",
    fullPage: true,
  });
  await button("Revise material").click();
  await page.getByLabel("Material status").selectOption("true");
  await button("Save material").click();
  await page.getByText("Material revision 3 saved.", { exact: true }).waitFor();
  await button("Requisitions").click();
  await button("New requisition").click();
  await choose("Work package", "Substructure");
  await fill(
    "Required by",
    new Date(Date.now() + 14 * 86400000).toISOString().slice(0, 10),
  );
  await fill("Reason for request", "North pier pour");
  await fill("Quantity for CEM-53", "18.5");
  await button("Submit requisition").click();
  await page
    .getByText("MR-1 · Revision 1 · submitted", { exact: true })
    .waitFor();
  await button("Work orders").click();
  await button("Draft work order").click();
  await fill("Order reference", "WO-001");
  await choose("Contractor", "North Civil");
  await choose("Contract work package", "Substructure");
  await fill("Scope of work", "North pier footing excavation");
  await page.getByLabel("BOQ item", { exact: true }).selectOption("F-01");
  await fill("Order quantity", "1.125");
  await fill("Contract unit rate (INR)", "95.125");
  await page.getByLabel("Record contract withholding terms").check();
  await fill("Retention on gross (%)", "10");
  await fill("Maximum retained (INR, optional)", "8.00");
  await fill("Agreed deduction after retention (%)", "2");
  await fill(
    "Contract clause and deduction purpose",
    "Clause 7 · agreed site facilities",
  );
  await button("Save work order draft").click();
  await page.getByText("WO-001 · draft", { exact: true }).waitFor();
  await page.getByText("No commitments issued.", { exact: true }).waitFor();
  await page.getByText("Review WO-001", { exact: true }).click();
  await choose("Order decision", "Issue commitment");
  await button("Record order decision").click();
  await page.getByText("INR 107.02 committed", { exact: true }).waitFor();
  await page.reload();
  await button("Work orders").click();
  await page.getByText("WO-001 · issued", { exact: true }).waitFor();
  await page
    .getByRole("table", { name: "WO-001 terms" })
    .getByText("95.1250", { exact: true })
    .waitFor();
  await page.screenshot({
    path: "docs/design/web-work-order.png",
    fullPage: true,
  });
  await button("Contractor bills").click();
  await choose("Issued work order", "WO-001 · North Civil");
  await fill("Bill reference", "RA-001");
  await fill(
    "Allocation basis",
    "North Civil performed the north pier footing excavation measured by Ravi.",
  );
  await fill("Quantity to bill", "1.125");
  await button("Preview bill valuation").click();
  await page.getByText("Net valuation · INR 97.04", { exact: true }).waitFor();
  await button("Submit bill for review").click();
  await page.getByText("RA-001 · submitted", { exact: true }).waitFor();
  await page
    .getByText("Awaiting a different project manager.", { exact: true })
    .waitFor();
  await button("Project setup").click();
  await fill("Invitee email", engineer);
  await choose("Project role", "Project manager");
  await button("Create invitation").click();
  const managerCode = await page.locator("code").textContent();
  const reviewerContext = await browser.newContext();
  const reviewer = await reviewerContext.newPage();
  try {
    await reviewer.goto(origin);
    await reviewer.getByLabel("Email", { exact: true }).fill(engineer);
    await reviewer
      .getByLabel("Password", { exact: true })
      .fill(engineerPassword);
    await reviewer
      .getByRole("button", { name: "Sign in", exact: true })
      .click();
    await reviewer
      .getByRole("button", { name: "All tools", exact: true })
      .click();
    await reviewer
      .getByRole("button", { name: "Project setup", exact: true })
      .click();
    await reviewer
      .getByLabel("Invitation code", { exact: true })
      .fill(managerCode);
    await reviewer
      .getByRole("button", { name: "Accept invitation", exact: true })
      .click();
    await reviewer
      .getByRole("button", { name: "Work orders", exact: true })
      .click();
    await reviewer.getByText("INR 107.02 committed", { exact: true }).waitFor();
    await checkBudgetBrowser(page, reviewer);
    await checkDocumentApprovalBrowser(page, reviewer);
    await reviewer
      .getByRole("button", { name: "Requisitions", exact: true })
      .click();
    await reviewer.getByLabel("Requisition decision").selectOption("returned");
    await reviewer
      .getByLabel("Review note (required for return)")
      .fill("Allow for the revised pour quantity");
    await reviewer
      .getByRole("button", { name: "Record requisition decision" })
      .click();
    await reviewer
      .getByRole("heading", { name: "MR-1 · Revision 1 · returned" })
      .waitFor();
    await button("Requisitions").click();
    await button("Revise MR-1").click();
    await fill("Quantity for CEM-53", "20");
    await button("Submit requisition").click();
    await page
      .getByRole("heading", { name: "MR-1 · Revision 2 · submitted" })
      .waitFor();
    await reviewer
      .getByRole("button", { name: "Refresh requisitions" })
      .click();
    await reviewer.getByLabel("Requisition decision").selectOption("approved");
    await reviewer
      .getByRole("button", { name: "Record requisition decision" })
      .click();
    await reviewer
      .getByRole("heading", { name: "MR-1 · Revision 2 · approved" })
      .waitFor();
    await reviewer.reload();
    await reviewer
      .getByRole("button", { name: "Requisitions", exact: true })
      .click();
    await reviewer
      .getByRole("table", { name: "MR-1 revision 2 items" })
      .getByText("20.000 bag", { exact: true })
      .waitFor();
    await reviewer
      .getByRole("table", { name: "MR-1 revision 1 items" })
      .getByText("18.500 bag", { exact: true })
      .waitFor();
    await reviewer.screenshot({
      path: "docs/design/web-requisition.png",
      fullPage: true,
    });
    await button("Enquiries").click();
    await choose("Approved requisition", "MR-1 · Revision 2 · North pier pour");
    const quotationDate = new Date(Date.now() + 3 * 86400000)
      .toISOString()
      .slice(0, 10);
    await fill("Quotation due", quotationDate);
    await fill(
      "Quotation instructions",
      "State freight and delivery lead time.",
    );
    await page.getByLabel("SUP-01 · Coastal Supply").check();
    await page.getByLabel(/SUP-02.*Union Cement/).check();
    await button("Issue request for quotation").click();
    await page.getByText("Issued RFQ-1.", { exact: true }).waitFor();
    await page.reload();
    await button("Enquiries").click();
    await page
      .getByRole("table", { name: "RFQ-1 materials" })
      .getByText("20.000 bag", { exact: true })
      .waitFor();
    const downloadEvent = page.waitForEvent("download");
    await button("Download enquiry for SUP-01").click();
    const file = await downloadEvent;
    assert.equal(file.suggestedFilename(), "RFQ-1-SUP-01.txt");
    const parts = [];
    for await (const part of await file.createReadStream()) parts.push(part);
    const terms = Buffer.concat(parts).toString("utf8");
    assert.ok(
      terms.includes("Harbour Works") &&
        terms.includes("50 kg sealed bag") &&
        terms.includes("20.000 bag") &&
        terms.includes("Coastal Supply") &&
        !terms.includes("Union Cement"),
    );
    await page.screenshot({
      path: "docs/design/web-quotation-request.png",
      fullPage: true,
    });
    await button("Open quotation comparison").click();
    await page
      .getByRole("row")
      .filter({ hasText: "Union Cement" })
      .getByText("Awaiting quotation")
      .waitFor();
    await page
      .getByText("Attach a supplier quotation", { exact: true })
      .click();
    await fill("Quotation document name", "Coastal RFQ response");
    await page.getByLabel("Quotation image (JPEG or PNG)").setInputFiles({
      name: "supplier.png",
      mimeType: "image/png",
      buffer: Buffer.from(imageFixture("png", 90), "base64"),
    });
    await button("Save quotation evidence").click();
    await page
      .getByText("Private quotation evidence saved.", { exact: true })
      .waitFor();
    await button("Record offer for SUP-01").click();
    await fill("Supplier quotation reference", "CS-12");
    await choose("Quote currency", "INR");
    await fill("Offer valid until", quotationDate);
    await page
      .getByLabel("Quoted evidence")
      .selectOption({ label: "Coastal RFQ response \u00b7 Revision 1" });
    await fill("Offered quantity for CEM-53", "15.5");
    await fill("Unit rate for CEM-53", "299.125");
    await fill("Quoted freight", "50");
    await fill("Quoted tax amount", "15.25");
    await fill(
      "Delivery and payment terms",
      "Delivery in two days. Payment in thirty days.",
    );
    await button("Save supplier quotation").click();
    await page
      .getByText("Recorded quotation revision 1.", { exact: true })
      .waitFor();
    const comparison = page.getByRole("table", { name: "Supplier comparison" });
    await comparison.getByText("Partial demand", { exact: true }).waitFor();
    await button("Revise offer for SUP-01").click();
    await fill("Offered quantity for CEM-53", "20");
    await page
      .getByLabel("Quoted evidence")
      .selectOption({ label: "Coastal RFQ response \u00b7 Revision 1" });
    await button("Save supplier quotation").click();
    await page
      .getByText("Recorded quotation revision 2.", { exact: true })
      .waitFor();
    await page.reload();
    await button("Enquiries").click();
    await button("Open quotation comparison").click();
    await comparison.getByText("Full demand", { exact: true }).waitFor();
    await comparison.getByText("INR 6047.75", { exact: true }).waitFor();
    await page
      .getByText("Coastal Supply \u00b7 CS-12 \u00b7 Revision 1", {
        exact: true,
      })
      .click();
    const attachment = await page
      .getByRole("link", { name: "Coastal RFQ response \u00b7 Revision 1" })
      .getAttribute("href");
    const sourceCopy = await page.request.get(new URL(attachment, origin).href);
    assert.equal(sourceCopy.status(), 200);
    assert.equal(
      (await sourceCopy.body()).toString("base64"),
      imageFixture("png", 90),
    );
    await page
      .getByText("Attach a supplier quotation", { exact: true })
      .click();
    await fill("Quotation document name", "Union supplier response");
    await page.getByLabel("Quotation image (JPEG or PNG)").setInputFiles({
      name: "union.png",
      mimeType: "image/png",
      buffer: Buffer.from(imageFixture("png", 91), "base64"),
    });
    await button("Save quotation evidence").click();
    await page
      .getByText("Private quotation evidence saved.", { exact: true })
      .waitFor();
    await button("Record offer for SUP-02").click();
    await fill("Supplier quotation reference", "UN-3");
    await choose("Quote currency", "USD");
    await fill("Offer valid until", quotationDate);
    await page
      .getByLabel("Quoted evidence")
      .selectOption({ label: "Union supplier response \u00b7 Revision 1" });
    await fill("Offered quantity for CEM-53", "8");
    await fill("Unit rate for CEM-53", "4.50");
    await fill("Delivery and payment terms", "Ex stock; payment on delivery.");
    await button("Save supplier quotation").click();
    await page
      .getByText("Recorded quotation revision 1.", { exact: true })
      .waitFor();
    await comparison
      .getByRole("row")
      .filter({ hasText: "Union Cement" })
      .getByText("Partial demand")
      .waitFor();
    const itemComparison = page.getByRole("table", {
      name: "Quoted items by supplier",
    });
    await itemComparison.getByText("8.000 bag at USD 4.5000").waitFor();
    await itemComparison.getByText("20.000 bag at INR 299.1250").waitFor();
    await page
      .getByRole("table", { name: "Supplier comparison" })
      .scrollIntoViewIfNeeded();
    await page.screenshot({ path: "docs/design/web-supplier-offers.png" });
    await button("Purchase orders").click();
    await page.getByText("Purchasing authority", { exact: true }).click();
    await choose("Approval currency", "INR");
    await fill("Per-order approval ceiling", "6100.00");
    await fill("Authority change reason", "Site procurement delegation");
    await button("Save purchasing limit").click();
    await page.getByText("Purchasing limit saved.", { exact: true }).waitFor();
    await page.getByLabel("Supplier offer", { exact: true }).selectOption({
      label: "SUP-01 \u00b7 CS-12 \u00b7 Rev 2 \u00b7 INR 6047.75",
    });
    await fill("Delivery destination", "North gate store");
    await fill(
      "Purchase basis",
      "Full quantity available; quoted delivery meets programme.",
    );
    await button("Submit purchase order").click();
    await page
      .getByText("Submitted PO-1 for review.", { exact: true })
      .waitFor();
    await page
      .getByText("No issued purchase commitments.", { exact: true })
      .waitFor();
    await button("Budgets").click();
    await page
      .getByText("Budget R1 less issued orders · INR 393.23", { exact: true })
      .waitFor();
    await reviewer
      .getByRole("button", { name: "Purchase orders", exact: true })
      .click();
    await reviewer
      .getByLabel("Purchase decision for PO-1")
      .selectOption("issued");
    await reviewer
      .getByLabel("Review reason for PO-1")
      .fill("Reviewed quotation and receiving location.");
    await reviewer
      .getByRole("button", { name: "Record decision for PO-1" })
      .click();
    await reviewer
      .getByText("INR 6047.75 committed", { exact: true })
      .waitFor();
    await page.reload();
    await button("Budgets").click();
    const register = page.getByRole("region", {
      name: "Issued order commitments",
    });
    await register
      .getByText("Issued orders · INR 6154.77", { exact: true })
      .waitFor();
    await register
      .getByText("Budget R1 less issued orders · INR -5654.52", { exact: true })
      .waitFor();
    await register.getByText("INR order details (2)", { exact: true }).click();
    await register.getByText(/WO-001 · North Civil · INR 107.02/).waitFor();
    await register.getByText(/PO-1 · Coastal Supply · INR 6047.75/).waitFor();
    await register.screenshot({ path: "docs/design/web-committed-orders.png" });
    await button("Purchase orders").click();
    await page.getByRole("heading", { name: /PO-1.*issued/ }).waitFor();
    const purchaseSource = await page
      .getByRole("link", { name: /PO-1 quotation evidence/ })
      .getAttribute("href");
    const purchaseBytes = await page.request.get(
      new URL(purchaseSource, origin).href,
    );
    assert.equal(purchaseBytes.status(), 200);
    assert.equal(
      (await purchaseBytes.body()).toString("base64"),
      imageFixture("png", 90),
    );
    const poEvent = page.waitForEvent("download");
    await button("Download PO-1").click();
    const po = await poEvent;
    assert.equal(po.suggestedFilename(), "PO-1-SUP-01.txt");
    const poParts = [];
    for await (const part of await po.createReadStream()) poParts.push(part);
    const poText = Buffer.concat(poParts).toString("utf8");
    assert.ok(
      poText.includes("North gate store") &&
        poText.includes("20.000 bag") &&
        poText.includes("6047.75") &&
        poText.includes("CS-12 rev 2"),
    );
    await page.screenshot({
      path: "docs/design/web-purchase-order.png",
      fullPage: true,
    });
    await button("Receiving").click();
    await page.getByText("Manage warehouses", { exact: true }).click();
    await fill("Warehouse code", "GATE");
    await fill("Warehouse name", "North gate store");
    await fill("Physical location", "Entry gate");
    await button("Save warehouse").click();
    await page
      .getByText("Warehouse GATE revision 1 saved.", { exact: true })
      .waitFor();
    await choose("Issued order", "PO-1 \u00b7 Coastal Supply");
    await choose("Receiving warehouse", "GATE \u00b7 North gate store");
    await fill("Delivery note reference", "DN-52");
    await choose(
      "Material for delivery line 1",
      "CEM-53 \u00b7 53-grade cement \u00b7 20.000 bag outstanding",
    );
    await fill("Batch or lot", "LOT-01");
    await fill("Accepted quantity", "6.75");
    await fill("Rejected quantity", "1.25");
    await fill("Rejection reason", "Torn bags");
    await button("Post goods receipt").click();
    await page.getByText("Posted GRN-1.", { exact: true }).waitFor();
    await checkMaterialTest(page, reviewer);
    await checkNonconformance(page, reviewer);
    await checkCorrectiveAction(page, reviewer);
    await button("Receiving").click();
    await button("View scheduled deliveries").click();
    await page.getByText("Revise delivery dates", { exact: true }).click();
    await choose("Delivery order line", "PO-1 · CEM-53 · Coastal Supply");
    const firstDelivery = new Date().toISOString().slice(0, 10);
    await fill("Delivery date 1", firstDelivery);
    await fill("Scheduled quantity 1", "8.250");
    await button("Add delivery date").click();
    await fill("Delivery date 2", quotationDate);
    await fill("Scheduled quantity 2", "11.750");
    await fill("Schedule change reason", "Reserve two unloading appointments");
    await button("Save delivery schedule").click();
    await page
      .getByText("Delivery schedule revision 1 saved.", { exact: true })
      .waitFor();
    await page.reload();
    await button("Delivery schedule").click();
    const deliveries = page.getByRole("table", { name: "Dated deliveries" }),
      firstStop = deliveries
        .getByRole("row")
        .filter({ hasText: firstDelivery });
    await firstStop.getByText("6.750", { exact: true }).waitFor();
    await firstStop.getByText("1.500", { exact: true }).waitFor();
    await firstStop.getByText("due today", { exact: true }).waitFor();
    await page.getByText("Delivery schedule history", { exact: true }).click();
    await page
      .getByText("Asha Shah · Reserve two unloading appointments", {
        exact: true,
      })
      .waitFor();
    await page
      .getByRole("heading", { name: "Purchase delivery schedule" })
      .locator("..")
      .screenshot({ path: "docs/design/web-delivery-schedule.png" });
    // Both tranches of this issued line are due today or later.
    for (const [label, filter] of [
      ["Overdue purchase lines", "overdue"],
      ["Completed lines with late receipts", "completed_late"],
    ]) {
      await button("Company portfolio").click();
      await page
        .getByRole("article", { name: "Harbour Works", exact: true })
        .getByRole("button", { name: label + " · 0", exact: true })
        .click();
      const performance = page.getByLabel("Delivery performance", {
        exact: true,
      });
      await performance.waitFor();
      assert.equal(await performance.inputValue(), filter);
      await page
        .getByText("No issued lines match this filter.", { exact: true })
        .waitFor();
      await performance.selectOption("all");
      assert.equal(
        await page
          .getByRole("table", { name: "Dated deliveries" })
          .getByRole("rowheader", { name: /PO-1.*CEM-53/ })
          .count(),
        2,
      );
      await page
        .getByText("Order line and receipt evidence", { exact: true })
        .click();
      await page
        .getByText(
          /GRN-1.*DN-52.*GATE.*LOT-01.*6.750 bag accepted.*1.250 rejected.*Torn bags/,
        )
        .waitFor();
      if (filter === "completed_late")
        await page
          .getByRole("heading", { name: "Purchase delivery schedule" })
          .locator("..")
          .screenshot({ path: "docs/design/web-delivery-performance.png" });
    }
    await page.reload();
    await button("Receiving").click();
    await page
      .getByRole("table", { name: "Warehouse stock" })
      .getByText("6.750 bag", { exact: true })
      .waitFor();
    await page
      .getByText(
        /CEM-53.*6.750 bag accepted.*1.250 rejected.*13.250 outstanding/,
      )
      .waitFor();
    await page.getByText(/LOT-01.*Torn bags/).waitFor();
    await page.screenshot({
      path: "docs/design/web-receiving.png",
      fullPage: true,
    });
    await page.getByText("Manage warehouses", { exact: true }).click();
    await fill("Warehouse code", "YARD");
    await fill("Warehouse name", "Site yard");
    await fill("Physical location", "South gate");
    await button("Save warehouse").click();
    await page.getByText("Warehouse YARD revision 1 saved.").waitFor();
    await button("Stock").click();
    await choose("Movement type", "Transfer to warehouse");
    await choose("Source lot", "GATE · CEM-53 · LOT-01 · 6.750 bag");
    await choose("Destination warehouse", "YARD · Site yard");
    await fill("Dispatch quantity", "2.5");
    await fill("Dispatch reference", "Transfer slip T-14");
    await button("Post movement").click();
    await page.getByText("Stock movement 1 posted.").waitFor();
    await choose("Movement type", "Issue to work package");
    await choose("Source lot", "YARD · CEM-53 · LOT-01 · 2.500 bag");
    await choose("Receiving work package", "Substructure");
    await fill("Dispatch quantity", "0.625");
    await fill("Dispatch reference", "Issue slip I-09");
    await button("Post movement").click();
    await page.getByText("Stock movement 2 posted.").waitFor();
    await page.reload();
    await button("Stock").click();
    const lotBalances = page.getByRole("table", {
      name: "Warehouse lot balances",
    });
    await lotBalances
      .getByRole("row")
      .filter({ hasText: "YARD" })
      .getByText("1.875 bag")
      .waitFor();
    await lotBalances
      .getByRole("row")
      .filter({ hasText: "GATE" })
      .getByText("4.250 bag")
      .waitFor();
    await page.getByText("Transfer slip T-14", { exact: true }).waitFor();
    await page.getByText("Issue slip I-09", { exact: true }).waitFor();
    await page.screenshot({
      path: "docs/design/web-stock-dispatches.png",
      fullPage: true,
    });
    const issueLabel = "#2 · Issue slip I-09 · Substructure · CEM-53 · LOT-01";
    async function recordUse(reference, installed, wasted) {
      await choose("Package issue", issueLabel);
      await fill("Site record reference", reference);
      await fill("Installed quantity", installed);
      await fill("Wasted quantity", wasted);
      await fill("Work performed", "Podium column bases");
      await fill("Reason for wastage", "Spillage during mixing");
      await button("Record material use").click();
      await page
        .getByRole("heading", { name: reference, exact: true })
        .waitFor();
    }
    await recordUse("SITE-34", "0.500", "0.025");
    await page.getByText("Reverse entry SITE-34", { exact: true }).click();
    await fill("Reason for reversal", "Incorrect installation quantity");
    await button("Post reversal").click();
    await page
      .getByText("Reversal recorded and issue balance restored.", {
        exact: true,
      })
      .waitFor();
    await recordUse("SITE-34-R1", "0.475", "0.025");
    await page.reload();
    await button("Stock").click();
    const quantities = page.getByRole("table", {
      name: "Work-package quantities",
    });
    for (const expected of ["0.625 bag", "0.475 bag", "0.025 bag", "0.125 bag"])
      await quantities
        .getByRole("cell", { name: expected, exact: true })
        .waitFor();
    await page
      .getByText(/Reversed · Incorrect installation quantity/)
      .waitFor();
    await page
      .getByRole("heading", { name: "SITE-34-R1", exact: true })
      .waitFor();
    await page
      .locator("section")
      .filter({
        has: page.getByRole("heading", {
          name: "Work-package material use",
          exact: true,
        }),
      })
      .last()
      .screenshot({ path: "docs/design/web-material-use.png" });
    await choose("Package activity", "Return unused material");
    await choose("Package issue", issueLabel);
    await choose("Return warehouse", "GATE · North gate store");
    await fill("Return slip reference", "RET-19");
    await fill("Reason for return", "Unused after completion of pour");
    await fill("Unused quantity", "0.075");
    await button("Post material return").click();
    await page
      .getByText("Unused material returned to warehouse.", { exact: true })
      .waitFor();
    await lotBalances
      .getByRole("row")
      .filter({ hasText: "GATE" })
      .getByText("4.325 bag")
      .waitFor();
    await page.reload();
    await button("Stock").click();
    await quantities
      .getByRole("cell", { name: "0.075 bag", exact: true })
      .waitFor();
    await quantities
      .getByRole("cell", { name: "0.050 bag", exact: true })
      .waitFor();
    await page
      .getByRole("heading", { name: "Return 1 · RET-19", exact: true })
      .waitFor();
    await page
      .locator("section")
      .filter({
        has: page.getByRole("heading", {
          name: "Work-package material use",
          exact: true,
        }),
      })
      .last()
      .screenshot({ path: "docs/design/web-material-return.png" });
    await button("Open physical counts").click();
    await choose("Count warehouse", "GATE · North gate store");
    const countMaterial = page.getByLabel("Count material", { exact: true });
    const cementOption = await countMaterial
      .locator("option")
      .filter({ hasText: /^CEM-53 · 53-grade cement/ })
      .textContent();
    await choose("Count material", cementOption);
    await fill("Count batch", "LOT-01");
    await page.getByText("Book balance · 4.325 bag", { exact: true }).waitFor();
    await fill("Count sheet reference", "CS-42");
    await fill("Observed quantity", "4.125");
    await fill("Count notes", "Two open bags weighed at north gate");
    await button("Submit physical count").click();
    await page
      .getByText("Count 1 awaits independent review.", { exact: true })
      .waitFor();
    assert.equal(await button("Review count 1").count(), 0);
    await lotBalances
      .getByRole("row")
      .filter({ hasText: "GATE" })
      .getByText("4.325 bag")
      .waitFor();
    await reviewer.getByRole("button", { name: "Stock", exact: true }).click();
    await reviewer
      .getByRole("button", { name: "Open physical counts", exact: true })
      .click();
    await reviewer
      .getByLabel("Decision for count 1", { exact: true })
      .selectOption("approved");
    await reviewer
      .getByLabel("Reason for count 1", { exact: true })
      .fill("Independent recount confirmed loss");
    await reviewer
      .getByRole("button", { name: "Review count 1", exact: true })
      .click();
    await reviewer
      .getByText("Decision recorded for count 1.", { exact: true })
      .waitFor();
    await page.reload();
    await button("Stock").click();
    await lotBalances
      .getByRole("row")
      .filter({ hasText: "GATE" })
      .getByText("4.125 bag")
      .waitFor();
    await button("Open physical counts").click();
    const countSection = page
      .getByRole("heading", { name: "Physical stock counts", exact: true })
      .locator("..");
    await countSection
      .getByText("Book 4.325 · Counted 4.125 · Variance -0.200 bag", {
        exact: true,
      })
      .waitFor();
    await countSection
      .getByText(/Approved · Independent recount confirmed loss/)
      .waitFor();
    await countSection.screenshot({ path: "docs/design/web-stock-count.png" });
    await button("Open batch history").click();
    await choose("Material and batch", "CEM-53 · LOT-01");
    const traceSection = page
      .getByRole("heading", { name: "Material batch history", exact: true })
      .locator("..");
    await traceSection.getByText("GATE · 4.125 bag", { exact: true }).waitFor();
    await traceSection.getByText("YARD · 1.875 bag", { exact: true }).waitFor();
    await traceSection.getByText(/0.050 bag remaining/).waitFor();
    for (const heading of [
      "Goods receipt · DN-52",
      "Warehouse transfer · Transfer slip T-14",
      "Work-package issue · Issue slip I-09",
      "Material-use reversal · SITE-34",
      "Material use · SITE-34-R1",
      "Unused material return · RET-19",
      "Physical count · CS-42",
      "Count decision · CS-42",
    ])
      await traceSection
        .getByRole("heading", { name: heading, exact: true })
        .waitFor();
    await traceSection
      .getByText(/GRN-1 · From Coastal Supply · To GATE/)
      .waitFor();
    await traceSection.screenshot({
      path: "docs/design/web-batch-history.png",
    });
    await button("Reorder levels").click();
    await choose("Reorder warehouse", "GATE · North gate store");
    await choose("Reorder material", "CEM-53 · 53-grade cement");
    await fill("Reorder point", "4.125");
    await fill("Restock target", "8.500");
    await fill("Reason for level change", "Buffer for next podium pour");
    await button("Save reorder level").click();
    await page
      .getByText("Reorder level revision 1 saved.", { exact: true })
      .waitFor();
    await page
      .getByText("Quantity to reach target · 4.375 bag", { exact: true })
      .waitFor();
    await page.reload();
    await page
      .getByText("4.125 bag on hand · Reorder point 4.125 · Target 8.500", {
        exact: true,
      })
      .waitFor();
    await button("Overview").click();
    await page.getByRole("heading", { name: "Low warehouse stock" }).waitFor();
    await button("Review reorder alerts").click();
    await page
      .getByText("4.125 bag on hand · Reorder point 4.125 · Target 8.500", {
        exact: true,
      })
      .waitFor();
    await page.getByText("Level revision history", { exact: true }).click();
    await page.getByText(/Revision 1.*Buffer for next podium pour/).waitFor();
    await page
      .getByRole("heading", { name: "Warehouse reorder alerts", exact: true })
      .locator("..")
      .screenshot({ path: "docs/design/web-reorder-alerts.png" });
    await button("Material supply risk").click();
    const riskFinding = page.getByRole("article", {
      name: "CEM-53",
      exact: true,
    });
    await riskFinding
      .getByRole("heading", {
        name: "CEM-53 · Outstanding supply is scheduled",
      })
      .waitFor();
    await riskFinding
      .getByText(
        /GATE.*4\.125 bag on hand.*Reorder point 4\.125.*Policy revision 1/,
      )
      .waitFor();
    await riskFinding
      .getByText(
        /PO-1.*Coastal Supply.*1\.500 bag outstanding.*due today.*Schedule revision 1/,
      )
      .waitFor();
    await riskFinding
      .getByText(/PO-1.*Coastal Supply.*11\.750 bag outstanding.*upcoming/)
      .waitFor();
    await page.getByText("Rule and limitations", { exact: true }).click();
    await page
      .getByText(
        /Warehouse and work-package allocations require field confirmation/,
      )
      .waitFor();
    await page
      .getByRole("heading", {
        name: "Warehouse stock and incoming deliveries",
        level: 2,
        exact: true,
      })
      .locator("../..")
      .screenshot({ path: "docs/design/web-material-risk.png" });
    await button("Inspect issued deliveries").click();
    await page.getByRole("table", { name: "Dated deliveries" }).waitFor();
    await button("Material supply risk").click();
    await button("Inspect reorder levels").click();
    await button("Open material requisitions").click();
    await button("New requisition").waitFor();
    await button("Supplier invoices").click();
    await choose("Invoice purchase order", "PO-1 · Coastal Supply");
    await fill("Supplier invoice reference", "CS-INV-52");
    await fill("Invoice date", new Date().toISOString().slice(0, 10));
    await fill("Invoiced quantity · CEM-53", "2.500");
    await fill("Invoice unit rate · CEM-53", "299.1250");
    await fill("Allocate GRN-1 · LOT-01 · 6.750 bag available", "2.500");
    await fill("Supplier stated total", "747.81");
    await page.getByLabel("Original invoice (JPEG or PNG)").setInputFiles({
      name: "invoice.png",
      mimeType: "image/png",
      buffer: Buffer.from(imageFixture("png", 93), "base64"),
    });
    await button("Submit invoice").click();
    await page
      .getByText("CS-INV-52 submitted for review · Revision 1.")
      .waitFor();
    await reviewer
      .getByRole("button", { name: "Supplier invoices", exact: true })
      .click();
    const original = await reviewer
      .getByRole("link", { name: "Open original invoice · Revision 1" })
      .getAttribute("href");
    const invoiceBytes = await reviewer.request.get(
      new URL(original, origin).href,
    );
    assert.equal(invoiceBytes.status(), 200);
    assert.equal(
      (await invoiceBytes.body()).toString("base64"),
      imageFixture("png", 93),
    );
    await reviewer
      .getByLabel("Invoice review reason")
      .fill("Original invoice agrees with the issued order and GRN-1.");
    await reviewer
      .getByRole("button", { name: "Record invoice review" })
      .click();
    await reviewer
      .getByRole("heading", { name: "CS-INV-52 · Revision 1 · matched" })
      .waitFor();
    await button("Refresh invoices").click();
    await page
      .getByRole("heading", { name: "CS-INV-52 · Revision 1 · matched" })
      .waitFor();
    await page
      .getByText(
        "Supplier total INR 747.81 · Calculated 747.81 · Difference 0.00",
      )
      .waitFor();
    await choose("Invoice purchase order", "PO-1 · Coastal Supply");
    await page
      .getByLabel("Allocate GRN-1 · LOT-01 · 4.250 bag available")
      .waitFor();
    await page
      .getByRole("heading", { name: "CS-INV-52 · Revision 1 · matched" })
      .locator("..")
      .screenshot({ path: "docs/design/web-supplier-invoice.png" });
    await page
      .getByText("Reconcile PO-1 · Coastal Supply · INR", { exact: true })
      .click();
    await page
      .getByText(
        "Committed 6047.75 · Matched invoices 747.81 · Open commitment 5299.94",
        { exact: true },
      )
      .waitFor();
    await page
      .getByText(
        "Accepted goods at order rates 2019.09 · Accepted and unbilled goods 1271.28",
        { exact: true },
      )
      .waitFor();
    const reconcile = page.getByRole("table", {
      name: "PO-1 quantity reconciliation",
    });
    await reconcile.getByText("4.250", { exact: true }).waitFor();
    await reconcile
      .locator("../..")
      .screenshot({ path: "docs/design/web-purchase-reconciliation.png" });
    const invoiceLink = page.getByRole("link", {
      name: "CS-INV-52 · Revision 1 · matched · INR 747.81",
    });
    await invoiceLink.click();
    assert.ok(page.url().includes("#invoice-"));
    await fill("Supplier invoice reference", "CS-COPY-52");
    await fill("Invoice date", new Date().toISOString().slice(0, 10));
    await fill("Invoiced quantity · CEM-53", "2.500");
    await fill("Invoice unit rate · CEM-53", "299.1250");
    await fill("Allocate GRN-1 · LOT-01 · 4.250 bag available", "2.500");
    await fill("Supplier stated total", "747.81");
    await page.getByLabel("Original invoice (JPEG or PNG)").setInputFiles({
      name: "delivery-office-copy.png",
      mimeType: "image/png",
      buffer: Buffer.from(imageFixture("png", 93), "base64"),
    });
    await button("Submit invoice").click();
    const duplicatePanel = page.getByRole("region", {
      name: "Potential duplicate claims",
    });
    await duplicatePanel
      .getByText("2 references share identical original file bytes.")
      .waitFor();
    await duplicatePanel
      .getByRole("link", { name: "CS-INV-52 · Revision 1 · PO-1 · matched" })
      .waitFor();
    await duplicatePanel
      .getByText("Evidence match details", { exact: true })
      .click();
    await duplicatePanel
      .getByText(
        createHash("sha256")
          .update(Buffer.from(imageFixture("png", 93), "base64"))
          .digest("hex"),
        { exact: true },
      )
      .waitFor();
    await duplicatePanel.screenshot({
      path: "docs/design/web-duplicate-invoice.png",
    });
    await duplicatePanel
      .getByRole("link", { name: "CS-COPY-52 · Revision 1 · PO-1 · submitted" })
      .click();
    const claim = page.locator("article").filter({
      has: page.getByRole("heading", {
        name: "CS-COPY-52 · Revision 1 · submitted",
        exact: true,
      }),
    });
    assert.equal(
      new URL(page.url()).hash,
      "#" + (await claim.getAttribute("id")),
    );
    await reviewer.getByRole("button", { name: "Refresh invoices" }).click();
    const toReview = reviewer.locator("article").filter({
      has: reviewer.getByRole("heading", {
        name: "CS-COPY-52 · Revision 1 · submitted",
        exact: true,
      }),
    });
    await toReview.getByLabel("Invoice decision").selectOption("returned");
    await toReview
      .getByLabel("Invoice review reason")
      .fill(
        "Compared both originals. Supplier confirmed the second reference was a copy.",
      );
    await toReview
      .getByRole("button", { name: "Record invoice review" })
      .click();
    await reviewer
      .getByRole("heading", { name: "CS-COPY-52 · Revision 1 · returned" })
      .waitFor();
    await button("Refresh invoices").click();
    await duplicatePanel.getByText(/No current invoice references/).waitFor();
    await page
      .getByText(/Supplier confirmed the second reference was a copy/)
      .waitFor();
    await checkExpenditureBrowser(page, reviewer);
    await button("Calendars").click();
    await page.getByText("Manage calendars", { exact: true }).click();
    await fill("Calendar code", "SITE");
    await fill("Calendar name", "Harbour day shift");
    await fill("Project time zone", "America/New_York");
    await button("Add calendar exception").click();
    await fill("Exception date 1", "2027-03-14");
    await choose("Day type 1", "Working day");
    await fill("Exception reason 1", "Approved Sunday access");
    await fill("Calendar change reason", "Publish site workweek");
    await button("Publish calendar revision").click();
    await page
      .getByText("Calendar revision SITE/1 published.", { exact: true })
      .waitFor();
    await page.reload();
    await button("Calendars").click();
    await fill("From date", "2027-03-12");
    await fill("Through date", "2027-03-15");
    await button("Count working days").click();
    await page
      .getByText("3 working days in 4 calendar days", { exact: true })
      .waitFor();
    await page
      .getByRole("table", { name: "Calendar day preview" })
      .getByText("Approved Sunday access", { exact: true })
      .waitFor();
    await page
      .getByRole("heading", { name: "Project working calendars" })
      .locator("..")
      .screenshot({ path: "docs/design/web-project-calendar.png" });
    await page.getByText("Manage calendars", { exact: true }).click();
    await choose("Calendar to edit", "SITE");
    await button("Remove exception 1").click();
    await fill("Calendar change reason", "Return to regular site access");
    await button("Publish calendar revision").click();
    await page
      .getByText("Calendar revision SITE/2 published.", { exact: true })
      .waitFor();
    await fill("From date", "2027-03-12");
    await fill("Through date", "2027-03-15");
    await button("Count working days").click();
    await page
      .getByText("2 working days in 4 calendar days", { exact: true })
      .waitFor();
    await choose("Calendar revision", "SITE · Revision 1");
    await fill("From date", "2027-03-12");
    await fill("Through date", "2027-03-15");
    await button("Count working days").click();
    await page
      .getByText("3 working days in 4 calendar days", { exact: true })
      .waitFor();
    await button("Schedule").click();
    await page.getByText("Manage activities", { exact: true }).click();
    async function schedule(code, name, duration, predecessors, task) {
      await fill("Activity code", code);
      await fill("Activity name", name);
      if (task) await choose("Linked task", task);
      await choose("Working calendar", "SITE · Revision 1 · America/New_York");
      await fill("Earliest permitted start", "2027-03-12");
      await fill("Duration in working days", String(duration));
      for (const pred of predecessors)
        await page.getByRole("checkbox", { name: pred, exact: true }).check();
      await fill("Activity change reason", "Reviewed site sequence");
      await button("Save activity revision").click();
      await page
        .getByText("Saved " + code + " revision 1.", { exact: true })
        .waitFor();
    }
    await schedule("PREP", "Set out pier", 2, [], "Survey anchor positions");
    await schedule(
      "POUR",
      "Place concrete",
      2,
      ["PREP · Set out pier"],
      "Place pile cap concrete",
    );
    await schedule("CHECK", "Survey faces", 1, ["PREP · Set out pier"]);
    await schedule("GATE", "Ready for inspection", 0, [
      "POUR · Place concrete",
      "CHECK · Survey faces",
    ]);
    await choose("Activity to edit", "PREP");
    await page
      .getByRole("checkbox", { name: "GATE · Ready for inspection" })
      .check();
    await fill("Activity change reason", "Attempt circular sequence");
    await button("Save activity revision").click();
    await page.getByRole("alert").filter({ hasText: "cycle" }).waitFor();
    await page.reload();
    await button("Schedule").click();
    await page
      .getByRole("heading", { name: "Calculated finish · 2027-03-16" })
      .waitFor();
    const network = page.getByRole("table", {
      name: "Calculated activity dates",
    });
    const cells = async (code) =>
      network
        .getByRole("row")
        .filter({
          has: page.getByRole("rowheader", {
            name: new RegExp("^" + code + " ·"),
          }),
        })
        .locator("td")
        .allTextContents();
    assert.deepEqual(await cells("CHECK"), [
      "2027-03-15",
      "2027-03-15",
      "2027-03-16",
      "2027-03-16",
      "1",
      "No",
      "PREP",
    ]);
    assert.deepEqual(await cells("GATE"), [
      "2027-03-16",
      "2027-03-16",
      "2027-03-16",
      "2027-03-16",
      "0",
      "Yes",
      "POUR",
    ]);
    await network
      .getByText("2 working days · SITE r1 · Survey anchor positions", {
        exact: true,
      })
      .waitFor();
    await network
      .locator("../..")
      .screenshot({ path: "docs/design/web-activity-network.png" });
    await page
      .getByText("Submit the current schedule", { exact: true })
      .click();
    await fill("Baseline name", "Pier sequence");
    await fill("Submission reason", "Agreed sequence for March");
    await button("Submit baseline").click();
    await page.getByText("Baseline V1 submitted.", { exact: true }).waitFor();
    assert.equal(await button("Record baseline decision").count(), 0);
    await reviewer
      .getByRole("button", { name: "Schedule", exact: true })
      .click();
    await reviewer
      .getByText("Submitted finish · 2027-03-16", { exact: true })
      .waitFor();
    await reviewer
      .getByLabel("Baseline decision", { exact: true })
      .selectOption("approved");
    await reviewer
      .getByLabel("Review reason", { exact: true })
      .fill("Checked all four activities");
    await reviewer
      .getByRole("button", { name: "Record baseline decision" })
      .click();
    await reviewer
      .getByText("Baseline V1 approved.", { exact: true })
      .waitFor();
    await button("Refresh schedule").click();
    await page
      .getByText("Approved finish · 2027-03-16", { exact: true })
      .waitFor();
    await page.getByText("Manage activities", { exact: true }).click();
    await choose("Activity to edit", "POUR");
    await fill("Duration in working days", "4");
    await fill("Activity change reason", "Two extra days on the pier");
    await button("Save activity revision").click();
    await page.getByText("Saved POUR revision 2.", { exact: true }).waitFor();
    await page.reload();
    await button("Schedule").click();
    const scheduleComparison = page.getByRole("region", {
      name: "Schedule baselines",
    });
    await scheduleComparison
      .getByText("Reviewed by Ravi Kumar · Checked all four activities", {
        exact: true,
      })
      .waitFor();
    await scheduleComparison
      .getByText("Current finish · 2027-03-18 · 2 days later (calendar days)", {
        exact: true,
      })
      .waitFor();
    const gate = scheduleComparison
      .getByRole("row")
      .filter({ hasText: "GATE r1" });
    assert.deepEqual(await gate.locator("td").allTextContents(), [
      "CHECK, POUR",
      "2027-03-16",
      "2027-03-16",
      "2027-03-18",
      "2027-03-18",
      "2 days later",
    ]);
    await scheduleComparison.screenshot({
      path: "docs/design/web-schedule-baseline.png",
    });
    await page
      .getByText("Submit the current schedule", { exact: true })
      .click();
    await fill("Baseline name", "Extended pier sequence");
    await fill("Submission reason", "Replace the two-day placement duration");
    await button("Submit baseline").click();
    await page.getByText("Baseline V2 submitted.", { exact: true }).waitFor();
    await reviewer.getByRole("button", { name: "Refresh schedule" }).click();
    await reviewer.getByText("Submitted finish · 2027-03-18").waitFor();
    await reviewer.getByLabel("Baseline decision").selectOption("approved");
    await reviewer.getByLabel("Review reason").fill("Checked revised duration");
    await reviewer
      .getByRole("button", { name: "Record baseline decision" })
      .click();
    await reviewer
      .getByText("Baseline V2 approved.", { exact: true })
      .waitFor();
    await button("Project Time Machine").click();
    const scheduleHistory = page.getByRole("region", {
      name: "Historical schedule baseline",
    });
    await scheduleHistory
      .getByText("Approved finish · 2027-03-18 · V2 · Extended pier sequence", {
        exact: true,
      })
      .waitFor();
    await scheduleHistory.getByText(/^Baseline decisions \(/).click();
    const previousBaseline = scheduleHistory.getByRole("article", {
      name: "Baseline V1",
      exact: true,
    });
    await previousBaseline.getByRole("button", { name: /^Decision ·/ }).click();
    await scheduleHistory
      .getByText("Approved finish · 2027-03-16 · V1 · Pier sequence", {
        exact: true,
      })
      .waitFor();
    await scheduleHistory.getByText(/^Approved activity dates \(/).click();
    await scheduleHistory
      .getByRole("table", { name: "Frozen baseline activities" })
      .waitFor();
    assert.equal(
      await scheduleHistory.getByText(/Extended pier sequence/).count(),
      0,
    );
    await scheduleHistory.screenshot({
      path: "docs/design/web-baseline-history.png",
    });
    await button("Schedule").click();
    await button("Refresh schedule").click();
    await scheduleComparison
      .getByText("Approved finish · 2027-03-18")
      .waitFor();
    await choose("Baseline version", "V1 · Pier sequence · approved");
    await scheduleComparison
      .getByText("Approved finish · 2027-03-16")
      .waitFor();
    await gate.getByText("2 days later", { exact: true }).waitFor();
    await page.getByText("Field progress by task", { exact: true }).click();
    const fieldProgress = page.getByRole("region", {
      name: "Scheduled field progress",
    });
    const pourProgress = fieldProgress.getByRole("article", {
      name: "Place pile cap concrete",
    });
    await pourProgress
      .getByText("42.500 / 120.000 m³", { exact: true })
      .waitFor();
    await fieldProgress.getByLabel("Comparison baseline").selectOption("1");
    await fieldProgress.getByLabel("Work through").fill("2026-12-05");
    await button("Apply progress filters").click();
    await pourProgress
      .getByText("0.000 / 120.000 m³", { exact: true })
      .waitFor();
    await fieldProgress.getByLabel("Work through").fill("2026-12-06");
    await button("Apply progress filters").click();
    await pourProgress
      .getByText("Latest approved work date · 2026-12-06", { exact: true })
      .waitFor();
    const pourDates = pourProgress
      .getByRole("row")
      .filter({ hasText: "POUR · Place concrete" });
    assert.deepEqual(await pourDates.locator("td").allTextContents(), [
      "2027-03-15",
      "2027-03-18",
      "2027-03-15",
      "2027-03-16",
    ]);
    await pourProgress
      .getByText("Approved reports (1)", { exact: true })
      .click();
    const photoLink = await pourProgress
      .getByRole("link", { name: "View report photograph" })
      .getAttribute("href");
    assert.ok(photoLink);
    const fieldPhoto = await page.request.get(origin + photoLink);
    assert.equal(fieldPhoto.status(), 200);
    assert.deepEqual(await fieldPhoto.body(), Buffer.from(photo, "base64"));
    await fieldProgress.screenshot({
      path: "docs/design/web-scheduled-field-progress.png",
    });
    await page.getByText("Field progress by task", { exact: true }).click();
    const scenarios = page.getByRole("region", { name: "What-if schedules" });
    await scenarios
      .getByText("Model a schedule change", { exact: true })
      .click();
    await fill("Scenario name", "Delayed face survey");
    await fill("Reason for scenario", "Survey access restriction");
    await scenarios.getByLabel("Add scenario activity").selectOption("CHECK");
    await fill("Scenario duration for CHECK", "7");
    await button("Run and save scenario").click();
    await scenarios
      .getByText("Simulated finish · 2027-03-23", { exact: true })
      .waitFor();
    await page
      .getByRole("heading", { name: "Calculated finish · 2027-03-18" })
      .waitFor();
    const impact = scenarios.getByRole("table", { name: "Scenario impact" });
    assert.deepEqual(
      await impact
        .getByRole("row")
        .filter({ hasText: "GATE · Ready for inspection" })
        .locator("td")
        .allTextContents(),
      ["2027-03-18", "2027-03-23", "0 → 0", "Yes → Yes", "POUR → CHECK"],
    );
    await scenarios
      .getByText("Model a schedule change", { exact: true })
      .click();
    await scenarios.screenshot({
      path: "docs/design/web-schedule-scenario.png",
    });
    const timeline = page.getByRole("region", { name: "Gantt timeline" });
    await timeline.getByLabel("Approved overlay").selectOption("1");
    const prepRow = timeline.getByRole("button", {
      name: "PREP · Set out pier",
    });
    const gateRow = timeline.getByRole("button", {
      name: "GATE · Ready for inspection",
    });
    await prepRow.focus();
    await prepRow.press("End");
    assert.equal(
      await gateRow.evaluate((el) => el === document.activeElement),
      true,
    );
    assert.equal(await gateRow.getAttribute("aria-pressed"), "true");
    await timeline
      .getByText("Predecessors · CHECK, POUR", { exact: true })
      .waitFor();
    await timeline
      .getByText("Approved V1 · 2027-03-16 – 2027-03-16", { exact: true })
      .waitFor();
    const marker = gateRow.locator(".current.milestone"),
      overlayMark = gateRow.locator(".approved.milestone");
    assert.equal(await marker.getAttribute("data-start"), "2027-03-18");
    const position = async (el) => {
      const box = await el.boundingBox();
      return box.x + box.width / 2;
    };
    const gap = (await position(marker)) - (await position(overlayMark));
    assert.ok(gap > 0);
    await timeline.getByLabel("Time scale").selectOption("28");
    const monthGap = (await position(marker)) - (await position(overlayMark));
    assert.ok(Math.abs(monthGap / gap - 0.25) < 0.01);
    await timeline.getByLabel("Time scale").selectOption("0");
    await timeline.screenshot({ path: "docs/design/web-gantt.png" });
    await page.setViewportSize({ width: 390, height: 844 });
    assert.ok(
      await timeline.evaluate(
        (el) =>
          el.scrollWidth <= el.clientWidth + 1 &&
          el.getBoundingClientRect().right <= innerWidth + 1,
      ),
    );
    await timeline.screenshot({ path: "docs/design/web-gantt-narrow.png" });
    await timeline.getByLabel("Approved overlay").selectOption("none");
    assert.equal(await timeline.locator(".timeline-mark.approved").count(), 0);
    await page.setViewportSize({ width: 1440, height: 920 });
    await page.getByText("Manage activities", { exact: true }).click();
    await schedule("CURE", "Allow curing", 14, ["POUR · Place concrete"]);
    await prepRow.click();
    await timeline.getByLabel("Time scale").selectOption("7");
    assert.equal(
      await timeline.getByRole("button", { name: "Earlier" }).isDisabled(),
      true,
    );
    await timeline.getByRole("button", { name: "Later" }).click();
    await timeline
      .getByText("2027-03-19 – 2027-03-25", { exact: true })
      .waitFor();
    assert.equal(await prepRow.locator(".timeline-mark").count(), 0);
    await timeline.getByRole("button", { name: "Earlier" }).click();
    await prepRow.locator(".current").waitFor();
    await prepRow.press("ArrowDown");
    await timeline.getByText("CHECK · Survey faces", { exact: true }).waitFor();
    await page.reload();
    await button("Schedule").click();
    await choose("Saved scenario", "Delayed face survey · 2027-03-23");
    await scenarios
      .getByText(
        "The live schedule has changed since this scenario was saved.",
        { exact: true },
      )
      .waitFor();
    await scenarios
      .getByText("Original finish · 2027-03-18", { exact: true })
      .waitFor();
    await scenarios
      .getByText("Simulated finish · 2027-03-23", { exact: true })
      .waitFor();
    await button("Stock").click();
    await choose("Movement type", "Transfer to warehouse");
    await choose("Source lot", "YARD · CEM-53 · LOT-01 · 1.875 bag");
    await choose("Destination warehouse", "GATE · North gate store");
    await fill("Dispatch quantity", "0.125");
    await fill("Dispatch reference", "Restore warehouse buffer");
    await button("Post movement").click();
    await page.getByText("Stock movement 3 posted.", { exact: true }).waitFor();
    await button("Reorder levels").click();
    await page
      .getByText("No warehouses are at or below a configured reorder point.", {
        exact: true,
      })
      .waitFor();
    await button("Material supply risk").click();
    await page
      .getByText("Stock is above every configured reorder point.", {
        exact: true,
      })
      .waitFor();
    await reviewer
      .getByRole("button", { name: "Contractor bills", exact: true })
      .click();
    await reviewer.getByText("Review RA-001", { exact: true }).click();
    await reviewer
      .getByLabel("Bill decision", { exact: true })
      .selectOption("accepted");
    await reviewer
      .getByRole("button", { name: "Record bill decision", exact: true })
      .click();
    await reviewer.getByText("RA-001 · accepted", { exact: true }).waitFor();
    async function openValuations() {
      await button("Company portfolio").click();
      const card = page.getByRole("article", {
        name: "Harbour Works",
        exact: true,
      });
      await card.getByText("Contractor valuations", { exact: true }).click();
      return card;
    }
    const acceptedValuation = await openValuations();
    await acceptedValuation
      .getByText("Effective accepted bills · 1 · INR 107.02 gross", {
        exact: true,
      })
      .waitFor();
    await acceptedValuation
      .getByRole("button", { name: "Open work order WO-001", exact: true })
      .click();
    await page
      .getByRole("heading", { name: "Issued order behind this valuation" })
      .waitFor();
    await page.getByRole("table", { name: "WO-001 terms" }).waitFor();
    await reviewer.getByText("Retention · INR 8.00", { exact: true }).waitFor();
    await reviewer
      .getByText("Agreed deduction · INR 1.98", { exact: true })
      .waitFor();
    await reviewer.reload();
    await reviewer
      .getByRole("button", { name: "Contractor bills", exact: true })
      .click();
    await reviewer
      .getByRole("table", { name: "RA-001 allocations" })
      .getByText("107.02", { exact: true })
      .waitFor();
    await reviewer.screenshot({
      path: "docs/design/web-contractor-bill.png",
      fullPage: true,
    });
    await button("Drawings").click();
    await fill("Drawing name", "Retention milestone record");
    await page.getByLabel("JPEG or PNG file").setInputFiles({
      name: "milestone.png",
      mimeType: "image/png",
      buffer: Buffer.from(imageFixture("png", 64), "base64"),
    });
    await button("Issue revision").click();
    await page
      .getByRole("heading", { name: "Retention milestone record" })
      .waitFor();
    await button("Schedule").click();
    await page.getByText("Delay register (0)", { exact: true }).click();
    await fill("Delay reference", "DLY-01");
    await choose("Delay baseline", "V1 · Pier sequence");
    await choose("Delayed activity", "POUR · Place concrete");
    await fill("Delay started", "2026-11-16");
    await fill("Observed through", "2026-11-17");
    await fill("Reported cause", "Access road flooded");
    await fill("Responsible for follow-up", "Site logistics");
    await choose("Delay evidence", "Retention milestone record · R1");
    await fill("Reason for this record", "Daily site meeting");
    await button("Save delay revision").click();
    await page.getByText("Saved DLY-01 revision 1.", { exact: true }).waitFor();
    await choose("Record to edit", "DLY-01");
    await choose("Delay status", "Ended");
    await fill("Observed through", "2026-11-18");
    await fill("Reason for this record", "Access restored");
    await button("Save delay revision").click();
    await page.getByText("Saved DLY-01 revision 2.", { exact: true }).waitFor();
    await page.reload();
    await button("Schedule").click();
    await page.getByText("Delay register (1)", { exact: true }).click();
    const recordedDelay = page.getByRole("article", { name: "DLY-01" });
    await recordedDelay
      .getByText("2026-11-16 to 2026-11-18 · 3 observed calendar days", {
        exact: true,
      })
      .waitFor();
    await recordedDelay
      .getByText(
        "Scheduled finish at entry · 2027-03-18 · +2 calendar days against baseline",
        { exact: false },
      )
      .first()
      .waitFor();
    const delayFile = await recordedDelay
      .getByRole("link", { name: "Retention milestone record · R1" })
      .first()
      .getAttribute("href");
    assert.deepEqual(
      await (await page.request.get(origin + delayFile)).body(),
      Buffer.from(imageFixture("png", 64), "base64"),
    );
    await recordedDelay
      .getByText("R1 · ongoing · POUR", { exact: true })
      .click();
    await recordedDelay
      .getByText("2026-11-16 to 2026-11-17 · 2 observed calendar days", {
        exact: true,
      })
      .waitFor();
    await recordedDelay.screenshot({
      path: "docs/design/web-schedule-delay.png",
    });
    await scenarios
      .getByText("Model a schedule change", { exact: true })
      .click();
    await fill("Scenario name", "Second pour crew");
    await fill(
      "Reason for scenario",
      "Recover access delay with a second placement crew",
    );
    await scenarios.getByLabel("Add scenario activity").selectOption("POUR");
    await fill("Scenario duration for POUR", "2");
    await button("Run and save scenario").click();
    await scenarios.getByRole("table", { name: "Scenario impact" }).waitFor();
    await page.getByText("Recovery plans (0)", { exact: true }).click();
    await choose("Recovery delay", "DLY-01 · R2");
    await choose("Recovery simulation", "Second pour crew");
    await fill(
      "Mitigation actions",
      "Confirm a second placement crew and stagger deliveries.",
    );
    await fill("Recovery owner", "Site logistics");
    await fill("Target project finish", "2027-04-01");
    await button("Submit recovery plan").click();
    await page.getByText("Recovery plan submitted.", { exact: true }).waitFor();
    await reviewer
      .getByRole("button", { name: "Schedule", exact: true })
      .click();
    await reviewer.getByText("Recovery plans (1)", { exact: true }).click();
    const recovery = reviewer.getByRole("article", {
      name: "Second pour crew recovery plan",
    });
    await recovery
      .getByText("Second pour crew · pending", { exact: true })
      .waitFor();
    await recovery
      .getByLabel("Recovery decision", { exact: true })
      .selectOption("approved");
    await recovery
      .getByLabel("Recovery review reason", { exact: true })
      .fill("Crew availability and delivery windows checked.");
    await recovery
      .getByRole("button", { name: "Record recovery decision", exact: true })
      .click();
    await recovery
      .getByText("Second pour crew · approved", { exact: true })
      .waitFor();
    await page.reload();
    await button("Schedule").click();
    await page.getByText("Recovery plans (1)", { exact: true }).click();
    const approvedPlan = page.getByRole("article", {
      name: "Second pour crew recovery plan",
    });
    await approvedPlan
      .getByText("Second pour crew · approved", { exact: true })
      .waitFor();
    await approvedPlan
      .getByText(/Crew availability and delivery windows checked/)
      .waitFor();
    await approvedPlan
      .getByRole("listitem")
      .filter({ hasText: "2 working days" })
      .waitFor();
    await approvedPlan.screenshot({
      path: "docs/design/web-recovery-plan.png",
    });
    await page.getByText("Schedule import and export", { exact: true }).click();
    const exchange = page.getByRole("region", { name: "Schedule exchange" });
    const downloading = page.waitForEvent("download");
    await button("Export schedule JSON").click();
    const transfer = await downloading;
    const chunks = [];
    for await (const part of await transfer.createReadStream())
      chunks.push(part);
    const scheduleFile = JSON.parse(Buffer.concat(chunks));
    assert.equal(scheduleFile.version, 1);
    assert.equal(scheduleFile.format, "construction-os.schedule");
    const curing = scheduleFile.activities.find((r) => r.code === "CURE");
    assert.deepEqual(curing.predecessors, ["POUR"]);
    curing.name = "Monitor curing and release";
    curing.duration += 2;
    await exchange.getByLabel("Schedule file").setInputFiles({
      name: "revised-schedule.json",
      mimeType: "application/json",
      buffer: Buffer.from(JSON.stringify(scheduleFile)),
    });
    await button("Preview schedule import").click();
    await exchange
      .getByRole("heading", { name: "CURE · revise", exact: true })
      .waitFor();
    await exchange
      .getByText(/Proposed inputs · Monitor curing and release/)
      .waitFor();
    await exchange.screenshot({
      path: "docs/design/web-schedule-exchange.png",
    });
    await fill("Schedule import reason", "Extend monitored curing period");
    await button("Apply reviewed schedule import").click();
    await exchange
      .getByText("Import recorded · 1 activity revision.", { exact: true })
      .waitFor();
    await page.reload();
    await button("Schedule").click();
    await page.getByText("Schedule import and export", { exact: true }).click();
    await exchange.getByText("Recorded imports (1)", { exact: true }).click();
    await exchange
      .getByRole("heading", { name: "Extend monitored curing period" })
      .waitFor();
    await exchange.getByText("CURE R2", { exact: true }).waitFor();
    await page
      .locator("summary")
      .filter({ hasText: /^Crew and equipment allocation$/ })
      .click();
    const staffing = page.getByRole("region", {
      name: "Crew and equipment allocation",
    });
    await staffing
      .getByText("Manage resource capacity", { exact: true })
      .click();
    await fill("Resource code", "CARP");
    await fill("Resource name", "Carpentry crew");
    await fill("Resource time zone", "America/New_York");
    await fill("Daily capacity", "4");
    await fill("Capacity effective from", "2027-03-01");
    await fill("Capacity change reason", "Published crew roster");
    await button("Save resource capacity").click();
    await staffing
      .getByText("Saved CARP revision 1.", { exact: true })
      .waitFor();
    await staffing
      .getByText("Reserve crew or equipment", { exact: true })
      .click();
    async function previewBooking(
      reference,
      qty,
      resource = "CARP · Carpentry crew (workers)",
    ) {
      await fill("Reservation reference", reference);
      await choose("Allocation resource", resource);
      await choose("Scheduled activity", "POUR · Place concrete");
      await fill("Reservation starts", "2027-03-15");
      await fill("Reservation ends", "2027-03-16");
      await fill("Units per working day", qty);
      await button("Preview reservation").click();
    }
    await previewBooking("POUR-1", "3");
    await staffing
      .getByText("2 working days · Minimum available 4 · Requested 3", {
        exact: true,
      })
      .waitFor();
    await fill("Reservation reason", "Formwork for north pier");
    await button("Confirm reservation").click();
    await staffing
      .getByText("Saved POUR-1 revision 1.", { exact: true })
      .waitFor();
    await previewBooking("POUR-2", "2");
    await staffing
      .getByText("Insufficient capacity on 2 working days.", { exact: true })
      .waitFor();
    assert.equal(await button("Confirm reservation").count(), 0);
    await fill("Resource code", "PUMP");
    await choose("Resource type", "Equipment · machines");
    await fill("Resource name", "Concrete pumps");
    await fill("Resource time zone", "America/New_York");
    await fill("Daily capacity", "2");
    await fill("Capacity effective from", "2027-03-01");
    await fill("Capacity change reason", "Confirmed pump fleet");
    await button("Save resource capacity").click();
    await staffing
      .getByText("Saved PUMP revision 1.", { exact: true })
      .waitFor();
    await previewBooking("PUMP-1", "1", "PUMP · Concrete pumps (machines)");
    await fill("Reservation reason", "Concrete placement at north pier");
    await button("Confirm reservation").click();
    await staffing
      .getByText("Saved PUMP-1 revision 1.", { exact: true })
      .waitFor();
    await page.reload();
    await button("Schedule").click();
    await page
      .locator("summary")
      .filter({ hasText: /^Crew and equipment allocation$/ })
      .click();
    await fill("Availability date", "2027-03-16");
    await button("Check daily availability").click();
    const available = staffing.getByRole("region", {
      name: "Daily availability",
    });
    await available
      .getByText("1 of 4 workers available · 3 reserved", { exact: true })
      .waitFor();
    await available
      .getByText("1 of 2 machines available · 1 reserved", { exact: true })
      .waitFor();
    await available
      .getByText("POUR-1 · POUR · 3 workers", { exact: true })
      .waitFor();
    await available.screenshot({
      path: "docs/design/web-resource-availability.png",
    });
    const reservation = staffing.getByRole("article", { name: "POUR-1" });
    await reservation
      .getByLabel("Release reason")
      .fill("Formwork complete and crew released");
    await reservation
      .getByRole("button", { name: "Release reservation" })
      .click();
    await reservation
      .getByRole("heading", { name: "POUR-1 · released" })
      .waitFor();
    await button("Check daily availability").click();
    await available
      .getByText("4 of 4 workers available · 0 reserved", { exact: true })
      .waitFor();
    const pastDay = "2026-11-20";
    async function setupAttendance(suffix, body) {
      const response = await page.request.post(
        origin + path + "/activity-network" + suffix,
        {
          headers: { Origin: origin },
          data: body,
        },
      );
      assert.equal(response.status(), 201, await response.text());
      return response.json();
    }
    await setupAttendance("/resources", {
      code: "PIER-DAY",
      name: "Pier attendance crew",
      kind: "crew",
      timeZone: "America/New_York",
      capacity: 4,
      effectiveFrom: "2026-11-01",
      expectedRevision: 0,
      reason: "Published crew roster",
      operation: randomUUID(),
    });
    await setupAttendance("", {
      code: "SITE-DAY",
      name: "Prepare pier formwork",
      task: view.tasks.find((t) => t.name === "Place pile cap concrete").id,
      calendar: "SITE",
      calendarRevision: 1,
      earliestStart: pastDay,
      duration: 1,
      predecessors: [],
      expectedRevision: 0,
      reason: "Site work",
      operation: randomUUID(),
    });
    const dayBooking = {
      reference: "DAY-17",
      resource: "PIER-DAY",
      activity: "SITE-DAY",
      starts: pastDay,
      ends: pastDay,
      quantity: 3,
      expectedRevision: 0,
    };
    const dayPreview = await setupAttendance("/resources/preview", dayBooking);
    await setupAttendance("/resources/reserve", {
      ...dayBooking,
      preview: dayPreview.preview,
      reason: "Pier crew reservation",
      operation: randomUUID(),
    });
    await button("Attendance").click();
    await fill("Attendance date", pastDay);
    await page.getByText("Manage worker roster", { exact: true }).click();
    await fill("Worker code", "W-17");
    await fill("Worker name", "Mira Rao");
    await choose("Roster crew", "PIER-DAY · Pier attendance crew");
    await fill("Roster effective from", pastDay);
    await fill("Roster change reason", "Assigned to pier crew");
    await button("Save worker roster").click();
    await fill("Worked hours", "7");
    await fill("Additional minutes", "35");
    await choose("Attendance reservation", "DAY-17 R1 · SITE-DAY");
    await fill("Attendance note", "Site sign-in sheet");
    await button("Save attendance").click();
    const dayRegister = page.getByRole("article", { name: "W-17 attendance" });
    await dayRegister
      .getByText("present · 7h 35m · PIER-DAY", { exact: true })
      .waitFor();
    await fill("Additional minutes", "55");
    await fill("Attendance note", "Checked supervisor sheet");
    await button("Save attendance").click();
    await dayRegister
      .getByText("present · 7h 55m · PIER-DAY", { exact: true })
      .waitFor();
    await page.reload();
    await button("Attendance").click();
    await fill("Attendance date", pastDay);
    await dayRegister
      .getByText("Attendance revisions", { exact: true })
      .click();
    await dayRegister
      .getByText(/R1 · present · 7h 35m.*DAY-17 R1.*Site sign-in sheet/)
      .waitFor();
    await dayRegister
      .getByText(/R2 · present · 7h 55m.*DAY-17 R1.*Checked supervisor sheet/)
      .waitFor();
    const attendanceComparison = page.getByRole("table", {
      name: "Crew attendance comparison",
    });
    assert.deepEqual(
      await attendanceComparison
        .getByRole("row")
        .filter({ hasText: "PIER-DAY" })
        .locator("td")
        .allTextContents(),
      ["3", "1", "0", "-2", "7h 55m"],
    );
    await page
      .getByRole("region", { name: "Workforce attendance" })
      .screenshot({ path: "docs/design/web-crew-attendance.png" });
    const dailyOutput = await field(
      path + "/reports",
      {
        operation: randomUUID(),
        task_id: view.tasks.find((t) => t.name === "Place pile cap concrete")
          .id,
        work_date: pastDay,
        quantity: "9.500",
        notes: "Pier section pour sheet",
        photo,
      },
      token,
    );
    const dailyDecision = await page.request.post(
      origin + path + "/reports/" + dailyOutput.data.id + "/review",
      {
        headers: { Origin: origin },
        data: { decision: "approved", version: 1 },
      },
    );
    assert.equal(dailyDecision.status(), 201, await dailyDecision.text());
    await page.reload();
    await button("Productivity").click();
    await fill("Productivity work date", pastDay);
    const productivity = page.getByRole("article", {
      name: "Place pile cap concrete productivity",
    });
    await productivity
      .getByText("1.200 m³ per worker-hour", { exact: true })
      .waitFor();
    await productivity
      .getByText("9.500 m³ approved · 475 linked worker minutes", {
        exact: true,
      })
      .waitFor();
    await productivity
      .getByText("Calculation evidence", { exact: true })
      .click();
    await productivity
      .getByText("9.500 m³ · Pier section pour sheet", { exact: true })
      .waitFor();
    await productivity
      .getByText(/W-17 .*attendance R2.*Checked supervisor sheet/)
      .waitFor();
    const evidenceUrl = await productivity
      .getByRole("link", { name: /Report photograph/ })
      .getAttribute("href");
    assert.equal((await page.request.get(origin + evidenceUrl)).status(), 200);
    await productivity.screenshot({
      path: "docs/design/web-workforce-productivity.png",
    });
    await setupAttendance("/resources", {
      code: "MACH",
      name: "Pump fleet",
      kind: "equipment",
      timeZone: "America/New_York",
      capacity: 2,
      effectiveFrom: "2026-11-01",
      expectedRevision: 0,
      reason: "Pump delivered",
      operation: randomUUID(),
    });
    const machinery = {
      ...dayBooking,
      reference: "MACH-17",
      resource: "MACH",
      quantity: 2,
    };
    const machinePreview = await setupAttendance(
      "/resources/preview",
      machinery,
    );
    await setupAttendance("/resources/reserve", {
      ...machinery,
      preview: machinePreview.preview,
      reason: "Pour equipment",
      operation: randomUUID(),
    });
    await button("Equipment").click();
    await fill("Equipment work date", pastDay);
    await page.getByText("Manage equipment assets", { exact: true }).click();
    await fill("Asset code", "PUMP-07");
    await fill("Machine name", "Line pump");
    await choose("Equipment pool", "MACH · Pump fleet");
    await fill("Asset effective date", pastDay);
    await fill("Asset change reason", "Arrived on site");
    await button("Save equipment asset").click();
    await fill("Shift reference", "DAY-01");
    await fill("Shift start", "08:00");
    await fill("Shift end", "12:00");
    await fill("Operating minutes", "165");
    await fill("Idle minutes", "35");
    await fill("Downtime minutes", "40");
    await fill("Downtime reason", "Hydraulic hose replacement");
    await choose("Equipment reservation", "MACH-17 R1 · SITE-DAY");
    await fill("Operator log note", "Morning log");
    await button("Save machine shift").click();
    const machineShift = page.getByRole("article", { name: "DAY-01 shift" });
    await machineShift.getByRole("button", { name: "Correct shift" }).click();
    await fill("Operating minutes", "170");
    await fill("Idle minutes", "30");
    await fill("Operator log note", "Checked hour meter");
    await button("Save machine shift").click();
    await page.getByText("Saved DAY-01 R2.", { exact: true }).waitFor();
    await page.reload();
    await button("Equipment").click();
    await fill("Equipment work date", pastDay);
    await machineShift.getByText("Shift revisions", { exact: true }).click();
    await machineShift
      .getByText(
        /R1 · Recorded.*165 min operating.*Hydraulic hose replacement.*MACH-17 R1.*Morning log/,
      )
      .waitFor();
    await machineShift
      .getByText(/R2 · Recorded.*170 min operating.*Checked hour meter/)
      .waitFor();
    const machineTotals = page.getByRole("table", {
      name: "Equipment utilization totals",
    });
    assert.deepEqual(
      await machineTotals
        .getByRole("row")
        .filter({ hasText: "MACH" })
        .locator("td")
        .allTextContents(),
      ["2", "1", "170", "30", "40", "70.8%"],
    );
    await machineTotals.screenshot({
      path: "docs/design/web-machine-utilization.png",
    });
    await button("Maintenance").click();
    await page.getByText("Schedule a service", { exact: true }).click();
    await fill("Service reference", "SR-17");
    await choose("Maintenance type", "Corrective");
    await fill("Planned service date", pastDay);
    await fill("Planned service work", "Repair pump delivery hose");
    await fill("Scheduling reason", "Pump lost pressure");
    await button("Save service plan").click();
    const service = page.getByRole("article", { name: "SR-17 service" });
    await service.getByRole("heading", { name: "SR-17 · scheduled" }).waitFor();
    await reviewer
      .getByRole("button", { name: "Maintenance", exact: true })
      .click();
    const fieldService = reviewer.getByRole("article", {
      name: "SR-17 service",
    });
    await fieldService.getByText("Complete service", { exact: true }).click();
    await fieldService.getByLabel("Date performed").fill(pastDay);
    await fieldService
      .getByLabel("Technician or service provider")
      .fill("Harbour plant fitter");
    await fieldService
      .getByLabel("Work performed")
      .fill("Replaced hose and verified pump pressure");
    await fieldService.getByLabel("Downtime evidence").selectOption({
      label:
        "DAY-01 R2 · " + pastDay + " · 40 min · Hydraulic hose replacement",
    });
    await fieldService
      .getByLabel("Service entry reason")
      .fill("Fitter returned the job sheet");
    await fieldService
      .getByRole("button", { name: "Save service completion" })
      .click();
    await fieldService
      .getByRole("heading", { name: "SR-17 · completed" })
      .waitFor();
    await button("Equipment").click();
    await fill("Equipment work date", pastDay);
    await machineShift.getByRole("button", { name: "Correct shift" }).click();
    await fill("Operator log note", "Clarified reason after fitter review");
    await button("Save machine shift").click();
    await page.getByText("Saved DAY-01 R3.", { exact: true }).waitFor();
    await page.reload();
    await button("Maintenance").click();
    await service
      .getByText(/DAY-01 R2 · 40 min down.*Shift has a newer revision/)
      .waitFor();
    await service.getByText("Service history", { exact: true }).click();
    await service
      .getByText(/R1 · scheduled.*Pump lost pressure.*Asha Shah/)
      .waitFor();
    await service
      .getByText(
        /R2 · completed.*DAY-01 R2.*Fitter returned the job sheet.*Ravi Kumar/,
      )
      .waitFor();
    await service.screenshot({
      path: "docs/design/web-equipment-maintenance.png",
    });
    await button("Rentals").click();
    await page
      .locator("summary")
      .filter({ hasText: /^Book equipment$/ })
      .click();
    await fill("Hire agreement reference", "HIRE-07");
    await fill("Planned hire date", pastDay);
    await fill("Planned off-hire date", "2026-11-26");
    await choose("Hire machine", "PUMP-07 · Line pump R1");
    await choose("Hire supplier", "SUP-01 · Coastal Supply R3");
    await choose("Rate basis", "Week prorated by calendar day");
    await fill("Hire rate", "100.0050");
    await fill(
      "Agreement terms",
      "Prorate the agreed weekly price through return",
    );
    await fill("Booking reason", "Approved plant hire");
    await page
      .getByText("Planned estimate · 7 days · INR 100.01", { exact: true })
      .waitFor();
    await button("Save hire booking").click();
    const hire = page.getByRole("article", { name: "HIRE-07 hire agreement" });
    await hire.getByText("Receive machine", { exact: true }).click();
    await hire
      .getByLabel("Actual on-hire date")
      .filter({ visible: true })
      .fill(pastDay);
    await hire
      .getByLabel("Movement or cancellation reason")
      .filter({ visible: true })
      .fill("Received at gate");
    await button("Confirm receive machine").click();
    await hire.getByText("Return machine", { exact: true }).click();
    await hire.getByLabel("Actual off-hire date").fill("2026-11-22");
    await hire
      .getByLabel("Movement or cancellation reason")
      .filter({ visible: true })
      .fill("Early return docket");
    await button("Confirm return machine").click();
    await hire
      .getByText("Returned hire estimate · 3 days · INR 42.86", { exact: true })
      .waitFor();
    await page.reload();
    await button("Rentals").click();
    await hire.getByText("Agreement history", { exact: true }).click();
    await hire
      .getByText(/R1 · Booked.*Planned INR 100.01.*Approved plant hire/)
      .waitFor();
    await hire
      .getByText(
        /R3 · Returned.*Received 2026-11-20.*Returned 2026-11-22.*INR 42.86.*Early return docket/,
      )
      .waitFor();
    await hire.screenshot({ path: "docs/design/web-equipment-rental.png" });
    await button("Retention").click();
    await reviewer
      .getByRole("button", { name: "Retention", exact: true })
      .click();
    async function retentionRequest(title, basis) {
      const panel = page
        .locator("details")
        .filter({ has: page.locator("summary", { hasText: title }) });
      await panel.locator("summary").click();
      await panel.getByLabel("Amount", { exact: true }).fill("3.25");
      await panel
        .getByLabel("Supporting document")
        .selectOption({ label: "Retention milestone record · Revision 1" });
      await panel.getByLabel("Contractual basis").fill(basis);
      await panel.getByRole("button", { name: "Submit request" }).click();
      await page
        .getByText("Retention request recorded.", { exact: true })
        .waitFor();
      await reviewer.getByRole("button", { name: "Refresh retention" }).click();
      await reviewer.getByLabel("Retention decision").selectOption("approved");
      await reviewer
        .getByLabel("Review basis")
        .fill("Reviewed the work order and issued record.");
      await reviewer
        .getByRole("button", { name: "Record retention decision" })
        .click();
      await reviewer
        .getByText("Retention decision recorded.", { exact: true })
        .waitFor();
    }
    await retentionRequest(
      "Request retention release",
      "Clause 7 milestone reached",
    );
    await reviewer
      .getByText("Outstanding · INR 4.75", { exact: true })
      .waitFor();
    await reviewer.reload();
    await reviewer
      .getByRole("button", { name: "Retention", exact: true })
      .click();
    await reviewer.getByText("Released · INR 3.25", { exact: true }).waitFor();
    const pinned = reviewer.getByRole("link", {
      name: "Retention milestone record · Revision 1",
    });
    const evidence = await reviewer.request.get(
      new URL(await pinned.getAttribute("href"), origin).href,
    );
    assert.equal(evidence.status(), 200);
    assert.equal(
      (await evidence.body()).toString("base64"),
      imageFixture("png", 64),
    );
    await reviewer.screenshot({
      path: "docs/design/web-retention-release.png",
      fullPage: true,
    });
    await button("Refresh retention").click();
    await retentionRequest(
      "Request restoration",
      "Restore the released amount for bill correction",
    );
    await reviewer
      .getByText("Outstanding · INR 8.00", { exact: true })
      .waitFor();
    await reviewer
      .getByRole("button", { name: "Contractor bills", exact: true })
      .click();
    await button("Contractor bills").click();
    await page.getByText("Request reversal of RA-001", { exact: true }).click();
    await fill("Reversal reason", "Contractor allocation needs correction.");
    await button("Submit reversal request").click();
    await page.getByText("Reversal · pending", { exact: true }).waitFor();
    await reviewer
      .getByRole("button", { name: "Refresh bills", exact: true })
      .click();
    await reviewer
      .getByText("Review reversal of RA-001", { exact: true })
      .click();
    await reviewer
      .getByLabel("Reversal decision", { exact: true })
      .selectOption("reversed");
    await reviewer
      .getByLabel("Decision reason", { exact: true })
      .fill("Verified correction against the order.");
    await reviewer
      .getByRole("button", { name: "Record reversal decision", exact: true })
      .click();
    await reviewer.getByText("RA-001 · reversed", { exact: true }).waitFor();
    await reviewer
      .getByText("Net reversal · INR -97.04", { exact: true })
      .waitFor();
    await reviewer.reload();
    await reviewer
      .getByRole("button", { name: "Contractor bills", exact: true })
      .click();
    await reviewer
      .getByText("Gross adjustment · INR -107.02", { exact: true })
      .waitFor();
    await reviewer
      .getByText("Effective billed gross on WO-001 · INR 0.00", { exact: true })
      .waitFor();
    await reviewer.screenshot({
      path: "docs/design/web-bill-reversal.png",
      fullPage: true,
    });
    const reversedValuation = await openValuations();
    await reversedValuation
      .getByText("Effective accepted bills · 0 · INR 0.00 gross", {
        exact: true,
      })
      .waitFor();
    await reversedValuation
      .getByText("Reversed bills · 1 · INR 107.02 gross removed", {
        exact: true,
      })
      .waitFor();
    await reversedValuation.screenshot({
      path: "docs/design/web-contractor-valuations.png",
    });
    await page.setViewportSize({ width: 390, height: 844 });
    const sourceActions = reversedValuation.locator(".valuation-actions");
    const sizes = await sourceActions.getByRole("button").evaluateAll((nodes) =>
      nodes.map((node) => {
        const rect = node.getBoundingClientRect();
        return {
          left: rect.left,
          right: rect.right,
          top: rect.top,
          bottom: rect.bottom,
          height: rect.height,
        };
      }),
    );
    assert.equal(sizes.length, 2);
    assert.ok(
      sizes.every(
        (rect) => rect.left >= 0 && rect.right <= 390 && rect.height >= 44,
      ),
    );
    assert.ok(
      sizes[1].top >= sizes[0].bottom || sizes[1].left > sizes[0].right,
    );
    await page.setViewportSize({ width: 1440, height: 920 });
    await reversedValuation
      .getByRole("button", { name: "Bill decisions for WO-001", exact: true })
      .click();
    await page
      .getByRole("heading", { name: "Reviewed valuation history" })
      .waitFor();
    await page
      .getByText("Gross adjustment · INR -107.02", { exact: true })
      .waitFor();
    await checkVariationBrowser(page, reviewer);
    await checkPaymentCertificationBrowser(page, reviewer);
    await checkPaymentDisbursementBrowser(page, reviewer);
    await checkExportBrowser(page);
    await checkReceivablesBrowser(page, reviewer);
    await checkCustomerReceiptsBrowser(page, reviewer);
    await checkPhase4Browser(page, reviewer);
    await checkPhase5Browser(page, reviewer);
    await checkPhase6Browser(page, reviewer);
    await checkPhase9Browser(page, reviewer);
    await checkPhase10Browser(page);
    await checkPhase11Browser(page, {
      photo: Buffer.from(photo, "base64"),
      reportUrl: origin + path + "/reports/" + dailyOutput.data.id + "/photo",
      taskId: view.tasks.find((t) => t.name === "Place pile cap concrete").id,
    });
    await checkPhase12Browser(page);
    await checkPhase15Browser(page);
    await button("Project setup").click();
    const drawingSession = await reviewerContext.newPage();
    await drawingSession.goto(origin);
    await drawingSession
      .getByRole("heading", { name: "Project overview", exact: true })
      .waitFor();
    await drawingSession
      .getByRole("button", { name: "Drawings", exact: true })
      .click();
    try {
      await drawingSession
        .getByRole("heading", { name: "Issue drawing", exact: true })
        .waitFor();
    } catch (err) {
      console.log(
        "DRAWING_SESSION_DEBUG:",
        drawingSession.url(),
        (await drawingSession.locator("body").innerText()).slice(0, 1500),
      );
      throw err;
    }
    await button("Refresh members").click();
    await page
      .getByText("Ravi Kumar · Project manager", { exact: true })
      .waitFor();
    const access = page.locator("details").filter({
      has: page.getByText("Manage access for Ravi Kumar", { exact: true }),
    });
    await access.locator("summary").click();
    await access
      .getByRole("button", { name: "Revoke project access", exact: true })
      .click();
    await page
      .getByText("Ravi Kumar · Project manager", { exact: true })
      .waitFor({ state: "detached" });
    const searchControl = drawingSession.getByRole("button", {
      name: "Search documents",
      exact: true,
    });
    if (await searchControl.isVisible()) await searchControl.click();
    await drawingSession
      .getByRole("heading", { name: "Issue drawing", exact: true })
      .waitFor({ state: "detached" });
    assert.equal(
      await drawingSession
        .getByRole("link", { name: "Open drawing ↗", exact: true })
        .count(),
      0,
    );
    await drawingSession.close();
    await reviewer.evaluate(() => window.dispatchEvent(new Event("focus")));
    await reviewer
      .getByRole("alert")
      .filter({ hasText: "Project unavailable" })
      .waitFor();
    assert.equal(
      await reviewer.getByText("INR 107.02 committed", { exact: true }).count(),
      0,
    );
    assert.equal(
      await reviewer.getByRole("table", { name: "RA-001 allocations" }).count(),
      0,
    );
  } finally {
    await reviewerContext.close();
  }
  assert.deepEqual(errors, []);
  console.log(
    "PASS: field reporting, BOQ import, measurements, materials, returned and approved requisition revisions, work orders, contractor billing, retention reconciliation and manager access.",
  );
} catch (e) {
  console.log(
    (await page.locator("body").innerText())
      .replace(/[A-Za-z0-9_-]{40,}/g, "[redacted]")
      .slice(0, 2800),
  );
  throw e;
} finally {
  await browser.close();
}
