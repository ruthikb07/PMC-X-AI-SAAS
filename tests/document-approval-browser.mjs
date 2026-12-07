import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
export async function checkDocumentApprovalBrowser(manager, reviewer) {
  const name = "Door clearance schedule",
    original = "tests/fixtures/coordination-sheets.pdf",
    corrected = "tests/fixtures/coordination-sheets-r2.pdf";
  const open = async (page) => {
    await page.reload();
    await page
      .getByRole("button", { name: "Document approvals", exact: true })
      .click();
  };
  const card = (page, n) =>
    page.getByRole("article", { name: name + " submission " + n, exact: true });
  async function submit(n, file) {
    await open(manager);
    await manager.getByLabel("Document name", { exact: true }).fill(name);
    await manager.getByLabel("Independent reviewer").selectOption({ index: 1 });
    await manager
      .getByLabel("Submission note")
      .fill("Review clearance sheet " + n);
    await manager.getByLabel("Candidate file").setInputFiles(file);
    await manager.getByRole("button", { name: "Submit for review" }).click();
    await card(manager, n)
      .getByText("Awaiting review", { exact: true })
      .waitFor();
  }
  async function decide(n, decision, reason, file) {
    await open(reviewer);
    const entry = card(reviewer, n);
    const target = await entry
      .getByRole("link", { name: "Download submitted file" })
      .getAttribute("href");
    assert.deepEqual(
      await (
        await reviewer.request.get(new URL(target, reviewer.url()).href)
      ).body(),
      await readFile(file),
    );
    await entry.getByLabel("Decision", { exact: true }).selectOption(decision);
    await entry.getByLabel("Decision reason").fill(reason);
    await entry.getByRole("button", { name: "Record decision" }).click();
    await entry
      .getByText("Review decision · " + reason, { exact: true })
      .waitFor();
  }
  await submit(1, original);
  await decide(1, "revise", "Show the updated clearances.", original);
  await submit(2, corrected);
  await decide(2, "approve", "Updated sheet checked.", corrected);
  await open(manager);
  const entry = card(manager, 2);
  await entry.getByText("Issued", { exact: true }).waitFor();
  await card(manager, 1)
    .getByText("Changes requested", { exact: true })
    .waitFor();
  const issued = await entry
    .getByRole("link", { name: "Download issued revision 1" })
    .getAttribute("href");
  assert.deepEqual(
    await (
      await manager.request.get(new URL(issued, manager.url()).href)
    ).body(),
    await readFile(corrected),
  );
  await entry.screenshot({ path: "docs/design/web-document-approval.png" });
}
