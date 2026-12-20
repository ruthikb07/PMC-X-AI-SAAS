import { chromium } from "playwright-core";

// The native test creates one isolated manager. Keep credentials off the
// command line and out of browser screenshots.
let input = "";
for await (const chunk of process.stdin) input += chunk;
const { email, password, workflow, expectedNote, expectedProgress } =
  JSON.parse(input);
const browser = await chromium.launch({ channel: "msedge", headless: true });
try {
  const page = await browser.newPage();
  const button = (name) => page.getByRole("button", { name, exact: true });
  const origin = process.env.WEB_TEST_ORIGIN ?? "http://127.0.0.1:3210";
  if (!["127.0.0.1", "localhost"].includes(new URL(origin).hostname))
    throw Error("Local test origin required.");
  await page.goto(origin);
  await page.getByLabel("Email", { exact: true }).fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await button("Sign in").click();
  await button("All tools").click();
  if (workflow === "incident") {
    await button("Incident reports").click();
    const incident = page.getByRole("article", {
      name: "NM-FIELD",
      exact: true,
    });
    await incident
      .getByText("Prior observation · Gate latch observation")
      .waitFor();
    const link = await incident
      .getByRole("link", { name: "Original incident photograph" })
      .getAttribute("href");
    if (
      (await page.request.get(new URL(link, page.url()).href)).status() !== 200
    )
      throw Error("Office cannot open the incident photograph.");
    await incident
      .getByRole("button", { name: "Appoint investigator" })
      .click();
    await incident
      .getByLabel("Investigator", { exact: true })
      .selectOption({ label: "Native QA engineer" });
    await incident
      .getByLabel("Decision note")
      .fill("Obtain the gate crew account");
    await incident.getByLabel("Investigation due").fill("2099-02-01");
    await incident
      .getByRole("button", { name: "Save investigation record" })
      .click();
    await incident.getByText("Investigation history (1)").waitFor();
  } else if (workflow === "safety") {
    await button("Safety observations").click();
    const observation = page.getByRole("article", {
      name: "Loose access gate",
      exact: true,
    });
    await observation.getByRole("button", { name: "Assign follow-up" }).click();
    await observation
      .getByLabel("Response owner", { exact: true })
      .selectOption({ label: "Native QA engineer" });
    await observation
      .getByLabel("Follow-up note")
      .fill("Supervisor to inspect the reported gate");
    await observation.getByLabel("Response due").fill("2099-02-01");
    await observation.getByRole("button", { name: "Save follow-up" }).click();
    await observation.getByText("Follow-up history (1)").waitFor();
  } else if (workflow === "snag") {
    await button("Snag lists").click();
    const list = page.getByRole("article", { name: "SN-ANDROID", exact: true });
    const item = list.getByRole("region", { name: "Podium edge", exact: true });
    await item.getByText("Repair history (2)", { exact: true }).click();
    const href = await item
      .getByRole("link", { name: "Repair photograph · R1" })
      .getAttribute("href");
    const file = await page.request.get(new URL(href, page.url()).href);
    if (file.status() !== 200 || !(await file.body()).length)
      throw Error("Native repair photograph unavailable.");
    await item.getByRole("button", { name: "Verify repair" }).click();
    await item
      .getByLabel("Inspection finding")
      .fill("Inspected the repaired corner");
    await item.getByRole("button", { name: "Save repair record" }).click();
    await list.getByRole("button", { name: "Close walkdown" }).click();
    await list
      .getByLabel("Closure finding")
      .fill("Field repair and photograph checked");
    await list.getByRole("button", { name: "Confirm closure" }).click();
    await list.getByRole("heading", { name: "SN-ANDROID · Closed" }).waitFor();
  } else if (workflow === "defect") {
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
      .filter({ hasText: expectedNote || "North bay formwork checked" })
      .waitFor();
    await page.getByLabel("Decision", { exact: true }).selectOption("approved");
    await button("Record decision").click();
    await page.getByText("approved", { exact: true }).waitFor();
    await button("Overview").click();
    await page.reload();
    await page
      .getByText(expectedProgress || "1.375 / 12 m³", { exact: true })
      .waitFor();
    await button("Activity").click();
    await page.getByText("report approved", { exact: true }).waitFor();
  }
} finally {
  await browser.close();
}
