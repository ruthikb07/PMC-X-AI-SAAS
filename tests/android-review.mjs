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
  if (workflow === "requisition") {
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
