import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
export async function checkPdfPages(manager, field) {
  const name = "Weekly coordination sheets",
    btn = (scope, name) => scope.getByRole("button", { name, exact: true });
  const article = (page, rev) =>
    page.getByRole("article", { name: name + " R" + rev, exact: true });
  const search = async (page, status) => {
    await page.getByLabel("Name or issuer").fill(name);
    if (!(await page.getByLabel("Revision status").isVisible()))
      await page.locator(".vault-extra summary").click();
    await page.getByLabel("Revision status").selectOption(status);
    if (await page.getByLabel("Document access").count())
      await page.getByLabel("Document access").selectOption("project");
    await btn(page, "Search documents").click();
  };
  const base = "tests/fixtures/coordination-sheets";
  await search(manager, "all");
  for (const [version, file] of [
    [1, base + ".pdf"],
    [2, base + "-r2.pdf"],
  ]) {
    await manager.getByLabel("Drawing name", { exact: true }).fill(name);
    await manager
      .getByLabel("PDF, JPEG or PNG file", { exact: true })
      .setInputFiles(file);
    await btn(manager, "Issue revision").click();
    await article(manager, version).waitFor();
  }
  await field.reload();
  await btn(field, "Drawings").click();
  await search(field, "historical");
  const old = article(field, 1);
  await btn(old, "View PDF").click();
  async function verify(card, pageNumber, color) {
    const img = card.getByRole("img", {
      name: name + " · Page " + pageNumber,
      exact: true,
    });
    await img.waitFor();
    await img.evaluate(async (img) => {
      await img.decode();
    });
    assert.deepEqual(
      await img.evaluate((img) => {
        const c = document.createElement("canvas");
        c.width = 1;
        c.height = 1;
        const ctx = c.getContext("2d");
        ctx.drawImage(img, 10, 10, 1, 1, 0, 0, 1, 1);
        return [...ctx.getImageData(0, 0, 1, 1).data];
      }),
      [...color, 255],
    );
  }
  await verify(old, 1, [32, 104, 128]);
  await btn(old, "Next page").focus();
  await btn(old, "Next page").press("Enter");
  await verify(old, 2, [166, 83, 41]);
  assert.equal(await btn(old, "Next page").isDisabled(), true);
  await btn(old, "Enlarge page").click();
  await btn(old, "Fit page").click();
  const href = await old
    .getByRole("link", { name: "Download original PDF" })
    .getAttribute("href");
  const original = await field.request.get(new URL(href, field.url()).href);
  assert.deepEqual(await original.body(), await readFile(base + ".pdf"));
  await old.screenshot({ path: "docs/design/web-pdf-pages.png" });
  await search(field, "current");
  const current = article(field, 2);
  await btn(current, "View PDF").click();
  await verify(current, 1, [166, 83, 41]);
  const viewport = field.viewportSize();
  try {
    await field.setViewportSize({ width: 390, height: 844 });
    const box = await current.boundingBox();
    assert.ok(box && box.x >= 0 && box.x + box.width <= 391);
  } finally {
    if (viewport) await field.setViewportSize(viewport);
  }
}
