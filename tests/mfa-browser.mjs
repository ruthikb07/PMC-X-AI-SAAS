import assert from "node:assert/strict";
import { createHash, createHmac, randomBytes, randomUUID } from "node:crypto";
import { existsSync, readFileSync, unlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { chromium } from "playwright-core";

function readAndClearLocalRecoveryToken(email) {
  const hash = createHash("sha256")
    .update(email.toLowerCase())
    .digest("hex")
    .slice(0, 16);
  const path = join(tmpdir(), `cos-local-recovery-${hash}.json`);
  assert.ok(existsSync(path), "Expected local recovery mailbox dispatch");
  const parsed = JSON.parse(readFileSync(path, "utf8"));
  unlinkSync(path);
  return parsed.token;
}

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
    const ctx = await browser.newContext({
      extraHTTPHeaders: { "x-gcp-connecting-ip": "198.51.100.201" },
    });
    const page = await ctx.newPage();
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

test("self-service password recovery from Edge sign-in screen revokes prior sessions and resumes workspace", async () => {
  const origin = process.env.WEB_TEST_ORIGIN ?? "http://127.0.0.1:3210";
  assert.ok(["127.0.0.1", "localhost"].includes(new URL(origin).hostname));
  const browser = await chromium.launch({
    channel: process.env.BROWSER_CHANNEL ?? "msedge",
    headless: true,
  });
  try {
    const email = `web-rec-${randomUUID()}@example.test`;
    const pw1 = randomBytes(16).toString("hex") + "A1!";
    const pw2 = randomBytes(16).toString("hex") + "B2!";

    // Two active sessions for the same identity across separate browser contexts
    const ipBase = 20 + Math.floor(Math.random() * 180);
    const ctx1 = await browser.newContext({
      extraHTTPHeaders: { "x-gcp-connecting-ip": `198.51.100.${ipBase}` },
    });
    const ctx2 = await browser.newContext({
      extraHTTPHeaders: { "x-gcp-connecting-ip": `198.51.100.${ipBase + 1}` },
    });
    const p1 = await ctx1.newPage();
    await p1.goto(origin);
    await p1
      .getByRole("button", { name: "Create an account", exact: true })
      .click();
    await p1.getByLabel("Full name", { exact: true }).fill("Recovery QA User");
    await p1.getByLabel("Email", { exact: true }).fill(email);
    await p1.getByLabel("Password", { exact: true }).fill(pw1);
    await p1
      .getByRole("button", { name: "Create account", exact: true })
      .click();
    await p1
      .getByRole("button", { name: "Create company", exact: true })
      .waitFor();

    const p2 = await ctx2.newPage();
    await p2.goto(origin);
    await p2.getByLabel("Email", { exact: true }).fill(email);
    await p2.getByLabel("Password", { exact: true }).fill(pw1);
    await p2.getByRole("button", { name: "Sign in", exact: true }).click();
    await p2
      .getByRole("button", { name: "Create company", exact: true })
      .waitFor();

    // Unauthenticated client triggers Forgot password? -> Request recovery token -> Reset password
    const ctx3 = await browser.newContext({
      extraHTTPHeaders: { "x-gcp-connecting-ip": `198.51.100.${ipBase + 2}` },
    });
    const p3 = await ctx3.newPage();
    await p3.goto(origin);
    await p3
      .getByRole("button", { name: "Forgot password?", exact: true })
      .click();
    await p3.getByRole("heading", { name: "Reset your password" }).waitFor();
    await p3.getByLabel("Account email", { exact: true }).fill(email);
    await p3
      .getByRole("button", { name: "Request recovery token", exact: true })
      .click();
    await p3.getByText(/recovery instructions will be sent/i).waitFor();

    const token = readAndClearLocalRecoveryToken(email);
    await p3.getByLabel("Recovery token", { exact: true }).fill(token);
    await p3.getByLabel("New password", { exact: true }).fill(pw2);
    await p3
      .getByRole("button", { name: "Reset password", exact: true })
      .click();
    await p3.getByText(/Password updated \(2 session\(s\) revoked\)/).waitFor();

    // Previous sessions immediately invalidated on reload
    await p1.reload();
    await p1.getByRole("button", { name: "Sign in", exact: true }).waitFor();
    await p2.reload();
    await p2.getByRole("button", { name: "Sign in", exact: true }).waitFor();

    // Sign in with recovered password and verify company creation & microphone fallback UI work cleanly
    await p3.getByLabel("Email", { exact: true }).fill(email);
    await p3.getByLabel("Password", { exact: true }).fill(pw2);
    await p3.getByRole("button", { name: "Sign in", exact: true }).click();
    await p3
      .getByRole("button", { name: "Create company", exact: true })
      .waitFor();
    await p3.getByLabel("Company name", { exact: true }).fill("Recovery Org");
    await p3
      .getByRole("button", { name: "Create company", exact: true })
      .click();
    await p3
      .getByLabel("Company", { exact: true })
      .selectOption({ label: "Recovery Org" });
    await p3.getByLabel("Project name", { exact: true }).fill("Site Alpha");
    await p3
      .getByRole("button", { name: "Create project", exact: true })
      .click();
    await p3
      .getByRole("heading", { name: "Project setup", exact: true })
      .waitFor();
    await p3.getByRole("button", { name: "All tools", exact: true }).click();
    await p3
      .getByRole("button", { name: "AI intelligence", exact: true })
      .click();
    await p3.getByRole("button", { name: /Dictate via microphone/i }).waitFor();
    const microphone = p3.getByRole("button", {
      name: /Dictate via microphone/i,
    });
    // An installed vendor recognizer alone does not guarantee private audio processing.
    await p3.evaluate(() => {
      window.speechStarts = [];
      window.SpeechRecognition = class {
        start() {
          window.speechStarts.push(this.processLocally);
        }
      };
    });
    await microphone.click();
    await p3
      .getByText(/on-device speech recognition is unavailable/i)
      .waitFor();
    assert.deepEqual(await p3.evaluate(() => window.speechStarts), []);
    await p3.evaluate(() => {
      window.SpeechRecognition = class {
        processLocally = false;
        start() {
          window.speechStarts.push(this.processLocally);
          this.onresult({ results: [[{ transcript: "Placed 3 kg" }]] });
          this.onend();
        }
      };
    });
    await microphone.click();
    assert.deepEqual(await p3.evaluate(() => window.speechStarts), [true]);
    assert.equal(
      await p3.getByLabel("Voice transcript", { exact: true }).inputValue(),
      "Placed 3 kg",
    );
  } finally {
    await browser.close();
  }
});
