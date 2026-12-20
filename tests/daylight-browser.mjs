import { chromium } from "playwright-core";
import { account, origin, post } from "./office-browser.mjs";
import { routes } from "../apps/web/app/lib/workspace-routes.ts";
import { mkdir } from "node:fs/promises";
const b = await chromium.launch({ channel: "msedge" });
const directory = process.env.UX_SCREENSHOTS;
const issues = new Set();
const failures = [];
try {
  const { context, page } = await account(b, "Meera Shah");
  const night = process.env.COS_THEME === "night";
  if (night)
    await context.addInitScript(() =>
      localStorage.setItem("cos.appearance", "night"),
    );
  console.log("Appearance", night ? "night" : "day");
  const c = await post(context, "/v1/companies", {
    name: "Westbridge Projects",
  });
  const { id } = await post(context, "/v1/companies/" + c.id + "/projects", {
    name: "Orchard Heights",
  });
  if (directory) await mkdir(directory, { recursive: true });
  await page.setViewportSize({ width: 1280, height: 922 });
  page.setDefaultTimeout(15000);
  for (const { slug, label } of routes) {
    try {
      await page.goto(origin + "/projects/" + id + "/" + slug);
      await page
        .getByRole("heading", {
          level: 1,
          name: label === "Overview" ? "Project overview" : label,
          exact: true,
        })
        .waitFor();
      await page.waitForFunction(
        () =>
          !/(Opening workspace|Loading (project|module))…/.test(
            document.querySelector("main")?.innerText ?? "Loading module…",
          ),
      );
      await page.waitForTimeout(350);
      if (slug !== "overview")
        await page.getByRole("navigation", { name: "On this page" }).waitFor();
      if (night)
        await page.waitForFunction(
          () => document.documentElement.dataset.theme === "night",
        );
      const result = await page.evaluate(() => {
        const bad = new Set(),
          lum = (channels) =>
            channels
              .slice(0, 3)
              .reduce(
                (v, t, i) =>
                  v +
                  [0.2126, 0.7152, 0.0722][i] *
                    (t <= 10 ? t / 3294.6 : ((t / 255 + 0.055) / 1.055) ** 2.4),
                0,
              );
        const color = (s) =>
          (s.match(/[\d.]+/g) || []).map(
            (v, i) =>
              Number(v) * (s.startsWith("color(srgb") && i < 3 ? 255 : 1),
          );
        for (const el of document.querySelectorAll("main *")) {
          if (
            !(el instanceof HTMLElement) ||
            !el.offsetHeight ||
            el.closest(":disabled, [hidden], svg") ||
            !Array.from(el.childNodes).some(
              (t) => t.nodeType === 3 && t.textContent.trim(),
            )
          )
            continue;
          const fg = getComputedStyle(el).color;
          let parent = el,
            bg;
          while (parent) {
            const st = getComputedStyle(parent);
            if (st.backgroundImage !== "none") break;
            const c = color(st.backgroundColor);
            if (c.length === 3 || c[3] > 0.9) {
              bg = st.backgroundColor;
              break;
            }
            parent = parent.parentElement;
          }
          if (!bg) continue;
          const a = lum(color(fg)),
            b = lum(color(bg)),
            ratio = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
          if (ratio < 4.49)
            bad.add([el.tagName, el.className, fg, bg].join(" "));
        }
        return {
          bad: [...bad],
          width: document.documentElement.scrollWidth,
          forms: document.querySelectorAll("main form").length,
        };
      });
      console.log(
        slug,
        result.forms,
        "forms",
        result.bad.length,
        "contrast issues",
      );
      if (result.width > 1280) failures.push(slug + " width " + result.width);
      for (const item of result.bad) issues.add(item);
      if (
        directory &&
        [
          "boq",
          "schedule",
          "cash-flow",
          "inspections",
          "project-setup",
          "drawings",
          "issues-site-log",
          "workflow-inbox",
          "stock",
          "ai-intelligence",
          "attendance",
          "equipment",
          "budgets",
          "project-execution",
          "control-tower",
          "cost-codes",
          "suppliers",
          "handover-packages",
        ].includes(slug)
      )
        await page.screenshot({ path: directory + "/" + slug + ".png" });
    } catch (e) {
      failures.push(slug + ": " + e.message.split("\n")[0]);
    }
  }
  console.log("Desktop pages", routes.length, "failures", failures);
  console.log("Contrast pairs", issues.size, [...issues]);
  if (failures.length || issues.size) process.exitCode = 1;
} finally {
  await b.close();
}
