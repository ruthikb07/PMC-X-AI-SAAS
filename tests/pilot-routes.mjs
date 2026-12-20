import assert from "node:assert/strict";
import { chromium } from "playwright-core";
import { account, origin, post } from "./office-browser.mjs";
import { projectRoles } from "../packages/contracts/roles.ts";
import { routes, canOpen } from "../apps/web/app/lib/workspace-routes.ts";
import { workspaceHubs } from "../apps/web/app/lib/workspace-hubs.ts";
import { help } from "../apps/web/app/lib/task-help.ts";

const browser = await chromium.launch({ channel: "msedge" });
const failed = [];
let count = 0;
try {
  const owner = await account(browser, "Walkthrough owner");
  const c = await post(owner.context, "/v1/companies", {
    name: "Usability trial",
  });
  const project = await post(
    owner.context,
    "/v1/companies/" + c.id + "/projects",
    { name: "Blank project" },
  );
  const base = "/v1/projects/" + project.id;
  for (const role of projectRoles) {
    const user =
      role === "manager" ? owner : await account(browser, "Trial " + role);
    if (user !== owner) {
      const { code } = await post(owner.context, base + "/invitations", {
        email: user.email,
        role,
      });
      await post(user.context, "/v1/join", { code });
    }
    const allowed = routes.filter((r) => canOpen(role, r));
    assert.deepEqual(
      workspaceHubs(role)
        .flatMap((h) => h.items.map((r) => r.slug))
        .sort(),
      allowed.map((r) => r.slug).sort(),
    );
    const page = user.page;
    await page.setViewportSize({ width: 390, height: 844 });
    page.setDefaultTimeout(12500);
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.name));
    page.on("response", (r) => {
      if (r.status() >= 500) errors.push("HTTP " + r.status());
    });
    let first = true;
    for (const route of allowed) {
      errors.length = 0;
      const path = "/projects/" + project.id + "/" + route.slug;
      try {
        assert.ok(help[route.label]?.length > 15);
        if (first) {
          await page.goto(origin + path);
          await page
            .getByRole("button", { name: "All tools", exact: true })
            .click();
          first = false;
        } else {
          const button = page
            .getByRole("navigation", { name: "Workspace modules" })
            .getByRole("button", { name: route.label, exact: true });
          await button.click();
          await page.waitForURL(
            (u) => u.origin === origin && u.pathname === path,
          );
        }
        await page
          .getByRole("heading", {
            name: route.label === "Overview" ? "Project overview" : route.label,
            exact: true,
            level: 1,
          })
          .waitFor();
        await page.waitForFunction(
          () =>
            document.querySelector("main")?.innerText.length > 50 &&
            !/Loading (project|module)…/.test(
              document.querySelector("main").innerText,
            ),
        );
        await page.waitForTimeout(230);
        const state = await page.evaluate(() => ({
          width: document.documentElement.scrollWidth,
          alerts: [...document.querySelectorAll("main [role=alert]")]
            .filter((x) => x.innerText.trim() && x.offsetWidth > 0)
            .map((x) => x.innerText.slice(0, 100)),
        }));
        if (state.width > 390) errors.push("width " + state.width);
        if (state.alerts.length)
          errors.push("visible alert " + state.alerts.join(" "));
        if (errors.length) throw Error(errors.join(", "));
      } catch (e) {
        const issue =
          role +
          " / " +
          route.slug +
          " / " +
          e.message.split("\n")[0].slice(0, 155);
        failed.push(issue);
        console.log("REVIEW", issue);
        first = true;
        await page
          .evaluate(() => sessionStorage.removeItem("cos.fullMenu"))
          .catch(() => {});
      }
      count++;
    }
    console.log(role, allowed.length, "permitted pages checked");
    if (user !== owner) await user.context.close();
  }
  console.log(count, "role and page visits.", failed.length, "require review.");
  if (failed.length) process.exitCode = 1;
} finally {
  await browser.close();
}
