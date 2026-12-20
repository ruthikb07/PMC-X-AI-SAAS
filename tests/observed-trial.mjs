import { chromium } from "playwright-core";
import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";
import { test } from "node:test";
test("The first-use trial sheet stores no fake results, distinguishes errors from completion and exports data", async (t) => {
  const b = await chromium.launch({ channel: "msedge" });
  t.after(() => b.close());
  const p = await b.newPage({ viewport: { width: 360, height: 760 } });
  await p.goto(pathToFileURL("docs/design/field-trial/index.html").href);
  assert.equal(await p.locator("#rows li").count(), 0);
  assert.equal(
    await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
    true,
  );
  await p.selectOption("#role", "3");
  assert.match(await p.innerText("#goal"), /eight bags/);
  for (const issue of [true, false]) {
    await p.click("#start");
    await p.selectOption("#outcome", "Completed alone");
    if (issue) await p.check("#error");
    await p.click("#save");
  }
  await p.reload();
  assert.match(await p.innerText("#score"), /1 of 2/);
  assert.match(await p.innerText("#notice"), /Stop the pilot/);
  const [d] = await Promise.all([
    p.waitForEvent("download"),
    p.click("#export"),
  ]);
  const records = JSON.parse(
    await (
      await d.createReadStream()
    )
      .toArray()
      .then((xs) => Buffer.concat(xs).toString()),
  );
  assert.equal(records.length, 2);
  await p.click("#undo");
  await p.click("#undo");
  assert.equal(await p.locator("#rows li").count(), 0);
});
