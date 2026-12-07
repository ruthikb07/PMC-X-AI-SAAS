import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { imageFixture } from "./image.mjs";

export async function checkAsBuiltPack(manager, field) {
  const btn = (p, name) => p.getByRole("button", { name, exact: true }),
    sub = (p) =>
      p.getByRole("article", { name: "Submittal AS-01", exact: true }),
    pack = (p) =>
      p.getByRole("article", { name: "Transmittal HO-01", exact: true });
  await btn(field, "Submittals").click();
  await btn(field, "Submit a package").click();
  await field.getByLabel("Submittal reference").fill("AS-01");
  await field.getByLabel("Package title").fill("Installed pier gate");
  await field.getByLabel("Submittal category").selectOption("as_built");
  await field
    .getByLabel("Submittal work package")
    .selectOption({ label: "Substructure" });
  await field
    .getByLabel("Reviewing manager")
    .selectOption({ label: "Asha Shah" });
  await field.getByLabel("Review due").fill("2027-04-03");
  await field
    .getByLabel("Submission particulars")
    .fill("Final gate layout and installation sheet");
  for (const name of ["Pier access detail · R2", "Gate product sheet · R1"])
    await field.getByRole("checkbox", { name, exact: true }).check();
  await btn(field, "Submit document package").click();
  await sub(field)
    .getByText(/Awaiting review/)
    .first()
    .waitFor();
  await btn(manager, "Submittals").click();
  await btn(sub(manager), "Accept package").click();
  await manager
    .getByLabel("Review finding")
    .fill("Both sheets match the recorded installation.");
  await btn(manager, "Save review decision").click();
  await sub(manager)
    .getByText("Accepted · Package R1", { exact: true })
    .waitFor();
  await btn(manager, "Transmittals").click();
  await btn(manager, "New transmittal").click();
  await manager.getByLabel("Transmittal reference").fill("HO-01");
  await manager
    .getByLabel("Subject", { exact: true })
    .fill("Pier gate handover");
  await manager.getByLabel("Purpose", { exact: true }).selectOption("as_built");
  assert.ok(await manager.getByLabel("Document source").isDisabled());
  assert.equal(
    await manager
      .getByLabel("Accepted package")
      .getByRole("option", { name: /SUB-PIER/ })
      .count(),
    0,
  );
  await manager
    .getByLabel("Accepted package")
    .selectOption({ label: "AS-01 · Installed pier gate · R1" });
  await manager.getByLabel("Instructions").fill("Retain for maintenance.");
  await manager.getByLabel("Acknowledge by").fill("2027-04-10");
  await manager
    .getByRole("checkbox", { name: "Ravi Kumar", exact: true })
    .check();
  await btn(manager, "Issue transmittal").click();
  await pack(manager).getByText("Source package AS-01 · R1").waitFor();
  await field.reload();
  await btn(field, "Transmittals").click();
  const link = pack(field).getByRole("link", {
    name: "Download as-built manifest",
  });
  const [download] = await Promise.all([
    field.waitForEvent("download"),
    link.click(),
  ]);
  assert.equal(download.suggestedFilename(), "as-built-manifest.json");
  const manifest = JSON.parse(await readFile(await download.path(), "utf8"));
  assert.equal(manifest.reference, "HO-01");
  assert.equal(manifest.package_reference, "AS-01");
  assert.equal(
    manifest.finding,
    "Both sheets match the recorded installation.",
  );
  assert.deepEqual(
    manifest.files.map((f) => [f.name, f.revision]),
    [
      ["Gate product sheet", 1],
      ["Pier access detail", 2],
    ],
  );
  for (const f of manifest.files) {
    const response = await field.request.get(
      new URL(f.download, field.url()).href,
    );
    assert.equal(response.status(), 200);
    const bytes = await response.body();
    assert.deepEqual(
      bytes,
      Buffer.from(imageFixture("png", f.revision === 1 ? 192 : 193), "base64"),
    );
    assert.equal(createHash("sha256").update(bytes).digest("hex"), f.sha256);
  }
  await btn(pack(field), "Acknowledge receipt").click();
  await field
    .getByLabel("Receipt note")
    .fill("Verified both originals against the manifest.");
  await btn(field, "Confirm receipt").click();
  await pack(field)
    .getByText("Issued · For as-built handover · 1 of 1 acknowledged")
    .waitFor();
  await pack(field).screenshot({ path: "docs/design/web-as-built-pack.png" });
}
