import assert from "node:assert/strict";
import { imageFixture } from "./image.mjs";
export async function checkDocumentSearch(manager, field, base) {
  const btn = (page, name) => page.getByRole("button", { name, exact: true });
  const origin = new URL(field.url()).origin;
  const name = "Pier access detail",
    query = "Name or issuer";
  await btn(field, "Drawings").click();
  await field.getByLabel(query).fill("PIER access");
  if (!(await field.getByLabel("Revision status").isVisible()))
    await field.locator(".vault-extra summary").click();
  await field.getByLabel("Revision status").selectOption("historical");
  await btn(field, "Search documents").click();
  const article = field.getByRole("article", {
    name: name + " R1",
    exact: true,
  });
  await article.getByText("Superseded · Revision 1").waitFor();
  assert.equal(
    await field
      .getByRole("article", { name: name + " R2", exact: true })
      .count(),
    0,
  );
  const link = article.getByRole("link");
  await link.focus();
  const res = await field.request.get(
    new URL(await link.getAttribute("href"), origin).href,
  );
  assert.equal(res.status(), 200);
  assert.deepEqual(
    await res.body(),
    Buffer.from(imageFixture("png", 191), "base64"),
  );
  assert.equal(await field.getByLabel("Document access").count(), 0);
  const viewport = field.viewportSize();
  try {
    await field.setViewportSize({ width: 390, height: 844 });
    const box = await article.boundingBox();
    assert.ok(box && box.x >= 0 && box.x + box.width <= 391);
  } finally {
    if (viewport) await field.setViewportSize(viewport);
  }
  await article
    .locator("..")
    .screenshot({ path: "docs/design/web-document-search.png" });
  const privateName = "Pier comparison memorandum";
  const add = await manager.request.post(origin + base + "/documents", {
    headers: { Origin: origin },
    data: {
      name: privateName,
      image: imageFixture("png", 224),
      expectedRevision: 0,
      audience: "procurement",
    },
  });
  assert.equal(add.status(), 201);
  await btn(manager, "Drawings").click();
  await manager.getByLabel(query).fill(privateName);
  if (!(await manager.getByLabel("Document access").isVisible()))
    await manager.locator(".vault-extra summary").click();
  await manager.getByLabel("Document access").selectOption("procurement");
  await btn(manager, "Search documents").click();
  await manager
    .getByRole("article", { name: privateName + " R1", exact: true })
    .waitFor();
  await field.getByLabel(query).fill(privateName);
  await field.getByLabel("Revision status").selectOption("all");
  await btn(field, "Search documents").click();
  await field.getByText("No matching documents.", { exact: true }).waitFor();
}
