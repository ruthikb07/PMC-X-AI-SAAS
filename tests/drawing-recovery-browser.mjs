import { PNG } from "pngjs";
import { randomBytes } from "node:crypto";
import { chromium, webkit } from "playwright-core";
import { account, origin, post } from "./office-browser.mjs";
import { imageFixture } from "./image.mjs";
import assert from "node:assert/strict";
for (const [engine, options] of [
  [chromium, { channel: "msedge" }],
  [webkit, {}],
]) {
  const b = await engine.launch(options);
  try {
    const { context, page } = await account(b, "Drawing manager");
    const company = await post(context, "/v1/companies", {
      name: "Drawing retry",
    });
    const project = await post(
      context,
      "/v1/companies/" + company.id + "/projects",
      { name: "New site" },
    );
    const base = origin + "/v1/projects/" + project.id + "/documents";
    const file = Buffer.from(imageFixture("png", 51), "base64");
    const revisions = [];
    await page.setViewportSize({ width: 390, height: 844 });
    page.setDefaultTimeout(10000);
    await page.goto(origin + "/projects/" + project.id + "/drawings");
    const form = page.locator("form").filter({
      has: page.getByRole("heading", { name: "Issue drawing", exact: true }),
    });
    const issue = form.getByRole("button", {
      name: "Issue revision",
      exact: true,
    });
    const name = form.locator("input[name=name]");
    await page.getByRole("button", { name: "Upload a drawing" }).click();
    assert.ok(await name.evaluate((e) => e === document.activeElement));
    const fileInput = form.locator("input[type=file]");
    await fileInput.setInputFiles({
      name: "Large.pdf",
      mimeType: "application/pdf",
      buffer: Buffer.alloc(4500001),
    });
    assert.equal(
      await issue.isDisabled(),
      true,
      "An oversized file must be flagged before upload",
    );
    await form.getByRole("alert").filter({ hasText: "4.5 MB" }).waitFor();
    await fileInput.setInputFiles({
      name: "Empty.png",
      mimeType: "image/png",
      buffer: Buffer.alloc(0),
    });
    await form.getByRole("alert").filter({ hasText: "empty" }).waitFor();
    await fileInput.setInputFiles({
      name: "Level 1.png",
      mimeType: "image/png",
      buffer: file,
    });
    await page.waitForFunction(
      () =>
        document.querySelector(".drawing-issue input[name=name]").value ===
        "Level 1",
    );
    assert.equal(await form.getByRole("alert").count(), 0);
    assert.equal(await issue.isEnabled(), true);
    await name.fill("Lift core");
    await form
      .locator("input[type=file]")
      .setInputFiles({ name: "lift.png", mimeType: "image/png", buffer: file });
    // Looking up another drawing should never discard a selected file.
    const find = page.locator("input[name=query]");
    await find.fill("Missing");
    const searchPath = base + "/search?";
    await page.route(
      searchPath + "**",
      async (route) => {
        await new Promise((resolve) => setTimeout(resolve, 300));
        await route.continue();
      },
      { times: 1 },
    );
    await page.getByRole("button", { name: "Search documents" }).click();
    await page.getByText("No matching documents.", { exact: true }).waitFor();
    await name.waitFor();
    assert.equal(
      await name.inputValue(),
      "Lift core",
      "Search must preserve the draft",
    );
    assert.equal(
      await form
        .locator("input[type=file]")
        .evaluate((el) => el.files[0]?.name),
      "lift.png",
    );
    await form.getByText("Next issue · Revision 1").waitFor();
    const advanced = page
      .locator("details")
      .filter({ has: page.locator("select[name=status]") });
    assert.equal(await advanced.evaluate((e) => e.open), false);
    await advanced.locator("summary").focus();
    await page.keyboard.press("Enter");
    await page.getByLabel("Revision status").selectOption("historical");
    await page.getByRole("button", { name: "Search documents" }).click();
    await page.getByText("No matching documents.", { exact: true }).waitFor();
    await advanced.locator("summary").click();
    await advanced.locator("summary").filter({ hasText: "1 active" }).waitFor();
    await page.getByRole("button", { name: "Clear search" }).click();
    assert.equal(await find.inputValue(), "");
    assert.equal(await page.getByLabel("Revision status").inputValue(), "all");
    await page.waitForFunction(
      () =>
        !document.querySelector(".vault-filters button[type=submit]").disabled,
    );
    assert.equal(await name.inputValue(), "Lift core");
    for (const width of [320, 390, 820, 1366]) {
      await page.setViewportSize({ width, height: 844 });
      assert.ok(
        await page.evaluate(
          () =>
            document.documentElement.scrollWidth <=
            document.documentElement.clientWidth,
        ),
        "No horizontal scrolling at " + width,
      );
      assert.ok(
        await find.evaluate((field) => {
          const style = getComputedStyle(field);
          const probe = document.createElement("canvas").getContext("2d");
          probe.font = style.fontSize + " " + style.fontFamily;
          return (
            probe.measureText(field.placeholder).width <=
            field.clientWidth -
              parseFloat(style.paddingLeft) -
              parseFloat(style.paddingRight)
          );
        }),
        "Search hint must fit at " + width,
      );
      if (process.env.DRAWING_SHOTS && engine === chromium) {
        await form.scrollIntoViewIfNeeded();
        await page.screenshot({
          path: process.env.DRAWING_SHOTS + "/drawing-" + width + ".png",
        });
      }
    }
    await page.setViewportSize({ width: 390, height: 844 });
    console.log(
      engine.name(),
      "search preserved file and name, keyboard filters cleared, 320/390/820/1366px fit",
    );
    await page.route(base, async (route) => {
      if (route.request().method() !== "POST") return route.continue();
      revisions.push(route.request().postData());
      const res = await route.fetch();
      if (revisions.length === 1)
        await form
          .getByRole("status")
          .filter({ hasText: "Uploading" })
          .waitFor();
      assert.equal(res.status(), 201);
      if (revisions.length === 1) return route.abort("failed");
      await route.fulfill({ response: res });
    });
    const refreshed = page.waitForResponse(
      (r) =>
        r.url() === base + "?includePdf=true" &&
        r.status() === 200 &&
        revisions.length === 1,
    );
    await issue.click();
    await refreshed;
    await page.waitForTimeout(450);
    const retry = form.getByRole("button", { name: "Retry same revision" });
    await retry.waitFor();
    assert.equal(await name.isDisabled(), true);
    assert.equal(await form.locator("input[type=file]").isDisabled(), true);
    assert.equal(await issue.count(), 0);
    await retry.click();
    await form
      .getByRole("status")
      .filter({ hasText: /issued/i })
      .waitFor();
    const list = async () =>
      await (await context.request.get(base + "?includePdf=true")).json();
    const docs = await list();
    assert.deepEqual(
      docs.map((x) => x.revision),
      [1],
      "Lost reply must not create revision 2",
    );
    assert.equal(revisions.length, 2);
    assert.equal(revisions[0], revisions[1]);
    assert.equal(await retry.count(), 0);
    await name.fill("Lift core");
    await form.locator("input[type=file]").setInputFiles({
      name: "updated.png",
      mimeType: "image/png",
      buffer: Buffer.from(imageFixture("png", 67), "base64"),
    });
    await form.getByText("Next issue · Revision 2").waitFor();
    await issue.click();
    await form.getByText(/Revision 2 issued/).waitFor();
    await page.reload();
    assert.deepEqual(
      (await list()).map((x) => x.revision),
      [2, 1],
    );
    await fileInput.setInputFiles({
      name: "Lift core.png",
      mimeType: "image/png",
      buffer: file,
    });
    assert.equal(
      await name.inputValue(),
      "",
      "An existing drawing revision must require an explicit choice",
    );
    await name.fill("Unsent drawing");
    await form
      .locator("input[type=file]")
      .setInputFiles({ name: "test.png", mimeType: "image/png", buffer: file });
    await page.route(base, (route) => route.abort("failed"), { times: 1 });
    await issue.click();
    await retry.waitFor();
    await form.getByRole("button", { name: "Clear this form" }).click();
    await issue.waitFor();
    assert.equal(await name.inputValue(), "");
    assert.equal(await form.locator("input[type=file]").inputValue(), "");
    assert.equal((await list()).length, 2);
    const full = PNG.sync.write({
      width: 256,
      height: 256,
      data: randomBytes(256 * 256 * 4),
    });
    // WebKit's automation protocol omits Blob request bodies. Let the
    // browser do the real upload and discard only the completed reply.
    await page.unroute(base);
    await page.evaluate((base) => {
      const send = window.fetch.bind(window);
      window.drawingTraffic = [];
      window.fetch = async (input, init) => {
        const url = new URL(input, location.href).href;
        if (init?.method !== "POST" || ![base, base + "/receipt"].includes(url))
          return send(input, init);
        const res = await send(input, init);
        window.drawingTraffic.push({
          url,
          status: res.status,
          bytes: new Blob([init.body]).size,
          type: new Headers(init.headers).get("content-type"),
        });
        if (url === base) {
          await res.arrayBuffer();
          throw new TypeError("Lost reply after commit");
        }
        return res;
      };
    }, base);
    await name.fill("Store room");
    await form
      .locator("input[type=file]")
      .setInputFiles({ name: "plan.png", mimeType: "image/png", buffer: full });
    await issue.click();
    await form.getByText(/Store room.*Revision 1 issued/).waitFor();
    const traffic = await page.evaluate(() => window.drawingTraffic);
    assert.deepEqual(
      traffic.map(({ url, status, type }) => [url, status, type]),
      [
        [base, 201, "application/octet-stream"],
        [base + "/receipt", 200, "application/json"],
      ],
    );
    assert.ok(
      traffic[0].bytes > full.length && traffic[0].bytes <= full.length + 2049,
    );
    assert.ok(traffic[1].bytes > 0 && traffic[1].bytes < 1024);
    const saved = (await list()).filter((r) => r.name === "Store room");
    assert.equal(saved.length, 1);
    const download = await context.request.get(base + "/" + saved[0].id + "/1");
    assert.equal(download.status(), 200);
    assert.deepEqual(await download.body(), full);
    console.log(
      engine.name(),
      "one large file POST, dropped reply, one small receipt query confirmed revision 1",
    );
    console.log(
      "Clearing an unconfirmed request sent nothing and removed the selected file.",
    );
    console.log(
      engine.name(),
      "390px: lost response after commit, retry used identical request, one resulting revision. Intentional new drawing issued as revision 2 and verified after reload.",
    );
  } finally {
    await b.close();
  }
}
