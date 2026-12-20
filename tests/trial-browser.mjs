import { chromium, webkit } from "playwright-core";
import { pathToFileURL } from "node:url";
import { resolve } from "node:path";
import assert from "node:assert/strict";
const file = pathToFileURL(resolve("docs/design/field-trial/index.html")).href;
for (const [type, settings] of [
  [chromium, { channel: "msedge" }],
  [webkit, {}],
]) {
  const browser = await type.launch(settings);
  try {
    const page = await browser.newPage({
      viewport: { width: 390, height: 844 },
    });
    page.setDefaultTimeout(5000);
    await page.goto(file);
    const roles = await page.locator("#role option").allTextContents();
    assert.equal(roles.length, 5);
    assert.equal(
      await page.locator("#threshold").count(),
      1,
      "No first-use threshold or repeat timing feedback",
    );
    const entry = async (role, help = false, error = false, repeat = false) => {
      await page.selectOption("#role", { label: role });
      await page.click("#start");
      await page.selectOption("#outcome", {
        label: help ? "Needed help" : "Completed alone",
      });
      if (error) await page.check("#error");
      if (repeat) await page.check("#repeat");
      await page.click("#save");
    };
    for (const role of roles)
      for (let j = 0; j < 3; j++)
        await entry(role, role === roles[3] && j === 1);
    const text = () => page.locator("#threshold").innerText();
    assert.match(await text(), /repeat/i);
    assert.doesNotMatch(await text(), /thresholds met/i);
    await page.selectOption("#role", { label: roles[0] });
    await page.check("#timedPhoto");
    await page.click("#start");
    await page.selectOption("#outcome", { label: "Completed alone" });
    await page.click("#save");
    assert.match(await text(), /thresholds met/i);
    await page.reload();
    assert.match(await text(), /thresholds met/i);
    await entry(roles[0], false, true, true);
    assert.match(await text(), /stop/i);
    await page.click("#undo");
    assert.match(await text(), /thresholds met/i);
    await page.click("#undo");
    await page.click("#undo");
    await entry(roles[4], true);
    assert.match(await text(), /13 of 15/i);
    assert.equal(
      await page.evaluate(() => document.documentElement.scrollWidth),
      390,
    );
    const download = page.waitForEvent("download");
    await page.click("#export");
    const data = JSON.parse(
      await (
        await import("node:fs/promises")
      ).readFile(await (await download).path(), "utf8"),
    );
    assert.equal(data.length, 15);
    console.log(
      type.name(),
      "390px: five roles, separate repeat timing, first-use count, critical stop, undo, reload and download verified with synthetic inputs.",
    );
  } finally {
    await browser.close();
  }
}
