import assert from "node:assert/strict";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { chromium } from "playwright-core";

const origin = process.env.WEB_TEST_ORIGIN ?? "http://127.0.0.1:3210";
assert.ok(["127.0.0.1", "localhost"].includes(new URL(origin).hostname));
const inbox = "/v1/contractor-inbox";
const browser = await chromium.launch({
  channel: process.env.BROWSER_CHANNEL ?? "msedge",
});
const sha256 = (value) => createHash("sha256").update(value).digest("hex");

async function post(actor, path, data, expected = [200, 201]) {
  const response = await actor.request.post(path, {
    headers: { Origin: origin },
    data,
  });
  assert.ok(
    expected.includes(response.status()),
    path + " returned " + response.status(),
  );
  return response.json();
}
async function get(actor, path) {
  const response = await actor.request.get(path);
  assert.equal(response.status(), 200, path);
  return response.json();
}
async function denied(actor, path, expected) {
  const response = await actor.request.get(path);
  assert.ok(
    expected.includes(response.status()),
    path + " returned " + response.status(),
  );
}
let nextIpSuffix = 210;
async function account(name) {
  const context = await browser.newContext({
    baseURL: origin,
    extraHTTPHeaders: {
      "x-gcp-connecting-ip": `198.51.100.${nextIpSuffix++}`,
    },
  });
  const email = randomUUID() + "@example.test";
  await post(context, "/api/auth/sign-up/email", {
    name,
    email,
    password: randomBytes(24).toString("hex"),
  });
  return { context, email };
}

try {
  const { context: office } = await account("Drawing controller");
  const { context: recipient, email } = await account("Contractor contact");
  const { context: other, email: otherEmail } =
    await account("Another contact");
  const company = await post(office, "/v1/companies", {
    name: "Contractor delivery acceptance",
  });
  const project = await post(
    office,
    "/v1/companies/" + company.id + "/projects",
    { name: "Bridge drawing office" },
  );
  const base = "/v1/projects/" + project.id;
  const officeCopies = base + "/contractor-copies";
  const settings = "/v1/companies/" + company.id + "/enterprise/settings";
  async function setExportPolicy(allowExternalExports, expectedRevision) {
    return post(office, settings, {
      operation: randomUUID(),
      defaultCurrency: "INR",
      timezone: "Asia/Kolkata",
      codePrefix: "COS",
      fiscalYearStartMonth: 4,
      retentionDays: 3650,
      allowExternalExports,
      expectedRevision,
      reason: "Contractor delivery policy acceptance",
    });
  }
  await setExportPolicy(true, 0);

  async function reviseContractor(
    expectedRevision,
    contactEmail = email,
    active = true,
  ) {
    return post(office, base + "/contractors", {
      operation: randomUUID(),
      expectedRevision,
      code: "FAB",
      name: "Bridge Fabricators",
      trade: "Steel installation",
      contact_email: contactEmail,
      active,
    });
  }
  const contractor = await reviseContractor(0);
  const bytes = await readFile("tests/fixtures/coordination-sheets.pdf");
  const revisedBytes = await readFile(
    "tests/fixtures/coordination-sheets-r2.pdf",
  );
  const documentName = "Steel connection details";
  const doc = await post(office, base + "/documents", {
    name: documentName,
    audience: "project",
    expectedRevision: 0,
    pdf: bytes.toString("base64"),
  });

  const managerPage = await office.newPage();
  await managerPage.goto(origin);
  await managerPage
    .getByRole("button", { name: "Drawings", exact: true })
    .click();
  await managerPage
    .getByText("Issue drawing to contractor", { exact: true })
    .click();
  const managerSection = managerPage.getByRole("region", {
    name: "Contractor drawing deliveries",
  });
  async function selectMatching(select, text) {
    const option = select.getByRole("option").filter({ hasText: text });
    await option.waitFor({ state: "attached" });
    await select.selectOption(await option.getAttribute("value"));
  }
  await selectMatching(
    managerSection.getByLabel("Contractor contact", { exact: true }),
    "Bridge Fabricators",
  );
  await selectMatching(
    managerSection.getByLabel("Drawing revision for contractor", {
      exact: true,
    }),
    documentName,
  );
  const [issuedResponse] = await Promise.all([
    managerPage.waitForResponse(
      (response) =>
        response.url() === origin + officeCopies &&
        response.request().method() === "POST",
    ),
    managerSection
      .getByRole("button", { name: "Issue contractor copy", exact: true })
      .click(),
  ]);
  assert.ok(issuedResponse.ok());
  const { id } = await issuedResponse.json();
  const issuedBody = issuedResponse.request().postDataJSON();
  const codeInput = managerSection.getByLabel("Contractor claim code", {
    exact: true,
  });
  await codeInput.waitFor();
  const code = await codeInput.inputValue();
  assert.match(code, /^[a-f0-9]{64}$/);
  assert.equal(issuedBody.codeHash, sha256(code));
  assert.equal((await post(office, officeCopies, issuedBody)).id, id);
  assert.equal(
    (await get(office, officeCopies)).filter((copy) => copy.id === id).length,
    1,
  );
  assert.deepEqual((await get(recipient, "/v1/workspace")).projects, []);
  assert.deepEqual(await get(recipient, inbox), []);
  await post(other, inbox + "/claim", { code }, [403, 404]);
  assert.deepEqual(await get(other, inbox), []);

  const fieldPage = await recipient.newPage();
  await fieldPage.goto(origin);
  await fieldPage
    .getByText("Have a contractor drawing code?", { exact: true })
    .click();
  const section = fieldPage.getByRole("region", {
    name: "Contractor drawing inbox",
  });
  await section.getByLabel("Drawing claim code", { exact: true }).fill(code);
  await section
    .getByRole("button", { name: "Claim drawing", exact: true })
    .click();
  const link = section.getByRole("link", {
    name: "Download contractor drawing",
    exact: true,
  });
  await link.waitFor();
  assert.equal((await post(recipient, inbox + "/claim", { code })).id, id);
  const file = inbox + "/" + id + "/file";
  assert.equal(await link.getAttribute("href"), file);
  const [download] = await Promise.all([
    fieldPage.waitForEvent("download"),
    link.click(),
  ]);
  const content = [];
  for await (const chunk of await download.createReadStream())
    content.push(chunk);
  assert.deepEqual(Buffer.concat(content), bytes);
  const pdfPage = await recipient.request.get(file + "/pages/2");
  assert.equal(pdfPage.status(), 200);
  const privatePage = await office.request.get(
    base + "/documents/" + doc.id + "/1/pages/2",
  );
  assert.equal(privatePage.status(), 200);
  assert.deepEqual(await pdfPage.body(), await privatePage.body());

  await post(
    recipient,
    inbox + "/" + id + "/receipt",
    { digest: "0".repeat(64) },
    [400, 409],
  );
  const [receipt] = await Promise.all([
    fieldPage.waitForResponse(
      (response) =>
        response.url() === origin + inbox + "/" + id + "/receipt" &&
        response.request().method() === "POST",
    ),
    section
      .getByRole("button", { name: "Confirm drawing receipt", exact: true })
      .click(),
  ]);
  assert.ok(receipt.ok());
  assert.equal(receipt.request().postDataJSON().digest, sha256(bytes));
  await post(recipient, inbox + "/" + id + "/receipt", {
    digest: sha256(bytes),
  });
  assert.equal(
    (await get(office, officeCopies)).find((copy) => copy.id === id).status,
    "acknowledged",
  );
  await denied(recipient, base, [404]);
  await denied(recipient, base + "/documents/" + doc.id + "/1", [404]);
  await denied(other, file, [404]);
  assert.deepEqual((await get(recipient, "/v1/workspace")).projects, []);

  await managerSection
    .getByLabel("Withdrawal reason", { exact: true })
    .fill("Superseding field issue");
  await managerSection
    .getByRole("button", { name: "Withdraw contractor copy", exact: true })
    .click();
  await managerSection.getByText("Withdrawn", { exact: true }).waitFor();
  await fieldPage.reload();
  await section.getByText("Withdrawn", { exact: true }).waitFor();
  assert.equal(await link.count(), 0);
  await denied(recipient, file, [403, 404, 409]);
  await denied(recipient, file + "/pages/2", [403, 404, 409]);
  await post(
    recipient,
    inbox + "/" + id + "/receipt",
    { digest: sha256(bytes) },
    [403, 404, 409],
  );

  async function issueAndClaim(contractorRevision, revision) {
    const key = randomBytes(32).toString("hex");
    const issued = await post(office, officeCopies, {
      operation: randomUUID(),
      contractorId: contractor.id,
      contractorRevision,
      documentId: doc.id,
      revision,
      codeHash: sha256(key),
    });
    await post(recipient, inbox + "/claim", { code: key });
    const path = inbox + "/" + issued.id + "/file";
    assert.equal((await recipient.request.get(path)).status(), 200);
    return path;
  }
  const secondFile = await issueAndClaim(1, 1);
  await setExportPolicy(false, 1);
  await denied(recipient, secondFile, [403, 404, 409]);
  await setExportPolicy(true, 2);
  const folder = await post(office, base + "/documents/folders", {
    operation: randomUUID(),
    code: "DRAW",
    name: "Drawing office",
    classification: "drawing",
    audience: "project",
  });
  async function fileDrawing(managersOnly) {
    return post(office, base + "/documents/filing", {
      operation: randomUUID(),
      documentId: doc.id,
      folderId: folder.id,
      classification: "drawing",
      discipline: "Steel",
      managersOnly,
      note: "Document controller updated access",
    });
  }
  await fileDrawing(true);
  await denied(recipient, secondFile, [403, 404, 409]);
  await fileDrawing(false);
  await reviseContractor(1, otherEmail);
  await denied(recipient, secondFile, [403, 404, 409]);
  await reviseContractor(2, email);
  await denied(recipient, secondFile, [403, 404, 409]);
  const thirdFile = await issueAndClaim(3, 1);
  await post(office, base + "/documents", {
    name: documentName,
    audience: "project",
    expectedRevision: 1,
    pdf: revisedBytes.toString("base64"),
  });
  await denied(recipient, thirdFile, [403, 404, 409]);
  const fourthFile = await issueAndClaim(3, 2);
  await reviseContractor(3, email, false);
  await denied(recipient, fourthFile, [403, 404, 409]);
  await reviseContractor(4);
  await denied(recipient, fourthFile, [403, 404, 409]);
  assert.equal((await get(office, officeCopies)).length, 4);
  assert.deepEqual((await get(recipient, "/v1/workspace")).projects, []);
  const fifthFile = await issueAndClaim(5, 2);
  const invite = await post(office, base + "/invitations", {
    email,
    role: "engineer",
  });
  await post(recipient, "/v1/join", { code: invite.code });
  const workspace = await get(recipient, "/v1/workspace");
  assert.deepEqual(
    workspace.projects.map((p) => p.id),
    [project.id],
  );
  await post(office, base + "/members/" + workspace.user.id + "/revoke", {});
  assert.deepEqual((await get(recipient, "/v1/workspace")).projects, []);
  await denied(recipient, fifthFile, [403, 404, 409]);
  console.log(
    "PASS: contractor PDF delivery and receipt on Edge with zero project memberships, exact retries, per-account claim, recall, export policy, filing, supersession, contractor changes and separate project membership removal.",
  );
} finally {
  await browser.close();
}
