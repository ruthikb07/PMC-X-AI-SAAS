import assert from "node:assert/strict";
import { randomUUID, randomBytes } from "node:crypto";
import test from "node:test";
import { chromium } from "playwright-core";
import { imageFixture } from "./image.mjs";

const origin = process.env.WEB_TEST_ORIGIN;
assert.match(origin, /^http:\/\/127\.0\.0\.1:\d+$/);

test("project email captures only for the sender, once across a lost reply", async (t) => {
  const browser = await chromium.launch({
    channel: process.env.BROWSER_CHANNEL ?? "msedge",
  });
  t.after(() => browser.close());
  let index = 0;
  async function user(name) {
    const context = await browser.newContext({
      baseURL: origin,
      extraHTTPHeaders: { "x-gcp-connecting-ip": "192.0.2." + ++index },
    });
    async function call(path, data, status = data ? 201 : 200) {
      const response = await context.request.fetch(path, {
        headers: { Origin: origin },
        data,
        method: data ? "POST" : "GET",
      });
      assert.equal(
        response.status(),
        status,
        path + " returned " + response.status(),
      );
      return response.json();
    }
    const email = randomUUID() + "@example.test";
    const {
      user: { id },
    } = await call(
      "/api/auth/sign-up/email",
      { name, email, password: randomBytes(24).toString("hex") },
      200,
    );
    return { id, context, call, email };
  }
  const owner = await user("Local manager"),
    engineer = await user("Ari Field"),
    second = await user("Rae Lead"),
    outsider = await user("Other site");
  async function site(person) {
    const co = await person.call("/v1/companies", { name: "Site QA" });
    return (
      "/v1/projects/" +
      (
        await person.call("/v1/companies/" + co.id + "/projects", {
          name: "North",
        })
      ).id
    );
  }
  const project = await site(owner),
    other = await site(outsider);
  const base = project + "/email",
    list = base + "/recipients",
    call = owner.call;
  assert.deepEqual(await call(list), []);
  async function invite(person, role) {
    const { code } = await call(project + "/invitations", {
      email: person.email,
      role,
    });
    await person.call("/v1/join", { code });
  }
  await invite(engineer, "engineer");
  await invite(second, "manager");
  const recipientIds = [engineer.id, second.id];
  assert.deepEqual(await call(list), [
    { id: engineer.id, name: "Ari Field" },
    { id: second.id, name: "Rae Lead" },
  ]);
  await engineer.call(list, undefined, 403);
  await outsider.call(list, undefined, 404);
  const subject = "Check slab edge",
    message = "Review the two photos.\nConfirm before Friday.";
  const photos = [
    { name: "north.jpg", type: "image/jpeg", data: imageFixture() },
    { name: "edge.png", type: "image/png", data: imageFixture("png") },
  ];
  const payload = {
    operation: randomUUID(),
    expectedSender: owner.id,
    recipientIds,
    subject,
    message,
    photos,
  };
  await engineer.call(base, { ...payload, expectedSender: engineer.id }, 403);
  await outsider.call(base, { ...payload, expectedSender: outsider.id }, 404);
  await call(other + "/email", payload, 404);
  for (const ids of [[outsider.id], [owner.id], [randomUUID()]])
    await call(base, { ...payload, recipientIds: ids }, 403);
  for (const invalid of [
    { recipientIds: [engineer.id, engineer.id] },
    { recipientIds: [] },
    { senderId: outsider.id },
    { subject: "x\r\nbcc: x" },
    { message: " " },
    { photos: [photos[0], photos[0]] },
    { photos: [{ ...photos[0], object_key: "another/project" }] },
    { photos: [{ ...photos[0], type: "image/png" }] },
    { photos: [{ ...photos[0], data: "AA==" }] },
    {
      photos: [
        { ...photos[0], data: Buffer.alloc(4000001).toString("base64") },
      ],
    },
  ])
    await call(base, { ...payload, ...invalid }, 400);
  const page = await owner.context.newPage();
  page.setDefaultTimeout(15000);
  await page.goto(project.replace("/v1", "") + "/overview");
  const button = (name) => page.getByRole("button", { name, exact: true });
  await t.test(
    "another manager's session cannot capture a stale draft",
    async () => {
      await button("Email").click();
      await button("Add Ari Field").click();
      await page.getByLabel("Subject", { exact: true }).fill("Private draft");
      await page.getByLabel("Message", { exact: true }).fill("Check the beam");
      await button("Review email").click();
      const original = await owner.context.cookies();
      try {
        await owner.context.clearCookies();
        await owner.context.addCookies(await second.context.cookies());
        const response = page.waitForResponse(
          (r) => r.url() === origin + base && r.request().method() === "POST",
        );
        await button("Capture locally").click();
        assert.equal((await response).status(), 409);
      } finally {
        await owner.context.clearCookies();
        await owner.context.addCookies(original);
        await page.reload();
      }
    },
  );
  await button("Email").press("Enter");
  const dialog = page.getByRole("dialog", { name: "Project email" });
  await dialog.waitFor();
  const search = dialog.getByRole("searchbox");
  await search.fill("ari");
  await button("Add Ari Field").press("Enter");
  assert.equal(await button("Add Ari Field").count(), 0);
  await button("Add Rae Lead").click();
  await button("Remove Ari Field").click();
  await button("Add Ari Field").click();
  await dialog.getByLabel("Subject").fill(subject);
  await dialog.getByLabel("Message").fill(message);
  const picker = dialog.locator('input[type="file"]');
  await picker.setInputFiles({
    name: "bad.pdf",
    mimeType: "application/pdf",
    buffer: Buffer.from("bad"),
  });
  await dialog.getByRole("alert").filter({ hasText: "JPEG" }).waitFor();
  await picker.setInputFiles(
    [...photos, { ...photos[0], data: imageFixture("jpeg", 200) }].map((p) => ({
      name: p.name,
      mimeType: p.type,
      buffer: Buffer.from(p.data, "base64"),
    })),
  );
  await dialog.getByRole("img").nth(2).waitFor();
  await t.test("same-name photos have distinct removal controls", async () => {
    assert.equal(await button("Remove north.jpg (3)").count(), 1);
  });
  await dialog
    .getByRole("button", { name: /Remove north.jpg/ })
    .last()
    .click();
  assert.equal(await dialog.getByRole("img").count(), 2);
  for (const width of [360, 768, 1280]) {
    await page.setViewportSize({ width, height: 780 });
    assert.ok(
      await dialog.evaluate(
        (d) =>
          d.scrollWidth <= d.clientWidth + 1 &&
          d.getBoundingClientRect().right <= innerWidth,
      ),
      "overflow " + width,
    );
    assert.ok(await button("Review email").isVisible());
  }
  await page.setViewportSize({ width: 360, height: 780 });
  await button("Review email").press("Enter");
  const review = page.getByRole("dialog", { name: "Review email" });
  await review.waitFor();
  assert.ok((await review.innerText()).includes(subject));
  let captured, submitted;
  await page.route(
    "**" + base,
    async (route) => {
      submitted = route.request().postDataJSON();
      const response = await route.fetch();
      assert.equal(response.status(), 201);
      captured = await response.json();
      await route.abort("failed");
    },
    { times: 1 },
  );
  await button("Capture locally").press("Enter");
  await button("Retry capture").waitFor();
  assert.ok((await review.innerText()).includes("Confirm before Friday."));
  assert.equal(await review.getByRole("img").count(), 2);
  await page.route(
    "**" + base,
    (r) => r.fulfill({ status: 429, json: { message: "Wait to retry" } }),
    { times: 1 },
  );
  await button("Retry capture").click();
  await review.getByText(/Wait to retry/i).waitFor();
  await t.test(
    "rate limiting cannot unlock an unconfirmed capture",
    async () => {
      assert.equal(await button("Edit").isDisabled(), true);
    },
  );
  await button("Retry capture").click();
  await page.getByText("Captured locally. No email was sent.").waitFor();
  await button("Close").press("Enter");
  await page.waitForFunction(() =>
    document.activeElement?.textContent.includes("Email"),
  );
  await page.reload();
  assert.deepEqual(submitted, {
    ...payload,
    recipientIds: [second.id, engineer.id],
    operation: submitted.operation,
  });
  assert.equal(captured.status, "captured");
  const receipt = base + "/" + captured.id;
  const { expectedSender, ...contents } = submitted;
  assert.equal(expectedSender, owner.id);
  assert.deepEqual(await call(receipt), {
    ...contents,
    ...captured,
    senderId: owner.id,
  });
  assert.deepEqual(await call(base, submitted), captured);
  await call(base, { ...submitted, subject: "Changed" }, 409);
  await second.call(receipt, undefined, 404);
  await engineer.call(receipt, undefined, 403);
  await outsider.call(receipt, undefined, 404);
  const [one, two] = await Promise.all([
    call(base, payload),
    call(base, payload),
  ]);
  assert.deepEqual(one, two);
  await t.test(
    "a revoked recipient can be corrected after a pre-commit disconnect without replacing the draft operation",
    async () => {
      await button("Email").click();
      await button("Add Ari Field").click();
      await dialog.getByLabel("Subject").fill(subject);
      await dialog.getByLabel("Message").fill(message);
      await picker.setInputFiles(
        photos.map((p) => ({
          name: p.name,
          mimeType: p.type,
          buffer: Buffer.from(p.data, "base64"),
        })),
      );
      await dialog.getByRole("img").nth(1).waitFor();
      await button("Review email").click();
      let interrupted;
      await page.route(
        "**" + base,
        async (route) => {
          interrupted = route.request().postDataJSON();
          await route.abort("failed");
        },
        { times: 1 },
      );
      await button("Capture locally").click();
      await button("Retry capture").waitFor();
      assert.deepEqual(interrupted, {
        ...payload,
        operation: interrupted.operation,
        recipientIds: [engineer.id],
      });
      await call(project + "/members/" + engineer.id + "/revoke", {});
      const response = () =>
        page.waitForResponse(
          (r) => r.url() === origin + base && r.request().method() === "POST",
        );
      const rejected = response();
      await button("Retry capture").click();
      const denied = await rejected;
      assert.equal(denied.status(), 403);
      assert.deepEqual(denied.request().postDataJSON(), interrupted);
      await review
        .getByRole("alert")
        .filter({ hasText: /recipient/i })
        .waitFor();
      assert.equal(await button("Edit").isEnabled(), true);
      await button("Edit").click();
      assert.equal(await dialog.getByLabel("Subject").inputValue(), subject);
      assert.equal(await dialog.getByLabel("Message").inputValue(), message);
      assert.equal(await dialog.getByRole("img").count(), 2);
      await button("Refresh members").click();
      await button("Remove Ari Field").waitFor({ state: "hidden" });
      assert.equal(await button("Add Ari Field").count(), 0);
      await button("Add Rae Lead").click();
      await button("Review email").click();
      const corrected = response();
      await review
        .getByRole("button", { name: /^(Capture locally|Retry capture)$/ })
        .click();
      const saved = await corrected;
      assert.equal(saved.status(), 201);
      assert.deepEqual(saved.request().postDataJSON(), {
        ...interrupted,
        recipientIds: [second.id],
      });
      const third = await saved.json();
      assert.equal(third.status, "captured");
      assert.ok(third.id);
      assert.equal(new Set([captured.id, one.id, third.id]).size, 3);
      await page.getByText("Captured locally. No email was sent.").waitFor();
    },
  );
  await call(base, submitted, 403);
  await call(base, { ...submitted, operation: randomUUID() }, 403);
  await engineer.call(list, undefined, 404);
  assert.deepEqual(await call(list), [{ id: second.id, name: "Rae Lead" }]);
});
