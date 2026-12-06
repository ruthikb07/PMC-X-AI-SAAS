import { chromium } from "playwright-core";

// The native test creates one isolated manager. Keep credentials off the
// command line and out of browser screenshots.
let input = "";
for await (const chunk of process.stdin) input += chunk;
const { email, password, workflow } = JSON.parse(input);
const browser = await chromium.launch({ channel: "msedge", headless: true });
try {
  const page = await browser.newPage();
  const button = (name) => page.getByRole("button", { name, exact: true });
  await page.goto("http://127.0.0.1:3210");
  await page.getByLabel("Email", { exact: true }).fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await button("Sign in").click();
  if (workflow === "defect") {
    await button("Field defects").click();
    const defect = page.getByRole("article", { name: "Podium chip" });
    await defect.getByText("Edge damaged near joint").waitFor();
    await defect
      .getByRole("button", { name: "Assign for disposition" })
      .click();
    await page.getByLabel("Case reference").fill("NCR-NATIVE");
    await page
      .getByLabel("Non-conformance description")
      .fill("Inspect the reported podium edge");
    await page
      .getByLabel("Responsible person")
      .selectOption({ label: "Native QA engineer" });
    await page.getByLabel("Target date").fill("2099-12-31");
    await button("Save new case").click();
    await page.getByRole("heading", { name: "NCR-NATIVE · Open" }).waitFor();
  } else if (workflow === "inspection") {
    await button("Inspections").click();
    const record = page
      .getByRole("article")
      .filter({ hasText: "Pier edge · Awaiting review" });
    await record.getByText("Failed · Surface", { exact: true }).waitFor();
    const path = await record
      .getByRole("link", { name: "Inspection photograph" })
      .getAttribute("href");
    const file = await page.request.get(new URL(path, page.url()).href);
    if (file.status() !== 200 || !(await file.body()).length)
      throw Error("Original Android photograph unavailable.");
    await record.getByLabel("Inspection decision").selectOption("returned");
    await record
      .getByLabel("Inspection review reason")
      .fill("Repair the edge and photograph it again");
    await record
      .getByRole("button", { name: "Save inspection review" })
      .click();
    await page.getByText("Pier edge · Returned", { exact: true }).waitFor();
  } else if (workflow === "requisition") {
    await button("Requisitions").click();
    await page
      .getByRole("table", { name: "MR-1 revision 1 items" })
      .getByText("7.250 bag", { exact: true })
      .waitFor();
    await page.getByLabel("Requisition decision").selectOption("approved");
    await page
      .getByLabel("Review note (required for return)")
      .fill("Verified the footing package quantities.");
    await button("Record requisition decision").click();
    await page
      .getByRole("heading", { name: "MR-1 · Revision 1 · approved" })
      .waitFor();
  } else {
    await button("Reports").click();
    await page
      .locator("article.report p")
      .filter({ hasText: "North bay formwork checked" })
      .waitFor();
    await button("Record decision").click();
    await page.getByText("approved", { exact: true }).waitFor();
    await button("Overview").click();
    await page.reload();
    await page.getByText("1.375 / 12 m³", { exact: true }).waitFor();
    await button("Activity").click();
    await page.getByText("report approved", { exact: true }).waitFor();
  }
} finally {
  await browser.close();
}
