import { chromium } from "playwright-core";
import { randomUUID, sign } from "node:crypto";
import { account, post, origin } from "./office-browser.mjs";
import assert from "node:assert/strict";
// Receives only a generated test key in memory from the isolated test service.
export async function testPlanActivation(privateKey) {
  const browser = await chromium.launch({ channel: "msedge" });
  try {
    const { page, context } = await account(browser, "Company owner");
    page.setDefaultTimeout(10000);
    await page.setViewportSize({ width: 390, height: 844 });
    const company = await post(context, "/v1/companies", {
      name: "Example Construction",
    });
    await page.goto(origin);
    await page
      .getByText("Activate or renew a company plan", { exact: true })
      .click();
    const input = page.getByLabel("Plan approval file");
    const load = async (o) =>
      input.setInputFiles({
        name: "approval.json",
        mimeType: "application/json",
        buffer: Buffer.from(JSON.stringify(o)),
      });
    const plan = {
      operation: randomUUID(),
      planName: "Approved pilot",
      status: "active",
      effectiveFrom: "2020-01-01",
      expiresOn: "2099-12-31",
      enabledModules: ["core", "handover"],
      maxActiveProjects: 1,
      reason: "Pilot approval",
    };
    const bytes = Buffer.from(
      JSON.stringify(["construction-os/plan/v1", company.id, 0, plan]),
    );
    const grant = {
      company: company.id,
      plan: {
        ...plan,
        vendorGrant: {
          expectedRevision: 0,
          signature: sign(null, bytes, privateKey).toString("base64"),
        },
      },
    };
    await load({ ...grant, company: randomUUID() });
    await page.getByText(/different company/).waitFor();
    await load(grant);
    const apply = page.getByRole("button", { name: "Verify and apply plan" });
    await apply.waitFor();
    await page.getByRole("button", { name: "Cancel", exact: true }).click();
    assert.equal(await apply.count(), 0);
    await load({ ...grant, plan: { ...grant.plan, maxActiveProjects: 5 } });
    await apply.click();
    await page
      .getByRole("alert")
      .filter({ hasText: /vendor approval/ })
      .waitFor();
    await load(grant);
    await apply.click();
    await page.getByText(/Current plan Approved pilot .*revision 1/).waitFor();
    assert.ok(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth + 1,
      ),
    );
    await page.reload();
    await page
      .getByLabel("Project name", { exact: true })
      .fill("Authorised site");
    await page
      .getByRole("button", { name: "Create project", exact: true })
      .click();
    await page
      .getByRole("heading", { level: 1, name: "Project setup" })
      .waitFor();
    assert.equal(
      (
        await context.request.get(
          origin + "/v1/companies/" + company.id + "/enterprise",
        )
      ).status(),
      200,
    );
    console.log(
      "390 px: wrong company, preview, cancel, tampered quota denial, signed activation, reload and project creation verified.",
    );
  } finally {
    await browser.close();
  }
}
