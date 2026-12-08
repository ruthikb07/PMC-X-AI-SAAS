import assert from "node:assert/strict";
import { createHmac, randomBytes, randomUUID } from "node:crypto";
import test from "node:test";
import { chromium } from "playwright-core";

// Calculate the current RFC 6238 code independently of the server.
function authenticatorCode(secret) {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  const bits = [...secret]
    .map((letter) => {
      const index = alphabet.indexOf(letter);
      assert.ok(index >= 0);
      return index.toString(2).padStart(5, "0");
    })
    .join("");
  const key = Buffer.from(
    bits.match(/.{8}/g).map((byte) => Number.parseInt(byte, 2)),
  );
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30000)));
  const hash = createHmac("sha1", key).update(counter).digest();
  const value = hash.readUInt32BE(hash.at(-1) & 15) & 0x7fffffff;
  return String(value % 1000000).padStart(6, "0");
}

test("account enrollment, separate password session and single-use backup sign-in in Edge", async () => {
  const origin = process.env.WEB_TEST_ORIGIN ?? "http://127.0.0.1:3210";
  assert.ok(["127.0.0.1", "localhost"].includes(new URL(origin).hostname));
  const browser = await chromium.launch({
    channel: process.env.BROWSER_CHANNEL ?? "msedge",
    headless: true,
  });
  try {
    const page = await browser.newPage();
    const button = (name) => page.getByRole("button", { name, exact: true });
    const field = (label) => page.getByLabel(label, { exact: true });
    const email = `web-mfa-${randomUUID()}@example.test`;
    const password = randomBytes(24).toString("hex");
    await page.goto(origin);
    await button("Create an account").click();
    await field("Full name").fill("Site acceptance tester");
    await field("Email").fill(email);
    await field("Password").fill(password);
    await button("Create account").click();
    await page.getByText("Account security", { exact: true }).click();
    await button("Set up authenticator").click();
    const enrollment = page
      .locator("form")
      .filter({ has: button("Enable authenticator") });
    const key = await enrollment.locator("p code").innerText();
    const backup = await enrollment.locator("li code").first().innerText();
    await field("Authenticator code").fill(authenticatorCode(key));
    await button("Enable authenticator").click();
    await button("Disable authenticator").waitFor();

    async function passwordSignIn() {
      await button("Sign out").click();
      await field("Email").fill(email);
      await field("Password").fill(password);
      await button("Sign in").click();
      await page
        .getByRole("heading", { name: "Verify your sign-in" })
        .waitFor();
      assert.equal(await button("Create company").count(), 0);
    }
    await passwordSignIn();
    await page.reload();
    await field("Authenticator or backup code").fill(backup);
    await button("Verify sign-in").click();
    await button("Create company").waitFor();
    await passwordSignIn();
    await field("Authenticator or backup code").fill(backup);
    await button("Verify sign-in").click();
    await page.getByRole("alert").first().waitFor();
    assert.equal(await button("Create company").count(), 0);
    await button("Cancel sign-in").click();
    await button("Sign in").waitFor();
  } finally {
    await browser.close();
  }
});
